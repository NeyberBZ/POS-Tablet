import { supabase } from "./supabase";

export interface SesionCaja {
  id: string;
  fecha_apertura: string;
  monto_inicial: number;
  estado: "abierta" | "cerrada";
}

const CACHE_KEY = "pos_sesion_caja_activa";

export function getCajaCache(): SesionCaja | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setCajaCache(sesion: SesionCaja | null) {
  if (typeof window === "undefined") return;
  if (sesion) {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify(sesion));
  } else {
    sessionStorage.removeItem(CACHE_KEY);
  }
}

export async function sincronizarCajaActiva(): Promise<SesionCaja | null> {
  const { data, error } = await supabase
    .from("sesiones_caja")
    .select("id, fecha_apertura, monto_inicial, estado")
    .eq("estado", "abierta")
    .order("fecha_apertura", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) return getCajaCache();
  setCajaCache(data);
  return data;
}

export function obtenerClaveFechaLocal(
  isoOrDate?: string | Date | null,
): string {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  const anio = d.getFullYear();
  const mes = String(d.getMonth() + 1).padStart(2, "0");
  const dia = String(d.getDate()).padStart(2, "0");
  return `${anio}-${mes}-${dia}`;
}

export function esSesionDelMismoDia(
  fechaApertura?: string | Date | null,
): boolean {
  if (!fechaApertura) return false;
  return (
    obtenerClaveFechaLocal(fechaApertura) === obtenerClaveFechaLocal(new Date())
  );
}
