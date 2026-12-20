import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { guardarSesion, type UsuarioPOS } from "../lib/auth";
import { guardarDatoLocal, leerDatoLocal } from "../lib/offlineDb";
import PatronAcceso3x3, { type EstadoPatron } from "./PatronAcceso3x3";
import {
  Lock,
  Delete,
  Check,
  AlertCircle,
  User,
  Shield,
  ArrowLeft,
  Hash,
  Grid3X3,
} from "lucide-react";

interface EmpleadoLogin {
  id: string;
  nombre: string;
  email: string;
  rol?: string | null;
  avatar?: string | null;
}

type PasoLogin = "seleccion" | "acceso";
type ModoAcceso = "patron" | "pin";

const MIN_PIN = 4;
const MAX_PIN = 6;
const MIN_PATRON = 4;
const EMPLEADOS_CACHE_KEY = "pos_empleados_login_cache";
const AVATAR_DEFAULT = "/avatars/hombre_1.svg";
const DIGITOS_BASE = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

function normalizarAvatar(avatar?: string | null): string {
  const limpio = (avatar ?? "").trim();
  if (!limpio) return AVATAR_DEFAULT;
  return limpio.startsWith("/") ? limpio : `/avatars/${limpio}`;
}

function barajarDigitos(): string[] {
  const copia = [...DIGITOS_BASE];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia;
}

function AvatarUsuario({
  nombre,
  rol,
  avatar,
  size = "md",
}: {
  nombre: string;
  rol?: string | null;
  avatar?: string | null;
  size?: "md" | "lg";
}) {
  const [errorImg, setErrorImg] = useState(false);
  const esAdmin = (rol ?? "").trim().toLowerCase() === "admin";
  const src = normalizarAvatar(avatar);

  useEffect(() => {
    setErrorImg(false);
  }, [src]);

  const dimensiones = size === "lg" ? "w-14 h-14" : "w-11 h-11";

  if (errorImg) {
    return (
      <div
        className={`${dimensiones} rounded-full bg-slate-100 text-[#2f4364] flex items-center justify-center shrink-0 border border-white shadow-2xs`}
      >
        {esAdmin ? (
          <Shield className="w-5 h-5" strokeWidth={1.7} />
        ) : (
          <User className="w-5 h-5" strokeWidth={1.7} />
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={nombre}
      loading="lazy"
      onError={() => setErrorImg(true)}
      className={`${dimensiones} rounded-full object-cover bg-white border border-white shadow-2xs shrink-0`}
    />
  );
}

export default function LoginView() {
  const [empleados, setEmpleados] = useState<EmpleadoLogin[]>(() => {
    try {
      const raw = sessionStorage.getItem(EMPLEADOS_CACHE_KEY);
      const parsed = raw ? (JSON.parse(raw) as EmpleadoLogin[]) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [cargandoEmpleados, setCargandoEmpleados] = useState(true);

  const [paso, setPaso] = useState<PasoLogin>("seleccion");
  const [usuarioSeleccionado, setUsuarioSeleccionado] =
    useState<EmpleadoLogin | null>(null);
  const [modoAcceso, setModoAcceso] = useState<ModoAcceso>("patron");

  const [pin, setPin] = useState("");
  const [patronKey, setPatronKey] = useState(0);
  const [estadoPatron, setEstadoPatron] = useState<EstadoPatron>("neutral");
  const [error, setError] = useState("");
  const [verificando, setVerificando] = useState(false);
  const [teclasAleatorias, setTeclasAleatorias] = useState<string[]>(() =>
    barajarDigitos(),
  );

  useEffect(() => {
    let cancelado = false;

    async function cargarEmpleados() {
      try {
        const { data, error: queryError } = await supabase
          .from("usuarios_pos")
          .select("id, nombre, email, rol, avatar")
          .eq("activo", true)
          .order("nombre", { ascending: true });

        if (!queryError && Array.isArray(data)) {
          if (cancelado) return;
          setEmpleados(data);
          try {
            sessionStorage.setItem(EMPLEADOS_CACHE_KEY, JSON.stringify(data));
          } catch {}
          await guardarDatoLocal(EMPLEADOS_CACHE_KEY, data);
          return;
        }
      } catch {
        // Si falla la red, usa el respaldo local
      }

      const localDb = await leerDatoLocal<EmpleadoLogin[]>(EMPLEADOS_CACHE_KEY);
      if (!cancelado && Array.isArray(localDb)) {
        setEmpleados(localDb);
      }
    }

    cargarEmpleados().finally(() => {
      if (!cancelado) setCargandoEmpleados(false);
    });

    return () => {
      cancelado = true;
    };
  }, []);

  const resetearCredenciales = () => {
    setPin("");
    setEstadoPatron("neutral");
    setPatronKey((k) => k + 1);
    setTeclasAleatorias(barajarDigitos());
  };

  const seleccionarUsuario = (emp: EmpleadoLogin) => {
    if (verificando) return;
    setUsuarioSeleccionado(emp);
    setModoAcceso("patron");
    setError("");
    resetearCredenciales();
    setPaso("acceso");
  };

  const volverASeleccion = () => {
    if (verificando) return;
    setUsuarioSeleccionado(null);
    setModoAcceso("patron");
    setError("");
    resetearCredenciales();
    setPaso("seleccion");
  };

  const alternarModoAcceso = (nuevoModo: ModoAcceso) => {
    if (verificando || modoAcceso === nuevoModo) return;
    setModoAcceso(nuevoModo);
    setError("");
    resetearCredenciales();
  };

  const agregarDigito = (digito: string) => {
    if (verificando || pin.length >= MAX_PIN) return;
    setError("");
    setPin((prev) => prev + digito);
  };

  const borrarDigito = () => {
    if (verificando || pin.length === 0) return;
    setError("");
    setPin((prev) => prev.slice(0, -1));
  };

  const completarIngreso = (usuario: UsuarioPOS) => {
    const avatarResuelto =
      usuario.avatar ?? usuarioSeleccionado?.avatar ?? AVATAR_DEFAULT;
    guardarSesion({
      ...usuario,
      avatar: normalizarAvatar(avatarResuelto),
    });
    window.location.href = "/";
  };

  const iniciarSesionPin = async () => {
    if (!usuarioSeleccionado || verificando) return;

    if (pin.length < MIN_PIN || pin.length > MAX_PIN) {
      setError("El PIN debe tener entre 4 y 6 dígitos.");
      return;
    }

    setVerificando(true);
    setError("");

    try {
      const { data, error: rpcError } = await supabase.rpc("login_pos", {
        p_email: usuarioSeleccionado.email.trim().toLowerCase(),
        p_pin: pin,
      });

      if (rpcError) throw rpcError;

      if (!data) {
        setError("PIN incorrecto.");
        resetearCredenciales();
        return;
      }

      completarIngreso(data as UsuarioPOS);
    } catch (err) {
      console.error(err);
      setError("Error de conexión. Intenta nuevamente.");
      resetearCredenciales();
    } finally {
      setVerificando(false);
    }
  };

  const manejarPatronCompletado = async (
    secuencia: number[],
    clave: string,
  ) => {
    if (!usuarioSeleccionado || verificando) return;

    if (!clave || secuencia.length < MIN_PATRON) {
      setEstadoPatron("error");
      setError(`Conecta al menos ${MIN_PATRON} puntos para el patrón.`);
      setTimeout(() => {
        setEstadoPatron("neutral");
        setPatronKey((k) => k + 1);
      }, 700);
      return;
    }

    setVerificando(true);
    setError("");
    setEstadoPatron("neutral");

    try {
      const { data, error: rpcError } = await supabase.rpc(
        "login_pos_patron",
        {
          p_email: usuarioSeleccionado.email.trim().toLowerCase(),
          p_patron: clave,
        },
      );

      if (rpcError) throw rpcError;

      if (!data) {
        setEstadoPatron("error");
        setError("Patrón incorrecto.");
        setTimeout(() => {
          setEstadoPatron("neutral");
          setPatronKey((k) => k + 1);
        }, 850);
        return;
      }

      setEstadoPatron("success");
      completarIngreso(data as UsuarioPOS);
    } catch (err) {
      console.error(err);
      setEstadoPatron("error");
      setError("Error de conexión. Intenta nuevamente.");
      setTimeout(() => {
        setEstadoPatron("neutral");
        setPatronKey((k) => k + 1);
      }, 850);
    } finally {
      setVerificando(false);
    }
  };

  useEffect(() => {
    if (paso !== "acceso" || modoAcceso !== "pin") return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) agregarDigito(e.key);
      else if (e.key === "Backspace") borrarDigito();
      else if (e.key === "Enter" && pin.length >= MIN_PIN) {
        void iniciarSesionPin();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [paso, modoAcceso, pin, usuarioSeleccionado, verificando]);

  const teclas = teclasAleatorias.slice(0, 9);
  const teclaInferior = teclasAleatorias[9] ?? "0";

  return (
    <div className="w-full min-h-dvh flex items-center justify-center px-3 py-4 sm:p-6 overflow-y-auto">
      <div className="payno-card w-full max-w-sm mx-auto rounded-4xl p-6 sm:p-7 space-y-5">
        {paso === "seleccion" ? (
          <>
            <div className="text-center space-y-2">
              <div className="payno-btn-primary w-12 h-12 rounded-full mx-auto flex items-center justify-center">
                <Lock className="w-5 h-5" strokeWidth={1.5} />
              </div>
              <div>
                <h1 className="text-lg font-bold text-[#1c273a]">
                  Iniciar Sesión
                </h1>
                <p className="text-xs text-slate-500">
                  Selecciona tu usuario para continuar
                </p>
              </div>
            </div>

            {cargandoEmpleados && empleados.length === 0 ? (
              <p className="text-center text-xs text-slate-400 py-6">
                Cargando usuarios...
              </p>
            ) : empleados.length === 0 ? (
              <p className="text-center text-xs text-slate-400 py-6">
                No hay usuarios activos disponibles.
              </p>
            ) : (
              <div className="grid grid-cols-4 sm:grid-cols-3 gap-2.5 max-h-80 overflow-y-auto pr-0.5">
                {empleados.map((emp) => {
                  const esAdmin =
                    (emp.rol ?? "").trim().toLowerCase() === "admin";
                  return (
                    <button
                      key={emp.id}
                      type="button"
                      onClick={() => seleccionarUsuario(emp)}
                      className="p-3 rounded-2xl border bg-white/55 backdrop-blur-sm hover:bg-white border-white text-[#1c273a] flex flex-col items-center justify-center gap-1.5 text-center transition active:scale-95 shadow-2xs min-w-0"
                    >
                      <AvatarUsuario
                        nombre={emp.nombre}
                        rol={emp.rol}
                        avatar={emp.avatar}
                        size="md"
                      />
                      <span className="text-xs font-semibold leading-tight truncate w-full">
                        {emp.nombre}
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                          esAdmin
                            ? "bg-indigo-50 text-indigo-700"
                            : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        {esAdmin ? "Admin" : "Cajero"}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={verificando}
                onClick={volverASeleccion}
                className="px-3 py-1.5 rounded-full bg-white/85 hover:bg-white border border-white text-xs font-semibold text-[#2f4364] inline-flex items-center gap-1.5 transition disabled:opacity-40"
              >
                <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.8} />
                Cambiar
              </button>

              <span className="text-[11px] font-semibold text-slate-500">
                {modoAcceso === "patron" ? "Patrón 3x3" : "Código PIN"}
              </span>
            </div>

            <div className="text-center space-y-1.5">
              <div className="flex justify-center">
                <AvatarUsuario
                  nombre={usuarioSeleccionado?.nombre || "Usuario"}
                  rol={usuarioSeleccionado?.rol}
                  avatar={usuarioSeleccionado?.avatar}
                  size="lg"
                />
              </div>
              <h1 className="text-base font-bold text-[#1c273a]">
                {usuarioSeleccionado?.nombre}
              </h1>
              <p className="text-xs text-slate-500">
                {modoAcceso === "patron"
                  ? "Dibuja tu patrón de acceso"
                  : "Ingresa tu PIN de 4 a 6 dígitos"}
              </p>
            </div>

            {modoAcceso === "patron" ? (
              <div className="space-y-2">
                <PatronAcceso3x3
                  key={patronKey}
                  onCompletar={manejarPatronCompletado}
                  onCambio={() => {
                    if (error) setError("");
                  }}
                  estado={estadoPatron}
                  bloqueado={verificando}
                  minNodos={MIN_PATRON}
                />

                {error && (
                  <p className="text-xs text-red-600 font-medium flex items-center justify-center gap-1.5">
                    <AlertCircle
                      className="w-3.5 h-3.5 shrink-0"
                      strokeWidth={1.5}
                    />
                    {error}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-2">
                  <div className="flex justify-center items-center gap-3.5 py-2">
                    {Array.from({ length: MAX_PIN }).map((_, i) => {
                      const lleno = i < pin.length;
                      const opcional = i >= MIN_PIN;
                      return (
                        <span
                          key={i}
                          className={`rounded-full transition-all duration-150 ${
                            lleno
                              ? "w-3.5 h-3.5 bg-[#2f4364] scale-110"
                              : opcional
                                ? "w-2.5 h-2.5 border border-dashed border-slate-300"
                                : "w-3 h-3 border border-slate-400/70 bg-white/60"
                          }`}
                        />
                      );
                    })}
                  </div>

                  {error && (
                    <p className="text-xs text-red-600 font-medium flex items-center justify-center gap-1.5">
                      <AlertCircle
                        className="w-3.5 h-3.5 shrink-0"
                        strokeWidth={1.5}
                      />
                      {error}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-3.5 max-w-65 mx-auto pt-1">
                  {teclas.map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => agregarDigito(num)}
                      disabled={verificando}
                      className="h-16 w-16 mx-auto rounded-full bg-white/85 hover:bg-white border border-white shadow-sm text-2xl font-light text-[#1c273a] flex items-center justify-center active:scale-90 transition"
                    >
                      {num}
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={borrarDigito}
                    disabled={verificando || pin.length === 0}
                    aria-label="Borrar"
                    className="h-16 w-16 mx-auto rounded-full bg-slate-200/50 hover:bg-slate-200/80 text-slate-600 flex items-center justify-center active:scale-90 transition disabled:opacity-35"
                  >
                    <Delete className="w-5 h-5" strokeWidth={1.5} />
                  </button>

                  <button
                    type="button"
                    onClick={() => agregarDigito(teclaInferior)}
                    disabled={verificando}
                    className="h-16 w-16 mx-auto rounded-full bg-white/85 hover:bg-white border border-white shadow-sm text-2xl font-light text-[#1c273a] flex items-center justify-center active:scale-90 transition"
                  >
                    {teclaInferior}
                  </button>

                  <button
                    type="button"
                    onClick={iniciarSesionPin}
                    disabled={verificando || pin.length < MIN_PIN}
                    aria-label="Entrar"
                    className="payno-btn-primary h-16 w-16 mx-auto rounded-full flex items-center justify-center active:scale-90 transition disabled:opacity-35"
                  >
                    <Check className="w-6 h-6" strokeWidth={2} />
                  </button>
                </div>
              </div>
            )}

            {verificando && (
              <p className="text-center text-xs text-slate-500 animate-pulse">
                {modoAcceso === "patron"
                  ? "Verificando patrón..."
                  : "Verificando PIN..."}
              </p>
            )}

            {/* Alternativa inferior */}
            <div className="pt-2 border-t border-slate-200/70 text-center">
              {modoAcceso === "patron" ? (
                <button
                  type="button"
                  disabled={verificando}
                  onClick={() => alternarModoAcceso("pin")}
                  className="text-xs font-semibold text-[#2f4364] hover:underline inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Hash className="w-3.5 h-3.5" strokeWidth={1.8} />
                  Ingresar con código PIN
                </button>
              ) : (
                <button
                  type="button"
                  disabled={verificando}
                  onClick={() => alternarModoAcceso("patron")}
                  className="text-xs font-semibold text-[#2f4364] hover:underline inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Grid3X3 className="w-3.5 h-3.5" strokeWidth={1.8} />
                  Ingresar con patrón
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}