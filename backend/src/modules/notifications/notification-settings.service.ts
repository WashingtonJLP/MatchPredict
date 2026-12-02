import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { NotificationPreferencesDto, SubscribeDto } from './notifications.dto';
import {
  isPushEndpoint,
  isSubscriptionKey,
  WebPushProvider,
} from './web-push.provider';

const maxSubscriptions = 10;
const categoryDefaults = {
  predictions: true,
  participation: true,
  results: true,
} as const;
const preferenceFields = { enabled: true, ...categoryDefaults } as const;
const disabledPreferences = {
  enabled: false,
  predictions: false,
  participation: false,
  results: false,
};

@Injectable()
export class NotificationSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly push: WebPushProvider,
  ) {}

  async subscribe(userId: string, input: SubscribeDto) {
    if (!this.push.publicKey)
      throw new ServiceUnavailableException('Web Push indisponível.');
    const expiresAt = input.expirationTime
      ? new Date(input.expirationTime)
      : null;
    if (
      !isPushEndpoint(input.endpoint) ||
      !isSubscriptionKey(input.keys.p256dh, 65) ||
      !isSubscriptionKey(input.keys.auth, 16) ||
      (expiresAt && expiresAt.getTime() <= Date.now())
    ) {
      throw new BadRequestException('Inscrição de notificações inválida.');
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Serializa o limite por conta sem bloquear o envio nem outras contas.
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
        const existing = await tx.pushSubscription.findUnique({
          where: { endpoint: input.endpoint },
        });
        if (existing && existing.userId !== userId) {
          throw new ConflictException(
            'Esta inscrição já está vinculada a outra conta.',
          );
        }
        const data = { ...input.keys, expiresAt };
        if (existing) {
          if (
            existing.p256dh !== data.p256dh ||
            existing.auth !== data.auth ||
            existing.expiresAt?.getTime() !== expiresAt?.getTime()
          ) {
            await tx.pushSubscription.update({
              where: { id: existing.id },
              data,
            });
          }
          return { id: existing.id };
        }
        await tx.pushSubscription.deleteMany({
          where: { userId, expiresAt: { lte: new Date() } },
        });
        const deviceCount = await tx.pushSubscription.count({
          where: { userId },
        });
        if (deviceCount >= maxSubscriptions) {
          throw new ConflictException('Limite de 10 inscrições atingido.');
        }
        const created = await tx.pushSubscription.create({
          data: { userId, endpoint: input.endpoint, ...data },
          select: { id: true },
        });
        await tx.notificationPreference.upsert({
          where: { userId },
          create: { userId, ...preferenceFields },
          update: deviceCount === 0 ? { enabled: true } : {},
        });
        return created;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Esta inscrição já está vinculada a outra conta.',
        );
      }
      throw error;
    }
  }

  async unsubscribe(userId: string, id: string) {
    await this.prisma.pushSubscription.deleteMany({ where: { id, userId } });
  }

  async getPreferences(userId: string) {
    return (
      (await this.prisma.notificationPreference.findUnique({
        where: { userId },
        select: preferenceFields,
      })) ?? disabledPreferences
    );
  }

  async updatePreferences(userId: string, data: NotificationPreferencesDto) {
    return this.prisma.notificationPreference.upsert({
      where: { userId },
      create: {
        userId,
        ...(data.enabled !== undefined ? categoryDefaults : {}),
        ...data,
      },
      update: data,
      select: preferenceFields,
    });
  }
}
