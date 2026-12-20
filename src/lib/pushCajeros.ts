import { supabase } from "./supabase";
import { getUsuarioActual } from "./auth";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)));
}

export async function suscribirPushCajero(): Promise<boolean> {
  const usuario = getUsuarioActual();
  if (!usuario || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    return false;
  }

  const permiso = await Notification.requestPermission();
  if (permiso !== "granted") return false;

  const reg = await navigator.serviceWorker.ready;
  const vapidKey = import.meta.env.PUBLIC_VAPID_PUBLIC_KEY;

  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidKey),
    }));

  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return false;

  const { error } = await supabase.from("push_suscripciones").upsert(
    {
      usuario_id: usuario.id,
      endpoint: json.endpoint,
      p256dh: json.keys.p256dh,
      auth: json.keys.auth,
      activo: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "endpoint" },
  );

  return !error;
}