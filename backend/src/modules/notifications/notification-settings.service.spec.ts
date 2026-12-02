import { ConfigService } from '@nestjs/config';
import { createECDH } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { NotificationSettingsService } from './notification-settings.service';
import { isPushEndpoint, WebPushProvider } from './web-push.provider';

const keyPair = createECDH('prime256v1');
const p256dh = keyPair.generateKeys().toString('base64url');
const auth = Buffer.alloc(16).toString('base64url');
const input = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/registration',
  keys: { p256dh, auth },
};

describe('NotificationSettingsService', () => {
  const findUnique = jest.fn();
  const count = jest.fn();
  const create = jest.fn();
  const deleteMany = jest.fn();
  const findPreferences = jest.fn();
  const upsert = jest.fn();
  const prisma = {
    pushSubscription: {
      findUnique,
      count,
      create,
      deleteMany,
      update: jest.fn(),
    },
    notificationPreference: { findUnique: findPreferences, upsert },
    $transaction: jest.fn((work: (tx: unknown) => unknown) =>
      work({ ...prisma, $queryRaw: jest.fn() }),
    ),
  } as unknown as PrismaService;
  const settings = new NotificationSettingsService(prisma, {
    publicKey: p256dh,
  } as WebPushProvider);

  beforeEach(() => {
    jest.clearAllMocks();
    findUnique.mockResolvedValue(null);
    count.mockResolvedValue(0);
    create.mockResolvedValue({ id: 'device' });
  });

  it('cadastra só para o usuário autenticado e retorna apenas o ID', async () => {
    await expect(settings.subscribe('owner', input)).resolves.toEqual({
      id: 'device',
    });
    expect(create).toHaveBeenCalledWith({
      data: {
        ...input.keys,
        userId: 'owner',
        endpoint: input.endpoint,
        expiresAt: null,
      },
      select: { id: true },
    });
    expect(upsert).toHaveBeenCalledWith({
      where: { userId: 'owner' },
      update: { enabled: true },
      create: {
        userId: 'owner',
        enabled: true,
        predictions: true,
        participation: true,
        results: true,
      },
    });
  });

  it('mantém a pausa e as categorias ao repetir o cadastro do mesmo endpoint', async () => {
    findUnique.mockResolvedValue({
      id: 'device',
      userId: 'owner',
      ...input.keys,
      expiresAt: null,
    });
    await expect(settings.subscribe('owner', input)).resolves.toEqual({
      id: 'device',
    });
    expect(create).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it('preserva a opção global e as categorias ao cadastrar outro dispositivo', async () => {
    count.mockResolvedValue(1);
    await expect(settings.subscribe('owner', input)).resolves.toEqual({
      id: 'device',
    });
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'owner' }, update: {} }),
    );
  });

  it('recusa apropriação de um endpoint de outra conta', async () => {
    findUnique.mockResolvedValue({ id: 'device', userId: 'owner' });
    await expect(
      settings.subscribe('different-account', input),
    ).rejects.toMatchObject({ status: 409 });
    expect(create).not.toHaveBeenCalled();
  });

  it('limita inscrições e remove uma inscrição somente pela conta proprietária', async () => {
    count.mockResolvedValue(10);
    await expect(settings.subscribe('owner', input)).rejects.toMatchObject({
      status: 409,
    });
    await settings.unsubscribe('owner', 'device');
    expect(deleteMany).toHaveBeenLastCalledWith({
      where: { userId: 'owner', id: 'device' },
    });
    expect(upsert).not.toHaveBeenCalled();
  });

  it('lê e atualiza preferências independentemente do dispositivo', async () => {
    findPreferences.mockResolvedValue(null);
    await expect(settings.getPreferences('owner')).resolves.toEqual({
      enabled: false,
      predictions: false,
      participation: false,
      results: false,
    });
    const preferences = { enabled: false, predictions: true };
    await settings.updatePreferences('owner', preferences);
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'owner' },
        update: preferences,
      }),
    );
  });

  it.each([false, true])(
    'altera apenas a opção global (%s) e usa os padrões das categorias se ainda não há preferências',
    async (enabled) => {
      await settings.updatePreferences('owner', { enabled });
      expect(upsert).toHaveBeenCalledWith({
        where: { userId: 'owner' },
        update: { enabled },
        create: {
          userId: 'owner',
          enabled,
          predictions: true,
          participation: true,
          results: true,
        },
        select: {
          enabled: true,
          predictions: true,
          participation: true,
          results: true,
        },
      });
    },
  );

  it('rejeita chave malformada e endereço fora dos provedores permitidos', async () => {
    await expect(
      settings.subscribe('owner', {
        ...input,
        keys: { ...input.keys, auth: 'invalid' },
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      settings.subscribe('owner', {
        ...input,
        endpoint: 'https://example.test/push',
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(create).not.toHaveBeenCalled();
  });
});

describe('Web Push VAPID e destinos', () => {
  it('mantém o envio desativado sem configuração e expõe somente a chave pública válida', () => {
    const withoutVapid = new ConfigService({
      VAPID_PUBLIC_KEY: '',
      VAPID_PRIVATE_KEY: '',
      VAPID_SUBJECT: '',
    });
    expect(new WebPushProvider(withoutVapid).publicKey).toBeNull();
    expect(
      new WebPushProvider(
        new ConfigService({
          VAPID_PUBLIC_KEY: p256dh,
          VAPID_PRIVATE_KEY: 'invalid',
          VAPID_SUBJECT: 'mailto:qa@example.test',
        }),
      ).publicKey,
    ).toBeNull();
    expect(
      new WebPushProvider(
        new ConfigService({
          VAPID_PUBLIC_KEY: p256dh,
          VAPID_PRIVATE_KEY: keyPair.getPrivateKey().toString('base64url'),
          VAPID_SUBJECT: 'mailto:qa@example.test',
        }),
      ).publicKey,
    ).toBe(p256dh);
  });

  it.each([
    'https://updates.push.services.mozilla.com/wpush/v2/test',
    'https://web.push.apple.com/push/test',
    'https://wns2-test.notify.windows.com/w/?token=test',
    input.endpoint,
  ])('aceita provedor compatível %s', (endpoint) =>
    expect(isPushEndpoint(endpoint)).toBe(true),
  );

  it.each([
    'https://127.0.0.1/test',
    'http://fcm.googleapis.com/test',
    'https://fcm.googleapis.com:1234/test',
    'https://fcm.googleapis.com@example.test/test',
    'https://web.push.apple.com.example.test/test',
  ])('recusa destino não autorizado %s', (endpoint) =>
    expect(isPushEndpoint(endpoint)).toBe(false),
  );
});
