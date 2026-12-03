"use client";

// שלב 85: התראות Push בהסכמה בלבד. הדפדפן נרשם בשירות ה-Push שלו, והשרת שומר רק את כתובת המנוי.
import { api } from "@/lib/api";

const toBytes = (b64: string) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
export const pushSupported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
/** באייפון Push עובד רק אחרי התקנה למסך הבית */
export const isIos = () => typeof navigator !== "undefined" && /iphone|ipad|ipod/i.test(navigator.userAgent);
export const isStandalone = () => typeof window !== "undefined" && (window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true);

export async function currentSub(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}
export async function subscribe(token: string, hoursBefore: number): Promise<"ok" | "denied" | "off" | "unsupported" | "no-sw"> {
  if (!pushSupported()) return "unsupported";
  const key = await api<{ enabled: boolean; publicKey: string | null }>("/api/s85/push/key");
  if (!key.enabled || !key.publicKey) return "off";
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return "denied";
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return "no-sw";
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(key.publicKey) }));
  await api("/api/s85/push/subscribe", { method: "POST", token, body: { endpoint: sub.endpoint, hoursBefore } });
  return "ok";
}
export async function unsubscribe(token: string) {
  const sub = await currentSub();
  if (sub) {
    await api("/api/s85/push/subscribe", { method: "DELETE", token, body: { endpoint: sub.endpoint } }).catch(() => undefined);
    await sub.unsubscribe().catch(() => undefined);
  }
}
