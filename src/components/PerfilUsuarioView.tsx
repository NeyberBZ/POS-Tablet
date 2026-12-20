import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import {
  cerrarSesion,
  getUsuarioActual,
  guardarSesion,
  type UsuarioPOS,
} from "../lib/auth";
import { suscribirPushCajero } from "../lib/pushCajeros";
import PatronAcceso3x3, { type EstadoPatron } from "./PatronAcceso3x3";
import { toast } from "sonner";
import {
  ArrowLeft,
  Bell,
  BellRing,
  CheckCircle2,
  Grid3X3,
  KeyRound,
  LogOut,
  Save,
  Shield,
  User,
} from "lucide-react";

const AVATARES_DISPONIBLES = [
  { id: "hombre_1", label: "Hombre 1", src: "/avatars/hombre_1.svg" },
  { id: "hombre_2", label: "Hombre 2", src: "/avatars/hombre_2.svg" },
  { id: "hombre_3", label: "Hombre 3", src: "/avatars/hombre_3.svg" },
  { id: "mujer_1", label: "Mujer 1", src: "/avatars/mujer_1.svg" },
  { id: "mujer_2", label: "Mujer 2", src: "/avatars/mujer_2.svg" },
  { id: "mujer_3", label: "Mujer 3", src: "/avatars/mujer_3.svg" },
] as const;

export default function PerfilUsuarioView() {
  const [montado, setMontado] = useState(false);
  const [usuarioActual, setUsuarioActual] = useState<UsuarioPOS | null>(null);

  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [avatar, setAvatar] = useState("/avatars/hombre_1.svg");
  const [guardandoDatos, setGuardandoDatos] = useState(false);

  // Cambio de PIN (contraseña del POS)
  const [pinActual, setPinActual] = useState("");
  const [pinNuevo, setPinNuevo] = useState("");
  const [pinConfirmar, setPinConfirmar] = useState("");
  const [guardandoPin, setGuardandoPin] = useState(false);

  // Cambio de patrón 3x3
  const [patronPendiente, setPatronPendiente] = useState<string>("");
  const [patronKey, setPatronKey] = useState(0);
  const [estadoPatron, setEstadoPatron] = useState<EstadoPatron>("neutral");
  const [guardandoPatron, setGuardandoPatron] = useState(false);

  // Alertas Push (pagos con billetera digital)
  const [pushActivo, setPushActivo] = useState(false);
  const [activandoPush, setActivandoPush] = useState(false);

  const usuarioId = usuarioActual?.id ?? null;

  // Hidratación segura: leer localStorage solo en cliente
  useEffect(() => {
    const u = getUsuarioActual();
    setUsuarioActual(u);
    if (u) {
      setNombre(u.nombre ?? "");
      setEmail(u.email ?? "");
      setAvatar(u.avatar || "/avatars/hombre_1.svg");
    }
    setMontado(true);
  }, []);

  useEffect(() => {
    let cancelado = false;

    async function cargarAvatarActual() {
      if (!usuarioId || !navigator.onLine) return;

      const { data, error } = await supabase
        .from("usuarios_pos")
        .select("nombre, email, avatar")
        .eq("id", usuarioId)
        .maybeSingle();

      if (cancelado || error || !data) return;

      setUsuarioActual((prev) => {
        if (!prev) return prev;
        const nombreSync = data.nombre ?? prev.nombre ?? "";
        const emailSync = data.email ?? prev.email ?? "";
        const avatarSync = data.avatar || prev.avatar || "/avatars/hombre_1.svg";

        setNombre(nombreSync);
        setEmail(emailSync);
        setAvatar(avatarSync);

        const actualizado: UsuarioPOS = {
          ...prev,
          nombre: nombreSync,
          email: emailSync,
          avatar: avatarSync,
        };
        guardarSesion(actualizado);
        return actualizado;
      });
    }

    void cargarAvatarActual();
    return () => {
      cancelado = true;
    };
  }, [usuarioId]);

  useEffect(() => {
    let cancelado = false;

    async function verificarSuscripcionPush() {
      if (
        !usuarioId ||
        typeof window === "undefined" ||
        !("serviceWorker" in navigator) ||
        !("PushManager" in window)
      ) {
        return;
      }

      try {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (!sub?.endpoint || cancelado) return;

        if (!navigator.onLine) {
          if (!cancelado) setPushActivo(true);
          return;
        }

        const { data } = await supabase
          .from("push_suscripciones")
          .select("id")
          .eq("usuario_id", usuarioId)
          .eq("endpoint", sub.endpoint)
          .eq("activo", true)
          .maybeSingle();

        if (!cancelado) setPushActivo(Boolean(data));
      } catch {
        // Ignora fallos al consultar el estado local del SW
      }
    }

    void verificarSuscripcionPush();
    return () => {
      cancelado = true;
    };
  }, [usuarioId]);

  if (!montado) {
    return (
      <div className="max-w-xl mx-auto space-y-5 pb-8">
        <div className="payno-card rounded-[28px] p-5 text-sm text-slate-500">
          Cargando perfil...
        </div>
      </div>
    );
  }

  if (!usuarioActual) {
    return (
      <div className="max-w-md mx-auto payno-card rounded-4xl p-6 text-center space-y-3">
        <p className="text-sm font-semibold text-[#1c273a]">
          Sesión no iniciada
        </p>
        <a
          href="/login"
          className="payno-btn-primary inline-flex px-5 py-2.5 rounded-full text-xs font-semibold"
        >
          Ir a iniciar sesión
        </a>
      </div>
    );
  }

  async function guardarDatosYAvatar(e: React.FormEvent) {
    e.preventDefault();
    if (!usuarioActual || guardandoDatos) return;

    const nombreLimpio = (nombre ?? "").trim();
    const emailLimpio = (email ?? "").trim().toLowerCase();
    if (!nombreLimpio || !emailLimpio) {
      toast.warning("Completa nombre y correo.");
      return;
    }

    setGuardandoDatos(true);
    try {
      const { data, error } = await supabase.rpc("actualizar_perfil_pos", {
        p_usuario_id: usuarioActual.id,
        p_nombre: nombreLimpio,
        p_email: emailLimpio,
        p_avatar: avatar,
      });

      if (error) throw error;

      const fila = Array.isArray(data) ? data[0] : data;
      const actualizado: UsuarioPOS = {
        id: usuarioActual.id,
        rol: usuarioActual.rol,
        nombre: fila?.nombre ?? nombreLimpio,
        email: fila?.email ?? emailLimpio,
        avatar: fila?.avatar ?? avatar,
      };

      setUsuarioActual(actualizado);
      guardarSesion(actualizado);
      toast.success("Datos y avatar actualizados.");
    } catch (err) {
      console.error(err);
      toast.error("No se pudo actualizar el perfil.");
    } finally {
      setGuardandoDatos(false);
    }
  }

  async function guardarNuevoPin(e: React.FormEvent) {
    e.preventDefault();
    if (!usuarioActual || guardandoPin) return;

    const pinActualLimpio = pinActual ?? "";
    const pinNuevoLimpio = pinNuevo ?? "";
    const pinConfirmarLimpio = pinConfirmar ?? "";

    if (!/^[0-9]{4,6}$/.test(pinNuevoLimpio)) {
      toast.warning("El nuevo PIN debe tener entre 4 y 6 dígitos.");
      return;
    }
    if (pinNuevoLimpio !== pinConfirmarLimpio) {
      toast.warning("La confirmación del PIN no coincide.");
      return;
    }

    setGuardandoPin(true);
    try {
      const { error } = await supabase.rpc("cambiar_pin_usuario_pos", {
        p_usuario_id: usuarioActual.id,
        p_pin_actual: pinActualLimpio,
        p_pin_nuevo: pinNuevoLimpio,
      });

      if (error) throw error;

      setPinActual("");
      setPinNuevo("");
      setPinConfirmar("");
      toast.success("PIN actualizado correctamente.");
    } catch (err) {
      console.error(err);
      const msg =
        (err as { message?: string })?.message || "No se pudo cambiar el PIN.";
      toast.error(msg);
    } finally {
      setGuardandoPin(false);
    }
  }

  async function guardarPatron() {
    if (!usuarioActual || guardandoPatron) return;
    if (!patronPendiente) {
      toast.warning("Dibuja un patrón de al menos 4 puntos primero.");
      return;
    }

    setGuardandoPatron(true);
    setEstadoPatron("neutral");
    try {
      const { error } = await supabase.rpc("establecer_patron_usuario_pos", {
        p_email: (email ?? "").trim().toLowerCase() || usuarioActual.email,
        p_patron: patronPendiente,
      });

      if (error) throw error;

      setEstadoPatron("success");
      setPatronPendiente("");
      setTimeout(() => {
        setEstadoPatron("neutral");
        setPatronKey((k) => k + 1);
      }, 900);
      toast.success("Patrón de acceso actualizado.");
    } catch (err) {
      console.error(err);
      setEstadoPatron("error");
      toast.error("No se pudo guardar el patrón.");
      setTimeout(() => {
        setEstadoPatron("neutral");
        setPatronKey((k) => k + 1);
      }, 900);
    } finally {
      setGuardandoPatron(false);
    }
  }

  async function handleActivarPush() {
    if (activandoPush) return;

    if (
      typeof window === "undefined" ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window)
    ) {
      toast.warning("Este navegador no soporta notificaciones Push.");
      return;
    }

    setActivandoPush(true);
    try {
      const ok = await suscribirPushCajero();
      if (!ok) {
        toast.error(
          "No se pudo activar Push. Revisa permisos o la clave VAPID.",
        );
        return;
      }
      setPushActivo(true);
      toast.success("Dispositivo vinculado para alertas de cajero.");
    } catch (err) {
      console.error(err);
      toast.error("Error al vincular las notificaciones Push.");
    } finally {
      setActivandoPush(false);
    }
  }

  return (
    <div className="max-w-xl mx-auto space-y-5 pb-8">
      {/* Cabecera */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <a
            href="/"
            className="w-9 h-9 rounded-full bg-white/85 hover:bg-white border border-white flex items-center justify-center text-[#1c273a] shrink-0"
            title="Volver al POS"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.7} />
          </a>
          <div className="min-w-0">
            <p className="text-xs text-slate-500">Cuenta del POS</p>
            <h1 className="text-xl font-bold text-[#1c273a] truncate">
              Mi Perfil
            </h1>
          </div>
        </div>

        <button
          type="button"
          onClick={cerrarSesion}
          className="payno-card w-9 h-9 rounded-full flex items-center justify-center text-slate-500 hover:text-red-600 transition shrink-0"
          title="Cerrar sesión"
        >
          <LogOut className="w-4 h-4" strokeWidth={1.6} />
        </button>
      </div>

      {/* Datos personales y Avatar */}
      <form
        onSubmit={guardarDatosYAvatar}
        className="payno-card rounded-[28px] p-5 space-y-5"
      >
        <div className="flex items-center gap-4">
          <img
            src={avatar}
            alt={nombre || "Avatar"}
            className="w-16 h-16 rounded-full bg-white border-2 border-white shadow-sm object-cover shrink-0"
          />
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-100 text-[#2f4364] text-[11px] font-semibold">
              {usuarioActual.rol === "admin" ? (
                <Shield className="w-3 h-3" />
              ) : (
                <User className="w-3 h-3" />
              )}
              {usuarioActual.rol === "admin" ? "Administrador" : "Cajero"}
            </div>
            <p className="text-sm font-bold text-[#1c273a] mt-1 truncate">
              {nombre || usuarioActual.nombre}
            </p>
          </div>
        </div>

        {/* Selector de avatars SVG */}
        <div className="space-y-2">
          <span className="block text-xs font-semibold text-slate-600">
            Avatar
          </span>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
            {AVATARES_DISPONIBLES.map((item) => {
              const activo = avatar === item.src;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setAvatar(item.src)}
                  className={`p-1.5 rounded-2xl border flex flex-col items-center gap-1 transition ${
                    activo
                      ? "bg-[#1c273a] text-white border-[#1c273a] shadow-xs"
                      : "bg-white/85 text-slate-600 border-white hover:bg-white"
                  }`}
                >
                  <img
                    src={item.src}
                    alt={item.label}
                    className="w-11 h-11 rounded-full object-cover bg-slate-100"
                  />
                  <span className="text-[10px] font-semibold truncate w-full text-center">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-slate-600 px-1">
              Nombre
            </label>
            <input
              type="text"
              required
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              className="w-full px-4 py-3 rounded-2xl bg-white/90 border border-white text-sm text-[#1c273a] focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-slate-600 px-1">
              Correo
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-4 py-3 rounded-2xl bg-white/90 border border-white text-sm text-[#1c273a] focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={guardandoDatos}
          className="payno-btn-primary w-full py-3 rounded-full text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          {guardandoDatos ? "Guardando..." : "Guardar datos y avatar"}
        </button>
      </form>

      {/* Alertas Push (pagos digitales) */}
      <div className="payno-card rounded-[28px] p-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-full bg-slate-100 text-[#2f4364] flex items-center justify-center shrink-0">
            {pushActivo ? (
              <BellRing className="w-5 h-5" strokeWidth={1.7} />
            ) : (
              <Bell className="w-5 h-5" strokeWidth={1.7} />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[#1c273a]">
              Alertas de pagos digitales
            </h2>
            <p className="text-xs text-slate-500 truncate">
              {pushActivo
                ? "Vinculado en este dispositivo"
                : "Pendiente de activar en este celular"}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={activandoPush}
          onClick={handleActivarPush}
          className="payno-btn-primary px-4 py-2.5 rounded-full text-xs font-semibold shrink-0 disabled:opacity-50"
        >
          {activandoPush
            ? "Activando..."
            : pushActivo
              ? "Revalidar"
              : "Activar"}
        </button>
      </div>

      {/* Cambiar PIN (contraseña) */}
      <form
        onSubmit={guardarNuevoPin}
        className="payno-card rounded-[28px] p-5 space-y-4"
      >
        <div className="flex items-center gap-2 text-[#1c273a]">
          <KeyRound className="w-4 h-4 text-[#2f4364]" />
          <h2 className="text-sm font-bold">Cambiar PIN de acceso</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            required
            placeholder="PIN actual"
            value={pinActual}
            onChange={(e) => setPinActual(e.target.value.replace(/\D/g, ""))}
            className="px-4 py-3 rounded-2xl bg-white/90 border border-white text-sm"
          />
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            required
            placeholder="Nuevo PIN (4-6)"
            value={pinNuevo}
            onChange={(e) => setPinNuevo(e.target.value.replace(/\D/g, ""))}
            className="px-4 py-3 rounded-2xl bg-white/90 border border-white text-sm"
          />
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            required
            placeholder="Confirmar PIN"
            value={pinConfirmar}
            onChange={(e) => setPinConfirmar(e.target.value.replace(/\D/g, ""))}
            className="px-4 py-3 rounded-2xl bg-white/90 border border-white text-sm"
          />
        </div>

        <button
          type="submit"
          disabled={guardandoPin}
          className="payno-btn-primary w-full py-3 rounded-full text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <CheckCircle2 className="w-4 h-4" />
          {guardandoPin ? "Actualizando PIN..." : "Actualizar PIN"}
        </button>
      </form>

      {/* Cambiar Patrón 3x3 */}
      <div className="payno-card rounded-[28px] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[#1c273a]">
            <Grid3X3 className="w-4 h-4 text-[#2f4364]" />
            <h2 className="text-sm font-bold">Patrón de desbloqueo 3x3</h2>
          </div>
          {patronPendiente && (
            <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full">
              Patrón listo
            </span>
          )}
        </div>

        <PatronAcceso3x3
          key={patronKey}
          estado={estadoPatron}
          bloqueado={guardandoPatron}
          minNodos={4}
          onCambio={() => {
            if (patronPendiente) setPatronPendiente("");
          }}
          onCompletar={(secuencia, clave) => {
            const nodos = Array.isArray(secuencia) ? secuencia : [];
            if (!clave || nodos.length < 4) {
              setEstadoPatron("error");
              toast.warning("Conecta al menos 4 puntos.");
              setTimeout(() => {
                setEstadoPatron("neutral");
                setPatronKey((k) => k + 1);
              }, 700);
              return;
            }
            setPatronPendiente(clave);
          }}
        />

        <button
          type="button"
          disabled={guardandoPatron || !patronPendiente}
          onClick={guardarPatron}
          className="payno-btn-primary w-full py-3 rounded-full text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-45"
        >
          <Save className="w-4 h-4" />
          {guardandoPatron ? "Guardando patrón..." : "Guardar nuevo patrón"}
        </button>
      </div>
    </div>
  );
}