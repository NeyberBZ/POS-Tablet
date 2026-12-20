import { supabase } from "./supabase";
import { getUsuarioActual } from "./auth";

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const normalized = base64String.trim().replace(/^["']|["']$/g, "");
  const padding = "=".repeat((4 - (normalized.length % 4)) % 4);
  const base64 = (normalized + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);

  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }

  return outputArray;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return "";
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function suscribirPushCajero(): Promise<boolean> {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    console.warn("[push] Push no soportado en este entorno.");
    return false;
  }

  const usuarioActual = getUsuarioActual();
  if (!usuarioActual?.id) {
    console.warn("[push] No hay usuario_id en sesión.");
    return false;
  }

  const vapidPublicKey = (import.meta.env.PUBLIC_VAPID_PUBLIC_KEY ?? "")
    .trim()
    .replace(/^["']|["']$/g, "");

  if (!vapidPublicKey) {
    console.error("[push] Falta PUBLIC_VAPID_PUBLIC_KEY en el build.");
    return false;
  }

  let vapidBytes: Uint8Array<ArrayBuffer>;
  try {
    vapidBytes = urlBase64ToUint8Array(vapidPublicKey);
  } catch (err) {
    console.error("[push] No se pudo decodificar PUBLIC_VAPID_PUBLIC_KEY:", err);
    return false;
  }

  // Clave pública VAPID válida: punto ECDSA P-256 sin comprimir (65 bytes, inicia en 0x04)
  if (vapidBytes.byteLength !== 65 || vapidBytes[0] !== 0x04) {
    console.error("[push] PUBLIC_VAPID_PUBLIC_KEY inválida:", {
      byteLength: vapidBytes.byteLength,
      firstByte: vapidBytes[0],
    });
    return false;
  }

  let permiso = Notification.permission;
  if (permiso === "default") {
    permiso = await Notification.requestPermission();
  }
  if (permiso !== "granted") {
    console.warn("[push] Permiso de notificaciones no concedido:", permiso);
    return false;
  }

  const registration =
    (await navigator.serviceWorker.getRegistration()) ??
    (await navigator.serviceWorker.ready);

  if (!registration?.active) {
    console.warn("[push] No hay Service Worker activo todavía.");
    return false;
  }

  let subscription: PushSubscription | null = null;
  try {
    subscription = await registration.pushManager.getSubscription();
  } catch (err) {
    console.warn("[push] getSubscription falló:", err);
  }

  if (!subscription) {
    try {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: vapidBytes,
      });
    } catch (err) {
      console.error("[push] subscribe falló:", err);
      return false;
    }
  }

  const json = subscription.toJSON();
  const endpoint = (json.endpoint ?? subscription.endpoint ?? "").trim();
  const p256dh = (
    json.keys?.p256dh ?? arrayBufferToBase64Url(subscription.getKey("p256dh"))
  ).trim();
  const auth = (
    json.keys?.auth ?? arrayBufferToBase64Url(subscription.getKey("auth"))
  ).trim();

  if (!endpoint || !p256dh || !auth) {
    console.error("[push] Suscripción incompleta.", {
      hasEndpoint: Boolean(endpoint),
      hasP256dh: Boolean(p256dh),
      hasAuth: Boolean(auth),
    });
    return false;
  }

  const { error } = await supabase.from("push_suscripciones").upsert(
    {
      usuario_id: usuarioActual.id,
      endpoint,
      p256dh,
      auth,
      activo: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "endpoint" },
  );

  if (error) {
    console.error("[push] Error guardando en push_suscripciones:", error);
    return false;
  }

  return true;
}