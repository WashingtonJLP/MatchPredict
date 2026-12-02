import assert from "node:assert/strict";
import { test } from "node:test";
import { browserPushSupport, getPushSupport, subscribeFromGesture, subscriptionStatus } from "./push-device.ts";

const desktop = { secure: true, worker: true, push: true, notification: true, userAgent: "Chrome", touchPoints: 0, standalone: false };

test("SSR and missing APIs do not attempt browser registration", () => {
  assert.equal(browserPushSupport(), "unsupported");
  for (const key of ["secure", "worker", "push", "notification"] as const) {
    assert.equal(getPushSupport({ ...desktop, [key]: false }), "unsupported");
  }
});

test("desktop and Android work from a tab and iOS requires Home Screen", () => {
  assert.equal(getPushSupport(desktop), "supported");
  assert.equal(getPushSupport({ ...desktop, userAgent: "Android" }), "supported");
  assert.equal(getPushSupport({ ...desktop, userAgent: "iPhone" }), "ios-install");
  assert.equal(getPushSupport({ ...desktop, userAgent: "Macintosh", touchPoints: 5 }), "ios-install");
  assert.equal(getPushSupport({ ...desktop, userAgent: "iPad", standalone: true }), "supported");
});

test("distinguishes permission and local account/device binding", () => {
  const binding = { id: "device", userId: "owner", endpointHash: "test" };
  assert.equal(subscriptionStatus("default", undefined, null, "owner"), "prompt");
  assert.equal(subscriptionStatus("denied", "test", binding, "owner"), "blocked");
  assert.equal(subscriptionStatus("granted", "test", binding, "owner"), "subscribed");
  assert.equal(subscriptionStatus("granted", "renewed", binding, "owner"), "unsubscribed");
  assert.equal(subscriptionStatus("granted", "test", binding, "other"), "unsubscribed");
});

test("subscribes immediately with the public key and visible notifications", async () => {
  const subscription = {};
  let called = false;
  const registration = { pushManager: { subscribe: (options: PushSubscriptionOptionsInit) => {
    called = true;
    assert.deepEqual(options, { userVisibleOnly: true, applicationServerKey: Uint8Array.of(1, 2, 3) });
    return Promise.resolve(subscription);
  } } } as ServiceWorkerRegistration;
  const pending = subscribeFromGesture(registration, "AQID");
  assert.equal(called, true);
  assert.equal(await pending, subscription);
});
