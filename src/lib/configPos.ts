import { supabase } from "./supabase";

export const CLAVE_EDITAR_TOTAL = "permitir_editar_total_venta";
const CACHE_EDITAR_TOTAL_KEY = "pos_permitir_editar_total_venta";

export const CLAVE_MOSTRAR_PRECIO = "mostrar_precio_producto_pos";
const CACHE_MOSTRAR_PRECIO_KEY = "pos_mostrar_precio_producto";

export function leerEditarTotalCache(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(CACHE_EDITAR_TOTAL_KEY) === "true";
  } catch {
    return false;
  }
}

export function guardarEditarTotalCache(activo: boolean) {
  if (typeof window === "undefined") return;
  try {
    const limpio = Boolean(activo);
    localStorage.setItem(CACHE_EDITAR_TOTAL_KEY, String(limpio));
    window.dispatchEvent(
      new CustomEvent("pos:config-editar-total", {
        detail: { activo: limpio },
      }),
    );
  } catch {}
}

export async function obtenerEstadoEditarTotal(): Promise<boolean> {
  const actualCache = leerEditarTotalCache();
  try {
    const { data, error } = await supabase
      .from("configuracion_pos")
      .select("valor_bool")
      .eq("clave", CLAVE_EDITAR_TOTAL)
      .maybeSingle();

    if (!error && data && typeof data.valor_bool === "boolean") {
      guardarEditarTotalCache(data.valor_bool);
      return data.valor_bool;
    }
  } catch {}
  return actualCache;
}

export async function actualizarEstadoEditarTotal(
  activo: boolean,
): Promise<boolean> {
  const valorLimpio = Boolean(activo);
  const { error } = await supabase.from("configuracion_pos").upsert(
    {
      clave: CLAVE_EDITAR_TOTAL,
      valor_bool: valorLimpio,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "clave" },
  );

  if (error) throw error;
  guardarEditarTotalCache(valorLimpio);
  return valorLimpio;
}

export function leerMostrarPrecioCache(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const raw = localStorage.getItem(CACHE_MOSTRAR_PRECIO_KEY);
    return raw === null ? true : raw === "true";
  } catch {
    return true;
  }
}

export function guardarMostrarPrecioCache(mostrar: boolean) {
  if (typeof window === "undefined") return;
  try {
    const limpio = Boolean(mostrar);
    localStorage.setItem(CACHE_MOSTRAR_PRECIO_KEY, String(limpio));
    window.dispatchEvent(
      new CustomEvent("pos:config-mostrar-precio", {
        detail: { mostrar: limpio },
      }),
    );
  } catch {}
}

export async function obtenerEstadoMostrarPrecio(): Promise<boolean> {
  const actualCache = leerMostrarPrecioCache();
  try {
    const { data, error } = await supabase
      .from("configuracion_pos")
      .select("valor_bool")
      .eq("clave", CLAVE_MOSTRAR_PRECIO)
      .maybeSingle();

    if (!error && data && typeof data.valor_bool === "boolean") {
      guardarMostrarPrecioCache(data.valor_bool);
      return data.valor_bool;
    }
  } catch {}
  return actualCache;
}

export async function actualizarEstadoMostrarPrecio(
  mostrar: boolean,
): Promise<boolean> {
  const valorLimpio = Boolean(mostrar);
  const { error } = await supabase.from("configuracion_pos").upsert(
    {
      clave: CLAVE_MOSTRAR_PRECIO,
      valor_bool: valorLimpio,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "clave" },
  );

  if (error) throw error;
  guardarMostrarPrecioCache(valorLimpio);
  return valorLimpio;
}
