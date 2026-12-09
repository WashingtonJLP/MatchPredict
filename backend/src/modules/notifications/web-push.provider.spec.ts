import { isPublicPushAddress, isPushEndpoint } from './web-push.provider';

describe('Web Push outbound policy', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/example',
    'https://updates.push.services.mozilla.com/wpush/v2/example',
    'https://web.push.apple.com/QExample',
    'https://wns2.notify.windows.com/w/?token=example',
  ])('accepts browser push endpoint %s', (endpoint) => {
    expect(isPushEndpoint(endpoint)).toBe(true);
  });

  it.each([
    'http://fcm.googleapis.com/fcm/send/example',
    'https://unrelated.example/fcm/send/example',
    'https://fcm.googleapis.com:444/fcm/send/example',
  ])('rejects unsupported push endpoint %s', (endpoint) => {
    expect(isPushEndpoint(endpoint)).toBe(false);
  });

  it.each([
    '127.0.0.1',
    '192.168.1.2',
    '100.64.0.1',
    '169.254.1.2',
    '::1',
    'fd7a:115c:a1e0::1',
    '::ffff:127.0.0.1',
    'fe80::1',
  ])('blocks non-public DNS result %s', (address) =>
    expect(isPublicPushAddress(address)).toBe(false),
  );

  it.each(['8.8.8.8', '2606:4700:4700::1111'])(
    'accepts public DNS result %s',
    (address) => {
      expect(isPublicPushAddress(address)).toBe(true);
    },
  );
});
