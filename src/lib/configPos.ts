import { supabase } from "./supabase";

export const CLAVE_EDITAR_TOTAL = "permitir_editar_total_venta";
const CACHE_EDITAR_TOTAL_KEY = "pos_permitir_editar_total_venta";

export function leerEditarTotalCache(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = localStorage.getItem(CACHE_EDITAR_TOTAL_KEY);
    return raw === "true";
  } catch {
    return false;
  }
}

export function guardarEditarTotalCache(activo: boolean) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(CACHE_EDITAR_TOTAL_KEY, String(Boolean(activo)));
    window.dispatchEvent(
      new CustomEvent("pos:config-editar-total", {
        detail: { activo: Boolean(activo) },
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
