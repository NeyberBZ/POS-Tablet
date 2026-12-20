export interface UsuarioPOS {
  id: string;
  nombre: string;
  email: string;
  rol: "admin" | "cajero";
}

const USER_KEY = "pos_usuario_activo";
const LAST_EMAIL_KEY = "pos_ultimo_correo";

const PREFIJOS_CACHE_SESION = [
  "caja_resumen_cache",
  "gastos_turno_cache",
  "caja_historial_sesiones_cache",
  "caja_historial_detalle_cache",
  "stock_productos_cache",
];

export function limpiarCachesPorUsuario(): void {
  if (typeof window === "undefined") return;

  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i);
      if (!key) continue;
      if (
        PREFIJOS_CACHE_SESION.some(
          (prefijo) => key === prefijo || key.startsWith(`${prefijo}_`),
        )
      ) {
        sessionStorage.removeItem(key);
      }
    }
  } catch {}
}

export function getUsuarioActual(): UsuarioPOS | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function getVendedorIdActual(): string | null {
  const id = getUsuarioActual()?.id;
  return typeof id === "string" && id.trim().length > 0 ? id.trim() : null;
}

export function esCajero(): boolean {
  return getUsuarioActual()?.rol === "cajero";
}

export function rutaPermitidaParaRol(
  rol: UsuarioPOS["rol"],
  pathname: string,
): boolean {
  if (rol === "admin") return true;
  const limpia = pathname.replace(/\/+$/, "") || "/";
  return (
    limpia === "/" ||
    limpia === "/ventas" ||
    limpia === "/gastos" ||
    limpia === "/caja" ||
    limpia === "/perfil"
  );
}

export function guardarSesion(user: UsuarioPOS) {
  if (typeof window === "undefined") return;

  limpiarCachesPorUsuario();
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  localStorage.setItem(LAST_EMAIL_KEY, user.email.trim());
}

export function getUltimoCorreo(): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem(LAST_EMAIL_KEY) || "";
}

export function cerrarSesion() {
  if (typeof window === "undefined") return;

  limpiarCachesPorUsuario();
  localStorage.removeItem(USER_KEY);
  window.location.href = "/login";
}