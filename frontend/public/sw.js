const routes = new Set(["/predictions", "/participation", "/profile"]);

function bindingTransaction(mode, run) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("matchpredict-push", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("device");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const transaction = db.transaction("device", mode);
      const request = run(transaction.objectStore("device"));
      transaction.oncomplete = () => { db.close(); resolve(request.result); };
      transaction.onabort = () => { db.close(); reject(transaction.error); };
    };
  });
}

self.addEventListener("message", (event) => {
  const { type, id } = event.data ?? {};
  if (event.source?.type !== "window" || !event.ports[0]) return;
  if (type !== "clear-push-binding" && !(type === "bind-push-device" && typeof id === "string" && /^[a-f0-9-]{36}$/.test(id))) return;

  event.waitUntil((async () => {
    try {
      await bindingTransaction("readwrite", (store) => type === "bind-push-device" ? store.put(id, "subscription") : store.delete("subscription"));
      if (type === "clear-push-binding") {
        for (const notification of await self.registration.getNotifications()) notification.close();
      }
      event.ports[0].postMessage(true);
    } catch {
      event.ports[0].postMessage(false);
    }
  })());
});

self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    try {
      const data = event.data?.json();
      const subscriptionId = await bindingTransaction("readonly", (store) => store.get("subscription"));
      if (!subscriptionId || data?.subscriptionId !== subscriptionId ||
          !Number.isFinite(data.expiresAt) || data.expiresAt <= Date.now() ||
          typeof data.title !== "string" || typeof data.body !== "string" || typeof data.tag !== "string" ||
          !routes.has(data.url)) return;
      await self.registration.showNotification(data.title, {
        body: data.body, tag: data.tag, icon: "/android-chrome-192x192.png", data: { url: data.url },
      });
    } catch {
      // Payloads inválidos ou entregas para inscrições removidas são descartados.
    }
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = event.notification.data?.url;
  if (!routes.has(path)) return;
  event.waitUntil((async () => {
    const destination = new URL(path, self.location.origin).href;
    const windows = (await self.clients.matchAll({ type: "window", includeUncontrolled: true }))
      .filter((client) => new URL(client.url).origin === self.location.origin);
    const matching = windows.find((client) => client.url === destination);
    if (matching && await matching.focus().catch(() => null)) return;
    const existing = windows[0];
    if (existing) {
      const navigated = await existing.navigate(destination).catch(() => null);
      if (navigated && await navigated.focus().catch(() => null)) return;
    }
    await self.clients.openWindow(destination);
  })());
});
