import { http } from "@/lib/http";

export type PushSupport = "ready" | "install" | "unsupported";
export type PushState = { publicKey: string; support: PushSupport; blocked: boolean; active: boolean };

function support(): PushSupport {
  if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) return "ready";
  // No iPhone e no iPad, os avisos só existem com o site instalado na Tela de Início.
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return ios ? "install" : "unsupported";
}

async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

function save(subscription: PushSubscription) {
  const { endpoint, keys } = subscription.toJSON();
  return http.post("/api/push/subscription/", { endpoint, p256dh: keys?.p256dh, auth: keys?.auth });
}

function sameKey(subscription: PushSubscription, publicKey: string) {
  const bytes = new Uint8Array(subscription.options.applicationServerKey ?? new ArrayBuffer(0));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") === publicKey;
}

/** Situação dos avisos neste aparelho. Confirma a inscrição existente no servidor. */
export async function getPushState(): Promise<PushState> {
  const publicKey = (await http.get<{ public_key: string }>("/api/push/")).data.public_key;
  const state: PushState = { publicKey, support: support(), blocked: false, active: false };
  if (!publicKey || state.support !== "ready") return state;
  state.blocked = Notification.permission === "denied";
  const subscription = Notification.permission === "granted" ? await currentSubscription() : null;
  if (subscription && sameKey(subscription, publicKey)) {
    await save(subscription);
    state.active = true;
  }
  return state;
}

/** Pede a permissão e ativa este aparelho. Chame direto do clique: o navegador exige. */
export async function enablePush(publicKey: string): Promise<"active" | "blocked" | "dismissed"> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "blocked" : "dismissed";
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (subscription && !sameKey(subscription, publicKey)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
  await save(subscription);
  return "active";
}

export async function disablePush() {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await http.delete("/api/push/subscription/", { data: { endpoint: subscription.endpoint } });
  await subscription.unsubscribe();
}

/** Ao sair da conta, o aparelho deixa de receber avisos dela; volta ao entrar de novo. */
export async function detachPush() {
  if (support() !== "ready" || Notification.permission !== "granted") return;
  const subscription = await currentSubscription();
  if (subscription) await http.delete("/api/push/subscription/", { data: { endpoint: subscription.endpoint }, timeout: 2000 });
}

export const sendTestPush = () => http.post("/api/push/test/");

export type NotificationPreference = { category: string; label: string; enabled: boolean };
export async function getPreferences() {
  return (await http.get<{ preferences: NotificationPreference[] }>("/api/notifications/preferences/")).data.preferences;
}
export async function setPreference(category: string, enabled: boolean) {
  return (await http.put<{ preferences: NotificationPreference[] }>("/api/notifications/preferences/", { preferences: [{ category, enabled }] })).data.preferences;
}
