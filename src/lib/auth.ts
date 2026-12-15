export interface UsuarioPOS {
  id: string;
  nombre: string;
  email: string;
  rol: "admin" | "cajero";
}

const USER_KEY = "pos_usuario_activo";
const LAST_EMAIL_KEY = "pos_ultimo_correo";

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
    limpia === "/caja"
  );
}

export function guardarSesion(user: UsuarioPOS) {
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  localStorage.setItem(LAST_EMAIL_KEY, user.email);
}

export function getUltimoCorreo(): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem(LAST_EMAIL_KEY) || "";
}

export function cerrarSesion() {
  localStorage.removeItem(USER_KEY);
  window.location.href = "/login";
}
