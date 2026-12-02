import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createECDH, ECDH } from 'node:crypto';
import * as webPush from 'web-push';

export function isPushEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    const host = url.hostname;
    const allowed =
      host === 'fcm.googleapis.com' ||
      host === 'updates.push.services.mozilla.com' ||
      host.endsWith('.push.apple.com') ||
      host.endsWith('.notify.windows.com');
    return (
      allowed &&
      url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      !url.hash &&
      url.pathname !== '/' &&
      url.href === value
    );
  } catch {
    return false;
  }
}

export function isSubscriptionKey(value: string, size: number): boolean {
  if (typeof value !== 'string') return false;
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.length !== size || bytes.toString('base64url') !== value)
    return false;
  if (size !== 65) return true;
  try {
    ECDH.convertKey(bytes, 'prime256v1');
    return bytes[0] === 4;
  } catch {
    return false;
  }
}

@Injectable()
export class WebPushProvider {
  private readonly vapid?: NonNullable<webPush.RequestOptions['vapidDetails']>;

  constructor(config: ConfigService) {
    const publicKey = config.get<string>('VAPID_PUBLIC_KEY')?.trim() ?? '';
    const privateKey = config.get<string>('VAPID_PRIVATE_KEY')?.trim() ?? '';
    const subject = config.get<string>('VAPID_SUBJECT')?.trim() ?? '';
    if (!publicKey && !privateKey && !subject) return;

    try {
      const url = new URL(subject);
      if (
        !['mailto:', 'https:'].includes(url.protocol) ||
        !isSubscriptionKey(publicKey, 65) ||
        !isSubscriptionKey(privateKey, 32)
      ) {
        throw new Error();
      }
      const pair = createECDH('prime256v1');
      pair.setPrivateKey(Buffer.from(privateKey, 'base64url'));
      if (pair.getPublicKey().toString('base64url') !== publicKey)
        throw new Error();
      this.vapid = { publicKey, privateKey, subject };
    } catch {
      new Logger(WebPushProvider.name).warn(
        'Web Push desativado: configuração VAPID inválida.',
      );
    }
  }

  get publicKey(): string | null {
    return this.vapid?.publicKey ?? null;
  }

  async send(
    subscription: webPush.PushSubscription,
    payload: string,
    ttl: number,
  ) {
    if (!this.vapid || !isPushEndpoint(subscription.endpoint)) return;
    await webPush.sendNotification(subscription, payload, {
      vapidDetails: this.vapid,
      TTL: ttl,
      timeout: 5_000,
    });
  }
}
