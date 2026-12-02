import { PrismaService } from '../../common/prisma/prisma.service';
import { ConfigService } from '@nestjs/config';
import {
  Delivery,
  NotificationDeliveryService,
} from './notification-delivery.service';
import { WebPushProvider } from './web-push.provider';

const message = {
  title: 'Aviso',
  body: 'Confira seu palpite.',
  url: '/predictions',
  tag: 'test',
} as const;
const subscription = {
  id: 'device-a',
  userId: 'account',
  endpoint: 'https://fcm.googleapis.com/test',
  p256dh: 'p256dh',
  auth: 'auth',
  expiresAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('NotificationDeliveryService', () => {
  const findMany = jest.fn();
  const deleteMany = jest.fn();
  const prisma = {
    pushSubscription: { findMany, deleteMany },
  } as unknown as PrismaService;
  const push = new WebPushProvider(new ConfigService());
  const publicKey = jest.spyOn(push, 'publicKey', 'get');
  const send = jest.spyOn(push, 'send');
  const service = new NotificationDeliveryService(prisma, push);
  const delivery = (): Delivery => ({
    subscription,
    message,
    deadline: Date.now() + 30_000,
  });

  beforeEach(() => {
    jest.resetAllMocks();
    publicKey.mockReturnValue('configured');
    send.mockResolvedValue(undefined);
  });

  it('filtra por conta ativa, global, categoria e expiração e entrega a cada inscrição', async () => {
    findMany.mockResolvedValue([
      subscription,
      { ...subscription, id: 'device-b' },
    ]);
    await service.sendToUsers(
      'results',
      new Map([['account', message]]),
      Date.now() + 30_000,
    );
    expect(findMany).toHaveBeenCalledWith({
      where: {
        userId: { in: ['account'] },
        user: {
          disabledAt: null,
          notificationPreference: { enabled: true, results: true },
        },
        OR: [{ expiresAt: null }, { expiresAt: { gt: expect.any(Date) } }],
      },
    });
    expect(send).toHaveBeenCalledTimes(2);
    expect(
      send.mock.calls.map(
        (call) =>
          (JSON.parse(call[1]) as { subscriptionId: string }).subscriptionId,
      ),
    ).toEqual(['device-a', 'device-b']);
  });

  it('dispensa envio quando nenhum destinatário passa pelos filtros', async () => {
    findMany.mockResolvedValue([]);
    await service.sendToUsers(
      'participation',
      new Map([['account', message]]),
      Date.now() + 30_000,
    );
    expect(send).not.toHaveBeenCalled();
  });

  it.each([404, 410])(
    'remove inscrição definitiva %s preservando uma versão mais recente',
    async (statusCode) => {
      send.mockRejectedValueOnce({ statusCode });
      await service.sendBatch([delivery()]);
      expect(deleteMany).toHaveBeenCalledWith({
        where: { id: 'device-a', updatedAt: subscription.updatedAt },
      });
    },
  );

  it.each([429, 503, undefined])(
    'não apaga inscrição por falha transitória %s',
    async (statusCode) => {
      send.mockRejectedValueOnce({
        statusCode,
        headers: { 'retry-after': '10' },
      });
      await service.sendBatch([delivery()]);
      expect(deleteMany).not.toHaveBeenCalled();
    },
  );

  it('dispensa inscrição e entrega quando o recurso está desligado', async () => {
    publicKey.mockReturnValue(null);
    await service.sendToUsers(
      'results',
      new Map([['account', message]]),
      Date.now() + 30_000,
    );
    expect(findMany).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});
