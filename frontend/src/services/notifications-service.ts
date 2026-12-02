import { httpClient } from "@/services/http-client";

export type NotificationPreferences = {
  enabled: boolean; predictions: boolean; participation: boolean; results: boolean;
};

export async function getPushPublicKey() {
  const { data } = await httpClient.get<{ publicKey: string | null }>("/notifications/public-key");
  return data.publicKey;
}

export async function savePushSubscription(subscription: PushSubscriptionJSON, token: string) {
  const { data } = await httpClient.post<{ id: string }>("/notifications/subscriptions", subscription, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return data;
}

export async function deletePushSubscription(id: string) {
  await httpClient.delete(`/notifications/subscriptions/${id}`);
}

export async function deletePushSubscriptionForSession(id: string, token: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1200);
  try {
    await httpClient.delete(`/notifications/subscriptions/${id}`, {
      signal: controller.signal,
      headers: { Authorization: `Bearer ${token}` },
      validateStatus: () => true,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function getNotificationPreferences() {
  const { data } = await httpClient.get<NotificationPreferences>("/notifications/preferences");
  return data;
}

export async function updateNotificationPreferences(preferences: Partial<NotificationPreferences>) {
  const { data } = await httpClient.patch<NotificationPreferences>("/notifications/preferences", preferences);
  return data;
}
