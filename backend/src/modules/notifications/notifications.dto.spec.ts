import { ArgumentMetadata, ValidationPipe } from '@nestjs/common';
import { NotificationPreferencesDto, SubscribeDto } from './notifications.dto';

describe('DTOs de notificações', () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  const subscription = {
    endpoint: 'https://fcm.googleapis.com/test',
    keys: { p256dh: 'a'.repeat(87), auth: 'b'.repeat(22) },
  };
  const metadata: ArgumentMetadata = { type: 'body', metatype: SubscribeDto };

  it('rejeita identidade fornecida pelo cliente e campos extras aninhados', async () => {
    await expect(
      pipe.transform({ ...subscription, userId: 'different' }, metadata),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      pipe.transform(
        { ...subscription, keys: { ...subscription.keys, extra: true } },
        metadata,
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('rejeita excesso, listas de chaves e preferências não booleanas', async () => {
    await expect(
      pipe.transform({ ...subscription, endpoint: 'a'.repeat(2049) }, metadata),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      pipe.transform({ ...subscription, keys: [subscription.keys] }, metadata),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      pipe.transform(
        { enabled: null },
        { type: 'body', metatype: NotificationPreferencesDto },
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});
