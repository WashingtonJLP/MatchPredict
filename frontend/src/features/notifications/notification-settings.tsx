"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { getStoredToken } from "@/lib/auth-storage";
import {
  deletePushSubscription, deletePushSubscriptionForSession, getNotificationPreferences, getPushPublicKey,
  savePushSubscription, updateNotificationPreferences, type NotificationPreferences,
} from "@/services/notifications-service";
import {
  bindPushDevice, browserPushSupport, clearPushDevice, hashPushEndpoint, readDeviceBinding,
  registerPushWorker, subscribeFromGesture, subscriptionStatus, type PushSupport,
} from "./push-device";

const categories = [
  ["predictions", "Lembretes de palpites"],
  ["participation", "Pagamentos e participação"],
  ["results", "Resultados dos meus palpites"],
] as const;

const inactiveDeviceMessage = "Este dispositivo ainda não recebe notificações.";

const deviceStates = {
  prompt: { permission: "Ainda não solicitada", message: inactiveDeviceMessage },
  blocked: {
    permission: "Bloqueada",
    message: "Libere a permissão nas configurações do navegador ou do sistema para ativar este dispositivo.",
  },
  subscribed: { permission: "Concedida", message: "Notificações ativadas neste dispositivo." },
  unsubscribed: { permission: "Concedida", message: inactiveDeviceMessage },
};

export function NotificationSettings({ userId }: { userId: string }) {
  const client = useQueryClient();
  const [support, setSupport] = useState<PushSupport>();
  const [registration, setRegistration] = useState<ServiceWorkerRegistration>();
  const [status, setStatus] = useState<keyof typeof deviceStates>();
  const [busy, setBusy] = useState(false);
  const [deviceError, setDeviceError] = useState("");
  const preferencesKey = ["notifications", "preferences", userId];
  const preferences = useQuery({ queryKey: preferencesKey, queryFn: getNotificationPreferences });
  const key = useQuery({ queryKey: ["notifications", "public-key"], queryFn: getPushPublicKey, enabled: support === "supported" });
  const savePreferences = useMutation({
    mutationFn: updateNotificationPreferences,
    onSuccess: (data) => client.setQueryData(preferencesKey, data),
  });
  const displayedPreferences = { ...preferences.data, ...(savePreferences.isPending ? savePreferences.variables : {}) };
  const device = status ? deviceStates[status] : undefined;
  const deviceActive = status === "subscribed";
  const accountEnabled = displayedPreferences.enabled === true;
  const operationPending = busy || savePreferences.isPending;
  const categoriesLocked = !deviceActive || !accountEnabled;
  const categoriesHelp = !deviceActive
    ? "As escolhas da conta ficam salvas. As categorias podem ser editadas em um dispositivo ativado."
    : !accountEnabled
      ? "Os avisos da conta estão pausados. Marque a opção da conta para voltar a receber avisos e editar as categorias."
      : undefined;

  useEffect(() => {
    let mounted = true;
    const capability = browserPushSupport();
    setSupport(capability);
    if (capability !== "supported") return;

    async function inspect() {
      try {
        const worker = await registerPushWorker();
        const subscription = await worker.pushManager.getSubscription();
        const endpointHash = subscription ? await hashPushEndpoint(subscription.endpoint) : undefined;
        if (!mounted) return;
        setRegistration(worker);
        const permission = Notification.permission;
        const binding = readDeviceBinding();
        setStatus(subscriptionStatus(permission, endpointHash, binding, userId));
        if (binding?.userId === userId && (permission !== "granted" || endpointHash !== binding.endpointHash)) {
          await clearPushDevice(worker);
          await deletePushSubscription(binding.id);
        }
      } catch {
        if (mounted) setDeviceError("Não foi possível verificar este dispositivo. Reabra a página para tentar de novo.");
      }
    }

    const onVisible = () => { if (document.visibilityState === "visible") void inspect(); };
    void inspect();
    document.addEventListener("visibilitychange", onVisible);
    return () => { mounted = false; document.removeEventListener("visibilitychange", onVisible); };
  }, [userId]);

  async function activate() {
    if (!registration || !key.data || operationPending) return;
    const token = getStoredToken();
    if (!token) return;
    setBusy(true);
    setDeviceError("");
    let id: string | undefined;
    let subscription: PushSubscription | undefined;
    const checkSession = () => {
      if (getStoredToken() !== token) throw new Error("A sessão mudou durante a ativação.");
    };
    try {
      subscription = await subscribeFromGesture(registration, key.data);
      const endpointHash = await hashPushEndpoint(subscription.endpoint);
      checkSession();
      ({ id } = await savePushSubscription(subscription.toJSON(), token));
      checkSession();
      await bindPushDevice(registration, { id, userId, endpointHash });
      checkSession();
      await client.invalidateQueries({ queryKey: preferencesKey });
      setStatus("subscribed");
    } catch {
      const currentSession = getStoredToken() === token;
      const binding = readDeviceBinding();
      const localCleanup = currentSession
        ? clearPushDevice(registration)
        : !binding ? subscription?.unsubscribe() : undefined;
      await Promise.allSettled([
        localCleanup,
        id && (currentSession || binding?.id !== id) ? deletePushSubscriptionForSession(id, token) : undefined,
      ]);
      if (getStoredToken() !== token) return;
      setStatus(subscriptionStatus(Notification.permission, undefined, null, userId));
      if (Notification.permission !== "denied") setDeviceError("Não foi possível ativar as notificações. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  async function deactivate() {
    if (operationPending) return;
    const binding = readDeviceBinding();
    setBusy(true);
    setDeviceError("");
    const results = await Promise.allSettled([
      clearPushDevice(registration), binding?.userId === userId ? deletePushSubscription(binding.id) : undefined,
    ]);
    setStatus(subscriptionStatus(Notification.permission, undefined, null, userId));
    if (results.some((result) => result.status === "rejected")) {
      setDeviceError("A desativação não foi confirmada. Você também pode bloquear notificações nas configurações do navegador.");
    }
    setBusy(false);
  }

  function preference(field: keyof NotificationPreferences, label: string, disabled = false) {
    return (
      <label key={field} className="relative flex min-h-12 cursor-pointer items-center justify-between gap-3 py-2 text-base font-medium leading-snug text-foreground first:font-semibold has-disabled:cursor-default has-disabled:text-muted-foreground sm:min-h-11 sm:justify-start sm:py-0 sm:text-sm sm:leading-5 sm:first:font-medium sm:has-disabled:text-foreground sm:has-disabled:opacity-60">
        <input type="checkbox" className="peer size-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-sm:absolute max-sm:inset-y-0 max-sm:right-0 max-sm:m-0 max-sm:h-full max-sm:w-11 max-sm:opacity-0 max-sm:forced-colors:static max-sm:forced-colors:order-last max-sm:forced-colors:size-5 max-sm:forced-colors:opacity-100"
          checked={displayedPreferences[field] ?? false} disabled={disabled || operationPending}
          onChange={(event) => savePreferences.mutate({ [field]: event.target.checked })} />
        <span className="min-w-0">{label}</span>
        <span
          aria-hidden="true"
          className="pointer-events-none flex h-5 w-9 shrink-0 items-center rounded-full border border-input bg-muted before:ml-0.5 before:size-3.5 before:rounded-full before:bg-muted-foreground peer-checked:border-primary peer-checked:bg-primary peer-checked:before:translate-x-4 peer-checked:before:bg-primary-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring peer-disabled:opacity-60 sm:hidden forced-colors:hidden"
        />
      </label>
    );
  }

  const actionClass = "min-h-12 w-full rounded-xl px-4 py-2.5 text-base font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60 sm:min-h-11 sm:w-auto sm:text-sm";

  return (
    <section aria-labelledby="notification-settings-title" className="rounded-2xl border border-border bg-card p-4 shadow-sm shadow-primary/5 sm:p-8">
      <h2 id="notification-settings-title" className="text-2xl font-extrabold text-card-foreground sm:text-3xl">Notificações</h2>
      <p className="mt-2 text-base leading-6 text-muted-foreground sm:text-sm sm:leading-6">Receba lembretes antes do fechamento dos palpites e acompanhe sua participação e seus resultados.</p>

      <div className="mt-4 space-y-3 border-t border-border pt-4 sm:mt-5">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-foreground">Neste dispositivo</h3>
          <div role="status" className="space-y-1 text-base leading-6 text-muted-foreground sm:text-sm sm:leading-6">
            {device && (
              <p className="text-sm">Permissão do navegador <span className="font-medium text-foreground">· {device.permission}</span></p>
            )}
            <p>
              {support === "ios-install" ? "No iPhone ou iPad, abra o menu Compartilhar, toque em Adicionar à Tela de Início e abra o MatchPredict pelo ícone instalado." :
                support === "unsupported" ? "Este navegador não oferece suporte a notificações neste endereço." :
                device?.message ?? "Verificando notificações neste dispositivo…"}
            </p>
          </div>
        </div>
        {(key.isError || key.data === null) && (
          <p role="status" className="text-sm text-muted-foreground">
            O envio de notificações está indisponível no momento.
          </p>
        )}
        {support === "supported" && deviceActive && (
          <button type="button" disabled={operationPending} onClick={() => void deactivate()} className={`${actionClass} border border-input text-foreground hover:bg-muted`}>
            {busy ? "Desativando…" : "Desativar neste dispositivo"}
          </button>
        )}
        {support === "supported" && (status === "prompt" || status === "unsubscribed") && key.data && (
          <button type="button" disabled={operationPending} onClick={() => void activate()} className={`${actionClass} bg-primary text-primary-foreground hover:bg-primary/80`}>
            {busy ? "Ativando…" : "Ativar neste dispositivo"}
          </button>
        )}
        {deviceError && <p role="alert" className="text-sm text-destructive">{deviceError}</p>}
      </div>

      <fieldset aria-labelledby="notification-preferences-title" className="mt-5 min-w-0 border-t border-border pt-4 sm:mt-6 sm:pt-3">
        <h3 id="notification-preferences-title" className="text-base font-semibold text-foreground">Preferências da conta</h3>
        {preferences.isPending ? <p role="status" className="mt-2 text-sm text-muted-foreground">Carregando preferências…</p> :
          preferences.isError ? (
            <button type="button" className={`${actionClass} mt-2 border border-input`} onClick={() => void preferences.refetch()}>
              Preferências indisponíveis. Tentar de novo
            </button>
          ) : (
            <>
              {categoriesHelp && <p role="status" className="mt-1 text-sm leading-5 text-muted-foreground">{categoriesHelp}</p>}
              <div className="divide-y divide-border sm:divide-y-0">
                {preference("enabled", "Permitir notificações na minha conta")}
                {categories.map(([field, label]) => preference(field, label, categoriesLocked))}
              </div>
            </>
          )}
        {savePreferences.isError && <p role="alert" className="text-sm text-destructive">Não foi possível salvar a preferência. Tente novamente.</p>}
      </fieldset>
    </section>
  );
}
