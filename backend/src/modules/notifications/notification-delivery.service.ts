import { Injectable, Logger } from '@nestjs/common';
import { Prisma, PushSubscription } from '@prisma/client';
import { setTimeout as delay } from 'node:timers/promises';
import { PrismaService } from '../../common/prisma/prisma.service';
import { WebPushProvider } from './web-push.provider';

export type NotificationCategory = 'predictions' | 'participation' | 'results';
export type PushMessage = {
  title: string;
  body: string;
  url: '/predictions' | '/participation' | '/profile';
  tag: string;
};
export type Delivery = {
  subscription: PushSubscription;
  message: PushMessage;
  deadline: number;
};

export function subscribedTo(
  category?: NotificationCategory,
  now = new Date(),
): Prisma.PushSubscriptionWhereInput {
  return {
    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    user: {
      disabledAt: null,
      notificationPreference: {
        enabled: true,
        ...(category ? { [category]: true } : {}),
      },
    },
  };
}

@Injectable()
export class NotificationDeliveryService {
  private readonly logger = new Logger(NotificationDeliveryService.name);
  private queue = Promise.resolve();
  private pending = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly push: WebPushProvider,
  ) {}

  enqueue(event: string, work: () => Promise<void>) {
    if (!this.push.publicKey) return;
    if (this.pending >= 100) {
      this.logger.warn(`Fila de Web Push cheia (${event}).`);
      return;
    }
    this.pending++;
    this.queue = this.queue
      .then(work)
      .catch(() => {
        this.logger.warn(`Falha no processamento de Web Push (${event}).`);
      })
      .finally(() => {
        this.pending--;
      });
  }

  async sendToUsers(
    category: NotificationCategory | undefined,
    messages: Map<string, PushMessage>,
    deadline: number,
  ) {
    if (!this.push.publicKey || !messages.size || deadline <= Date.now())
      return;
    const subscriptions = await this.prisma.pushSubscription.findMany({
      where: {
        ...subscribedTo(category),
        userId: { in: [...messages.keys()] },
      },
    });
    await this.sendBatch(
      subscriptions.map((subscription) => ({
        subscription,
        message: messages.get(subscription.userId)!,
        deadline,
      })),
    );
  }

  async sendBatch(deliveries: Delivery[]) {
    for (let index = 0; index < deliveries.length; index += 10) {
      await Promise.all(
        deliveries
          .slice(index, index + 10)
          .map((delivery) => this.send(delivery)),
      );
    }
  }

  private async send({ subscription, message, deadline }: Delivery) {
    const payload = JSON.stringify({
      ...message,
      subscriptionId: subscription.id,
      expiresAt: deadline,
    });
    if (Buffer.byteLength(payload) > 3072) return;
    for (let attempt = 0; attempt < 2; attempt++) {
      const ttl = Math.floor((deadline - Date.now()) / 1000);
      if (ttl <= 0) return;
      try {
        await this.push.send(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          payload,
          ttl,
        );
        return;
      } catch (error) {
        const status = (error as { statusCode?: number } | null)?.statusCode;
        if (status === 404 || status === 410) {
          try {
            await this.prisma.pushSubscription.deleteMany({
              where: { id: subscription.id, updatedAt: subscription.updatedAt },
            });
          } catch {
            this.logger.warn(
              'Falha ao remover inscrição de Web Push inválida.',
            );
          }
          return;
        }
        const transient =
          status === undefined || status === 429 || status >= 500;
        const retryHeader = (
          error as { headers?: Record<string, string> } | null
        )?.headers?.['retry-after'];
        const retryAfter = retryHeader
          ? Number.isFinite(Number(retryHeader))
            ? Number(retryHeader) * 1000
            : Date.parse(retryHeader) - Date.now()
          : 1000;
        const wait = Number.isFinite(retryAfter)
          ? Math.max(1000, retryAfter)
          : 1000;
        if (
          attempt === 0 &&
          transient &&
          wait <= 5000 &&
          deadline > Date.now() + wait + 1000
        ) {
          await delay(wait);
          continue;
        }
        this.logger.warn(
          `Falha na entrega de Web Push (${typeof status === 'number' ? status : 'rede'}).`,
        );
        return;
      }
    }
  }
}
