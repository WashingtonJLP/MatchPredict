const bindingKey = "matchpredict_push_device";
type DeviceBinding = { id: string; userId: string; endpointHash: string };
export type PushSupport = "supported" | "unsupported" | "ios-install";

export function getPushSupport(environment: {
  secure: boolean; worker: boolean; push: boolean; notification: boolean;
  userAgent: string; touchPoints: number; standalone: boolean;
}): PushSupport {
  const { userAgent, touchPoints, standalone, secure, worker, push, notification } = environment;
  const ios = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1);
  if (ios && !standalone) return "ios-install";
  return secure && worker && push && notification ? "supported" : "unsupported";
}

export function browserPushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported";
  const browser = window.navigator as Navigator & { standalone?: boolean };
  return getPushSupport({
    secure: window.isSecureContext, worker: "serviceWorker" in browser, push: "PushManager" in window,
    notification: "Notification" in window, userAgent: browser.userAgent, touchPoints: browser.maxTouchPoints ?? 0,
    standalone: window.matchMedia?.("(display-mode: standalone)").matches === true || browser.standalone === true,
  });
}

let registrationTask: Promise<ServiceWorkerRegistration> | undefined;

export function registerPushWorker(): Promise<ServiceWorkerRegistration> {
  if (browserPushSupport() !== "supported") return Promise.reject(new Error("Web Push indisponível."));
  registrationTask ??= navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" })
    .then(() => navigator.serviceWorker.ready)
    .catch((error: unknown) => { registrationTask = undefined; throw error; });
  return registrationTask;
}

export function readDeviceBinding(): DeviceBinding | null {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(bindingKey) ?? "null");
    if (value && typeof value === "object" && "id" in value && "userId" in value && "endpointHash" in value &&
        typeof value.id === "string" && typeof value.userId === "string" && typeof value.endpointHash === "string") {
      return { id: value.id, userId: value.userId, endpointHash: value.endpointHash };
    }
  } catch { /* Storage pode estar bloqueado pelo navegador. */ }
  return null;
}

function workerBinding(registration: ServiceWorkerRegistration, type: string, id?: string) {
  return new Promise<void>((resolve, reject) => {
    if (!registration.active) return reject(new Error("Service worker inativo."));
    const channel = new MessageChannel();
    const complete = (success: boolean) => {
      clearTimeout(timer);
      channel.port1.close();
      if (success) resolve();
      else reject(new Error("Não foi possível atualizar este dispositivo."));
    };
    const timer = setTimeout(() => complete(false), 2_000);
    channel.port1.onmessage = (event) => complete(event.data === true);
    registration.active.postMessage({ type, id }, [channel.port2]);
  });
}

export async function bindPushDevice(registration: ServiceWorkerRegistration, binding: DeviceBinding) {
  window.localStorage.setItem(bindingKey, JSON.stringify(binding));
  await workerBinding(registration, "bind-push-device", binding.id);
}

export async function hashPushEndpoint(endpoint: string) {
  const result = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint));
  return Array.from(new Uint8Array(result), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function clearPushDevice(registration?: ServiceWorkerRegistration) {
  try { window.localStorage.removeItem(bindingKey); } catch { /* A limpeza no worker ainda pode funcionar. */ }
  const active = registration ?? ("serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration("/") : undefined);
  if (!active?.active) return;
  const results = await Promise.allSettled([
    workerBinding(active, "clear-push-binding"),
    active.pushManager?.getSubscription().then(async (subscription) => { await subscription?.unsubscribe(); }),
  ]);
  if (results.every((result) => result.status === "rejected")) throw new Error("Não foi possível desativar este dispositivo.");
}

export function subscribeFromGesture(registration: ServiceWorkerRegistration, publicKey: string) {
  // Esta chamada ocorre no handler do clique. O navegador solicita permissão se necessário.
  const padded = publicKey.padEnd(Math.ceil(publicKey.length / 4) * 4, "=");
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  const applicationServerKey = Uint8Array.from(raw, (character) => character.charCodeAt(0));
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
}

export function subscriptionStatus(permission: NotificationPermission, endpointHash: string | undefined, binding: DeviceBinding | null, userId: string) {
  if (permission === "denied") return "blocked";
  if (permission === "default") return "prompt";
  return endpointHash && binding?.endpointHash === endpointHash && binding.userId === userId ? "subscribed" : "unsubscribed";
}
