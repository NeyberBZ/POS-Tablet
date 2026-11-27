import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { cerrarSesion, getUsuarioActual } from "../lib/auth";
import {
  UserPlus,
  Shield,
  UserCheck,
  LogOut,
  CheckCircle2,
  AlertCircle,
  Users,
} from "lucide-react";

interface UsuarioPOSItem {
  id: string;
  nombre: string;
  email: string;
  rol: "admin" | "cajero";
  activo?: boolean;
}

const USUARIOS_CACHE_KEY = "pos_usuarios_listado";

export default function UsuariosView() {
  const actual = getUsuarioActual();

  const [usuarios, setUsuarios] = useState<UsuarioPOSItem[]>(() => {
    try {
      const raw = sessionStorage.getItem(USUARIOS_CACHE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [cargandoLista, setCargandoLista] = useState(true);

  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [pin, setPin] = useState("");
  const [rol, setRol] = useState<"cajero" | "admin">("cajero");
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState<{
    tipo: "ok" | "err";
    texto: string;
  } | null>(null);

  useEffect(() => {
    async function cargarUsuarios() {
      try {
        const { data, error } = await supabase.rpc("listar_usuarios_pos");
        if (!error && Array.isArray(data)) {
          setUsuarios(data);
          sessionStorage.setItem(USUARIOS_CACHE_KEY, JSON.stringify(data));
          return;
        }

        // Fallback directo por si la tabla permite SELECT por RLS
        const { data: rows } = await supabase
          .from("usuarios_pos")
          .select("id, nombre, email, rol, activo")
          .order("nombre");

        if (rows) {
          setUsuarios(rows as UsuarioPOSItem[]);
          sessionStorage.setItem(USUARIOS_CACHE_KEY, JSON.stringify(rows));
        }
      } finally {
        setCargandoLista(false);
      }
    }

    cargarUsuarios();
  }, []);

  if (actual && actual.rol !== "admin") {
    return (
      <div className="max-w-md mx-auto payno-card rounded-[28px] p-6 text-center space-y-3">
        <p className="text-sm font-semibold text-[#1c273a]">
          Acceso restringido a administradores
        </p>
        <a
          href="/"
          className="payno-btn-primary inline-block px-5 py-2.5 rounded-full text-xs font-semibold"
        >
          Ir al Punto de Venta
        </a>
      </div>
    );
  }

  async function crearUsuario(e: React.FormEvent) {
    e.preventDefault();
    if (guardando) return;

    const nombreLimpio = nombre.trim();
    const correoLimpio = email.trim().toLowerCase();
    if (!nombreLimpio || !correoLimpio) return;

    if (!/^[0-9]{4,6}$/.test(pin)) {
      setMensaje({
        tipo: "err",
        texto: "El PIN debe tener entre 4 y 6 números.",
      });
      return;
    }

    setGuardando(true);
    setMensaje(null);

    try {
      const { data, error } = await supabase.rpc("crear_usuario_pos", {
        p_nombre: nombreLimpio,
        p_email: correoLimpio,
        p_pin: pin,
        p_rol: rol,
      });

      if (error) throw error;

      if (data) {
        const actualizados = [data as UsuarioPOSItem, ...usuarios];
        setUsuarios(actualizados);
        sessionStorage.setItem(
          USUARIOS_CACHE_KEY,
          JSON.stringify(actualizados),
        );
      }

      setNombre("");
      setEmail("");
      setPin("");
      setRol("cajero");
      setMensaje({
        tipo: "ok",
        texto: `Usuario "${nombreLimpio}" (${rol}) creado correctamente.`,
      });
    } catch (err: any) {
      console.error(err);
      const msg =
        err?.message?.includes("duplicate") || err?.message?.includes("unique")
          ? "Ese correo ya está registrado."
          : "No se pudo crear el usuario.";
      setMensaje({ tipo: "err", texto: msg });
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="max-w-xl mx-auto space-y-5">
      {/* Header estilo Payno */}
      <div className="flex justify-between items-center">
        <div>
          <p className="text-xs text-slate-500">Administración</p>
          <h1 className="text-xl font-bold text-[#1c273a]">Usuarios y Roles</h1>
        </div>

        <div className="flex items-center gap-2">
          <span className="payno-card px-3.5 py-1.5 rounded-full text-xs font-semibold text-[#2f4364]">
            {usuarios.length} usuario(s)
          </span>

          <button
            onClick={cerrarSesion}
            className="payno-card w-9 h-9 rounded-full flex items-center justify-center text-slate-500 hover:text-red-600 active:scale-95 transition"
            title="Bloquear POS"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {/* Formulario Crear Usuario */}
      <form
        onSubmit={crearUsuario}
        className="payno-card rounded-[28px] p-6 space-y-4"
      >
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-full bg-white/90 border border-slate-200/60 flex items-center justify-center text-[#2f4364]">
            <UserPlus className="w-4 h-4" strokeWidth={1.5} />
          </span>
          <div>
            <h2 className="font-bold text-sm text-[#1c273a]">Nuevo Usuario</h2>
            <p className="text-[11px] text-slate-500">
              Cajeros acceden a POS, Ventas y Gastos
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <input
            type="text"
            required
            placeholder="Nombre completo"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            className="w-full p-3.5 bg-white/85 border border-white rounded-2xl text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
          />

          <input
            type="email"
            required
            placeholder="Correo electrónico"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full p-3.5 bg-white/85 border border-white rounded-2xl text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
          />

          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            required
            placeholder="PIN (4 a 6 dígitos numéricos)"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            className="w-full p-3.5 bg-white/85 border border-white rounded-2xl text-sm tracking-widest shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
          />
        </div>

        {/* Selector de Rol en cápsula */}
        <div className="space-y-1.5">
          <span className="block text-xs font-semibold text-slate-600 px-1">
            Rol del usuario
          </span>
          <div className="grid grid-cols-2 gap-2 bg-slate-200/60 p-1 rounded-full">
            <button
              type="button"
              onClick={() => setRol("cajero")}
              className={`py-2 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                rol === "cajero"
                  ? "bg-white text-[#1c273a] shadow-sm"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" strokeWidth={1.5} />
              Cajero
            </button>
            <button
              type="button"
              onClick={() => setRol("admin")}
              className={`py-2 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                rol === "admin"
                  ? "bg-white text-[#1c273a] shadow-sm"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              <Shield className="w-3.5 h-3.5" strokeWidth={1.5} />
              Admin
            </button>
          </div>
        </div>

        {mensaje && (
          <div
            className={`p-3 rounded-2xl text-xs font-medium flex items-center gap-2 ${
              mensaje.tipo === "ok"
                ? "bg-emerald-50 text-emerald-700"
                : "bg-red-50 text-red-700"
            }`}
          >
            {mensaje.tipo === "ok" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            )}
            <span>{mensaje.texto}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={guardando}
          className="payno-btn-primary w-full py-3.5 rounded-full font-semibold text-sm active:scale-[0.98] transition disabled:opacity-50"
        >
          {guardando ? "Creando..." : "Crear Usuario"}
        </button>
      </form>

      {/* Listado de Usuarios Registrados */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2 px-1">
          <Users className="w-4 h-4 text-[#2f4364]" strokeWidth={1.5} />
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Usuarios Registrados
          </h2>
        </div>

        <div className="payno-card rounded-[26px] divide-y divide-slate-200/50 overflow-hidden">
          {usuarios.map((u) => (
            <div
              key={u.id}
              className="p-4 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-white/90 border border-slate-200/60 flex items-center justify-center text-[#2f4364] font-bold text-sm shrink-0">
                  {u.nombre.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#1c273a] truncate">
                    {u.nombre}
                  </p>
                  <p className="text-xs text-slate-400 truncate">{u.email}</p>
                </div>
              </div>

              <span
                className={`px-3 py-1 rounded-full text-xs font-semibold capitalize shrink-0 ${
                  u.rol === "admin"
                    ? "bg-[#2f4364] text-white"
                    : "bg-white/90 border border-slate-200/70 text-[#2f4364]"
                }`}
              >
                {u.rol}
              </span>
            </div>
          ))}

          {!cargandoLista && usuarios.length === 0 && (
            <p className="p-8 text-center text-slate-400 text-sm">
              No hay usuarios registrados.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
