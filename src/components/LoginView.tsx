import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { getUltimoCorreo, guardarSesion } from "../lib/auth";
import { guardarDatoLocal, leerDatoLocal } from "../lib/offlineDb";
import { Lock, Mail, Delete, Check, AlertCircle, User } from "lucide-react";

interface EmpleadoLogin {
  id: string;
  nombre: string;
  email: string;
  rol?: string | null;
}

const MIN_PIN = 4;
const MAX_PIN = 6;
const EMPLEADOS_CACHE_KEY = "pos_empleados_login_cache";
const DIGITOS_BASE = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

function esCajeroVisible(emp: EmpleadoLogin): boolean {
  const rolNormalizado = (emp.rol ?? "").trim().toLowerCase();
  return rolNormalizado !== "admin";
}

function barajarDigitos(): string[] {
  const copia = [...DIGITOS_BASE];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia;
}

export default function LoginView() {
  const [empleados, setEmpleados] = useState<EmpleadoLogin[]>(() => {
    try {
      const raw = sessionStorage.getItem(EMPLEADOS_CACHE_KEY);
      const parsed = raw ? (JSON.parse(raw) as EmpleadoLogin[]) : [];
      return Array.isArray(parsed) ? parsed.filter(esCajeroVisible) : [];
    } catch {
      return [];
    }
  });
  const [cargandoEmpleados, setCargandoEmpleados] = useState(true);

  const [email, setEmail] = useState(() => getUltimoCorreo());
  const [pin, setPin] = useState("");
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
          .select("id, nombre, email, rol")
          .eq("activo", true)
          .neq("rol", "admin")
          .order("nombre", { ascending: true });

        if (!queryError && Array.isArray(data)) {
          const soloCajeros = data.filter(esCajeroVisible);
          if (cancelado) return;
          setEmpleados(soloCajeros);
          try {
            sessionStorage.setItem(
              EMPLEADOS_CACHE_KEY,
              JSON.stringify(soloCajeros),
            );
          } catch {}
          await guardarDatoLocal(EMPLEADOS_CACHE_KEY, soloCajeros);
          return;
        }
      } catch {
        // Si falla la red, intenta leer respaldo local
      }

      const localDb = await leerDatoLocal<EmpleadoLogin[]>(EMPLEADOS_CACHE_KEY);
      if (!cancelado && Array.isArray(localDb)) {
        setEmpleados(localDb.filter(esCajeroVisible));
      }
    }

    cargarEmpleados().finally(() => {
      if (!cancelado) setCargandoEmpleados(false);
    });

    return () => {
      cancelado = true;
    };
  }, []);

  const seleccionarEmpleado = (emp: EmpleadoLogin) => {
    if (verificando) return;
    setEmail(emp.email);
    setPin("");
    setError("");
    setTeclasAleatorias(barajarDigitos());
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

  const iniciarSesion = async () => {
    const correoLimpio = email.trim();
    if (!correoLimpio) {
      setError("Selecciona un cajero o ingresa tu correo.");
      return;
    }
    if (pin.length < MIN_PIN || pin.length > MAX_PIN) {
      setError("El PIN debe tener entre 4 y 6 dígitos.");
      return;
    }

    setVerificando(true);
    setError("");

    try {
      const { data, error: rpcError } = await supabase.rpc("login_pos", {
        p_email: correoLimpio,
        p_pin: pin,
      });

      if (rpcError) throw rpcError;

      if (!data) {
        setError("Correo o PIN incorrectos.");
        setPin("");
        setTeclasAleatorias(barajarDigitos());
        return;
      }

      guardarSesion(data);
      window.location.href = "/";
    } catch (err) {
      console.error(err);
      setError("Error de conexión. Intenta nuevamente.");
      setPin("");
      setTeclasAleatorias(barajarDigitos());
    } finally {
      setVerificando(false);
    }
  };

  // Soporte para teclado físico (tablet con teclado o PC)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") {
        if (e.key === "Enter" && pin.length >= MIN_PIN) iniciarSesion();
        return;
      }
      if (/^[0-9]$/.test(e.key)) agregarDigito(e.key);
      else if (e.key === "Backspace") borrarDigito();
      else if (e.key === "Enter" && pin.length >= MIN_PIN) iniciarSesion();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pin, email, verificando]);

  const cajerosVisibles = empleados.filter(esCajeroVisible);
  const teclas = teclasAleatorias.slice(0, 9);
  const teclaInferior = teclasAleatorias[9] ?? "0";

  return (
    <div className="min-h-screen flex items-center justify-center px-3 py-2.5 sm:p-4 overflow-y-auto">
      <div className="payno-card w-full max-w-sm rounded-4xl p-6 sm:p-7 space-y-5">
        {/* Encabezado */}
        <div className="text-center space-y-2">
          <div className="payno-btn-primary w-12 h-12 rounded-full mx-auto flex items-center justify-center">
            <Lock className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-lg font-bold text-[#1c273a]">
              Desbloquear POS
            </h1>
            <p className="text-xs text-slate-500">
              Elige tu cajero y marca tu PIN de 4 a 6 dígitos
            </p>
          </div>
        </div>

        {/* Lista de íconos de cajeros con nombre (sin admin) */}
        {cajerosVisibles.length > 0 && (
          <div className="space-y-2">
            <p className="text-[11px] font-semibold text-slate-500 px-1">
              Cajeros
            </p>
            <div className="grid grid-cols-3 gap-2 max-h-40 overflow-y-auto pr-0.5">
              {cajerosVisibles.map((emp) => {
                const seleccionado =
                  email.trim().toLowerCase() === emp.email.trim().toLowerCase();

                return (
                  <button
                    key={emp.id}
                    type="button"
                    disabled={verificando}
                    onClick={() => seleccionarEmpleado(emp)}
                    className={`p-2.5 rounded-2xl border flex flex-col items-center justify-center gap-1.5 text-center transition min-w-0 ${
                      seleccionado
                        ? "bg-[#2f4364] text-white border-[#2f4364] shadow-sm"
                        : "bg-white/85 text-[#1c273a] border-white hover:bg-white"
                    }`}
                  >
                    <div
                      className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                        seleccionado
                          ? "bg-white/20 text-white"
                          : "bg-slate-100 text-[#2f4364]"
                      }`}
                    >
                      <User className="w-4 h-4" strokeWidth={1.6} />
                    </div>
                    <span className="text-[11px] font-semibold leading-tight truncate w-full">
                      {emp.nombre}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {cargandoEmpleados && cajerosVisibles.length === 0 && (
          <p className="text-center text-[11px] text-slate-400">
            Cargando cajeros...
          </p>
        )}

        {/* Correo (autocompletado al tocar un cajero o editable para admin) */}
        <div className="relative">
          <Mail
            className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2"
            strokeWidth={1.5}
          />
          <input
            type="email"
            placeholder="correo@negocio.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setError("");
            }}
            className="w-full pl-11 pr-4 py-3 rounded-full bg-white/90 border border-white shadow-sm text-sm text-[#1c273a] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
          />
        </div>

        {/* Indicadores visuales de PIN (6 puntos) */}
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
              <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
              {error}
            </p>
          )}
        </div>

        {/* Teclado numérico tipo Android con números aleatorios */}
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

          {/* Botón Borrar */}
          <button
            type="button"
            onClick={borrarDigito}
            disabled={verificando || pin.length === 0}
            aria-label="Borrar"
            className="h-16 w-16 mx-auto rounded-full bg-slate-200/50 hover:bg-slate-200/80 text-slate-600 flex items-center justify-center active:scale-90 transition disabled:opacity-35"
          >
            <Delete className="w-5 h-5" strokeWidth={1.5} />
          </button>

          {/* Tecla numérica aleatoria inferior */}
          <button
            type="button"
            onClick={() => agregarDigito(teclaInferior)}
            disabled={verificando}
            className="h-16 w-16 mx-auto rounded-full bg-white/85 hover:bg-white border border-white shadow-sm text-2xl font-light text-[#1c273a] flex items-center justify-center active:scale-90 transition"
          >
            {teclaInferior}
          </button>

          {/* Botón Confirmar (Check) */}
          <button
            type="button"
            onClick={iniciarSesion}
            disabled={verificando || pin.length < MIN_PIN}
            aria-label="Entrar"
            className="payno-btn-primary h-16 w-16 mx-auto rounded-full flex items-center justify-center active:scale-90 transition disabled:opacity-35"
          >
            <Check className="w-6 h-6" strokeWidth={2} />
          </button>
        </div>

        {verificando && (
          <p className="text-center text-xs text-slate-500 animate-pulse">
            Verificando PIN...
          </p>
        )}
      </div>
    </div>
  );
}