import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const worker = readFileSync(new URL("../../../public/sw.js", import.meta.url), "utf8");
const origin = "https://example.test";
const currentId = "11111111-1111-4111-8111-111111111111";

function createWorker(windows: { url: string; focus?: () => Promise<unknown>; navigate?: (url: string) => Promise<unknown> }[] = []) {
  const shown: unknown[] = [];
  const opened: string[] = [];
  const handlers = new Map<string, (event: unknown) => void>();
  let binding: string | undefined = currentId;
  const indexedDB = { open() {
    const state = { onsuccess: () => {}, result: {
      close() {},
      transaction() {
        const transaction = { oncomplete: () => {}, objectStore: () => ({
          get: () => ({ result: binding }),
          delete: () => { binding = undefined; return { result: undefined }; },
        }) };
        queueMicrotask(() => transaction.oncomplete());
        return transaction;
      },
    } };
    queueMicrotask(() => state.onsuccess());
    return state;
  } };
  const self = {
    addEventListener: (event: string, handler: (event: unknown) => void) => handlers.set(event, handler),
    registration: { showNotification: async (title: string, options: unknown) => { shown.push({ title, options }); }, getNotifications: async () => [] },
    location: { origin },
    clients: { matchAll: async () => windows, openWindow: async (url: string) => { opened.push(url); } },
  };
  runInNewContext(worker, { self, indexedDB, URL });
  async function dispatch(type: string, body: object) {
    const running: Promise<unknown>[] = [];
    handlers.get(type)?.({ ...body, waitUntil: (task: Promise<unknown>) => running.push(task) });
    await Promise.all(running);
  }
  return { shown, opened, dispatch };
}

test("worker only delivers current, unexpired pushes with allowed destinations", async () => {
  const instance = createWorker();
  const payload = { title: "Palpites", body: "Prazo próximo.", url: "/predictions", tag: "reminder", subscriptionId: currentId, expiresAt: Date.now() + 15_000 };
  for (const data of [payload, { ...payload, subscriptionId: "old-device" }, { ...payload, url: "https://other.test" }, { ...payload, expiresAt: 1 }]) {
    await instance.dispatch("push", { data: { json: () => data } });
  }
  assert.equal(instance.shown.length, 1);
  const acknowledgments: boolean[] = [];
  await instance.dispatch("message", { source: { type: "window" }, ports: [{ postMessage: (ok: boolean) => acknowledgments.push(ok) }], data: { type: "clear-push-binding" } });
  await instance.dispatch("push", { data: { json: () => payload } });
  assert.deepEqual(acknowledgments, [true]);
  assert.equal(instance.shown.length, 1);
});

test("worker focuses a MatchPredict window and opens one only when necessary", async () => {
  let focused = 0;
  const existing = createWorker([{ url: `${origin}/profile`, focus: async () => ({ result: ++focused }) }]);
  const notification = (url: string) => ({ notification: { data: { url }, close() {} } });
  await existing.dispatch("notificationclick", notification("/profile"));
  assert.equal(focused, 1);
  assert.deepEqual(existing.opened, []);
  const empty = createWorker();
  await empty.dispatch("notificationclick", notification("/predictions"));
  await empty.dispatch("notificationclick", notification("//other.test"));
  assert.deepEqual(empty.opened, [`${origin}/predictions`]);
});
