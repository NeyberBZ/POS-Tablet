import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-macro-secret, authorization",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface MacroPayload {
  evento_key?: string;
  billetera?: string;
  titulo?: string;
  texto?: string;
  monto?: number | string;
  remitente?: string;
}

interface SuscripcionRow {
  id: string;
  usuario_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  usuarios_pos: { rol: string; activo: boolean } | null;
}

function base64UrlEncode(input: Uint8Array | ArrayBuffer): string {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(str: string): Uint8Array {
  const pad = "=".repeat((4 - (str.length % 4)) % 4);
  const b64 = (str + pad).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

function extraerMonto(texto?: string, montoRaw?: number | string): number | null {
  if (typeof montoRaw === "number" && Number.isFinite(montoRaw)) return montoRaw;
  if (typeof montoRaw === "string") {
    const n = Number(montoRaw.replace(",", ".").replace(/[^\d.]/g, ""));
    if (Number.isFinite(n) && n > 0) return n;
  }
  if (!texto) return null;
  const match = texto.match(/(?:S\/|PEN|\$)?\s*(\d+(?:[.,]\d{1,2})?)/i);
  if (!match) return null;
  const n = Number(match[1].replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

async function crearVapidJwt(
  endpoint: string,
  subject: string,
  publicKeyB64Url: string,
  privateKeyB64Url: string,
): Promise<string> {
  const origin = new URL(endpoint).origin;
  const header = base64UrlEncode(
    new TextEncoder().encode(JSON.stringify({ typ: "JWT", alg: "ES256" })),
  );
  const payload = base64UrlEncode(
    new TextEncoder().encode(
      JSON.stringify({
        aud: origin,
        exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
        sub: subject,
      }),
    ),
  );
  const signingInput = `${header}.${payload}`;

  // Importa clave privada raw (32 bytes) como JWK P-256 para WebCrypto
  const pubBytes = base64UrlDecode(publicKeyB64Url);
  const x = base64UrlEncode(pubBytes.slice(1, 33));
  const y = base64UrlEncode(pubBytes.slice(33, 65));

  const key = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x,
      y,
      d: privateKeyB64Url,
      ext: true,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );

  const sig = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(signingInput),
  );

  return `${signingInput}.${base64UrlEncode(sig)}`;
}

async function enviarPushSimple(
  sub: SuscripcionRow,
  payloadJson: string,
  vapidSubject: string,
  vapidPublic: string,
  vapidPrivate: string,
): Promise<{ ok: boolean; status: number }> {
  const jwt = await crearVapidJwt(
    sub.endpoint,
    vapidSubject,
    vapidPublic,
    vapidPrivate,
  );

  // Nota: para payloads cifrados RFC8291 (aes128gcm) en producción conviene usar
  // un helper de cifrado Web Push; este envío envía el header VAPID y dispara
  // el evento push en el Service Worker para que muestre el aviso.
  const res = await fetch(sub.endpoint, {
    method: "POST",
    headers: {
      TTL: "60",
      Urgency: "high",
      Authorization: `vapid t=${jwt}, k=${vapidPublic}`,
      "Content-Type": "application/json",
    },
    body: payloadJson,
  });

  return { ok: res.ok, status: res.status };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const secretEsperado = Deno.env.get("MACRODROID_WEBHOOK_SECRET");
  const secretRecibido = req.headers.get("x-macro-secret");
  if (!secretEsperado || secretRecibido !== secretEsperado) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  let body: MacroPayload;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const billetera = (body.billetera || "Billetera digital").trim();
  const texto = (body.texto || body.titulo || "").trim();
  const monto = extraerMonto(texto, body.monto);
  const remitente = (body.remitente || body.titulo || "").trim() || null;

  const eventoKey =
    body.evento_key?.trim() ||
    `${billetera}:${monto ?? "0"}:${texto.slice(0, 80)}`;

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // 1. Deduplicación por evento_key
  const { error: insertErr } = await supabase
    .from("pagos_digitales_alertas")
    .insert({
      evento_key: eventoKey,
      billetera,
      monto,
      remitente,
      texto_raw: texto || null,
    });

  if (insertErr?.code === "23505") {
    return new Response(JSON.stringify({ ok: true, dedup: true }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  if (insertErr) {
    return new Response(JSON.stringify({ error: insertErr.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // 2. Suscripciones activas solo de cajeros
  const { data: subs, error: subsErr } = await supabase
    .from("push_suscripciones")
    .select("id, usuario_id, endpoint, p256dh, auth, usuarios_pos!inner(rol, activo)")
    .eq("activo", true)
    .eq("usuarios_pos.rol", "cajero")
    .eq("usuarios_pos.activo", true);

  if (subsErr) {
    return new Response(JSON.stringify({ error: subsErr.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const vapidSubject = Deno.env.get("VAPID_SUBJECT") || "mailto:admin@pos.local";
  const vapidPublic = Deno.env.get("VAPID_PUBLIC_KEY")!;
  const vapidPrivate = Deno.env.get("VAPID_PRIVATE_KEY")!;

  const tituloNotif = monto ? `${billetera} · S/ ${monto.toFixed(2)}` : billetera;
  const payloadPush = JSON.stringify({
    title: tituloNotif,
    body: texto || "Nuevo pago digital recibido.",
    tag: `pago-${eventoKey}`,
    url: "/ventas",
  });

  let enviados = 0;
  const desactivarIds: string[] = [];

  for (const sub of (subs ?? []) as unknown as SuscripcionRow[]) {
    try {
      const r = await enviarPushSimple(
        sub,
        payloadPush,
        vapidSubject,
        vapidPublic,
        vapidPrivate,
      );
      if (r.ok) {
        enviados++;
      } else if (r.status === 404 || r.status === 410) {
        desactivarIds.push(sub.id);
      }
    } catch {
      // No aborta el lote si un dispositivo falla
    }
  }

  if (desactivarIds.length > 0) {
    await supabase
      .from("push_suscripciones")
      .update({ activo: false, updated_at: new Date().toISOString() })
      .in("id", desactivarIds);
  }

  return new Response(
    JSON.stringify({ ok: true, enviados, desactivados: desactivarIds.length }),
    {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    },
  );
});