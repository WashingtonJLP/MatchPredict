import { Injectable } from '@nestjs/common';
import {
  NotificationDeliveryService,
  PushMessage,
} from './notification-delivery.service';

@Injectable()
export class NotificationEventsService {
  constructor(private readonly delivery: NotificationDeliveryService) {}

  participationActivated(userId: string, paymentId: string) {
    const deadline = Date.now() + 12 * 60 * 60_000;
    this.delivery.enqueue('participation-activated', () =>
      this.delivery.sendToUsers(
        'participation',
        new Map([
          [
            userId,
            {
              title: 'Participação ativada!',
              body: 'Seu pagamento foi confirmado. Confira sua participação.',
              url: '/participation',
              tag: `participation-${paymentId}`,
            },
          ],
        ]),
        deadline,
      ),
    );
  }

  fixtureProcessed(
    fixtureId: string,
    homeGoals: number,
    awayGoals: number,
    scores: Map<string, number>,
  ) {
    if (!scores.size) return;
    const deadline = Date.now() + 6 * 60 * 60_000;
    this.delivery.enqueue('fixture-processed', async () => {
      const messages = new Map<string, PushMessage>();
      for (const [userId, points] of scores) {
        messages.set(userId, {
          title: 'Resultado do seu palpite',
          body: `Placar final: ${homeGoals} × ${awayGoals}. Você ganhou ${points} ${points === 1 ? 'ponto' : 'pontos'}.`,
          url: '/predictions',
          tag: `result-${fixtureId}`,
        });
      }
      await this.delivery.sendToUsers('results', messages, deadline);
    });
  }
}
