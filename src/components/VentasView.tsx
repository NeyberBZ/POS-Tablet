import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { cerrarSesion, getUsuarioActual } from "../lib/auth";
import { guardarDatoLocal, leerDatoLocal } from "../lib/offlineDb";
import { sincronizarColaOffline } from "../lib/syncOffline";
import {
  Receipt,
  LogOut,
  WifiOff,
  Banknote,
  Smartphone,
  CreditCard,
  User,
} from "lucide-react";

interface VentaRegistro {
  id: string;
  sesion_caja_id?: string | null;
  usuario_id?: string | null;
  cajero_nombre?: string | null;
  total: number;
  metodo_pago: "efectivo" | "tarjeta" | "yape_plin" | string;
  created_at: string;
}

export default function VentasView() {
  const usuario = getUsuarioActual();
  const esAdmin = usuario?.rol === "admin";
  const cacheKey = `ventas_pos_${usuario?.rol || "invitado"}_${usuario?.id || "anon"}`;

  const [ventas, setVentas] = useState<VentaRegistro[]>(() => {
    try {
      const raw = sessionStorage.getItem(cacheKey);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [cargando, setCargando] = useState(true);
  const [modoOffline, setModoOffline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );

  function filtrarPorPermisos(lista: VentaRegistro[]): VentaRegistro[] {
    if (!usuario?.id) return [];
    if (esAdmin) return lista;
    return lista.filter((v) => v.usuario_id === usuario.id);
  }

  async function cargarVentas() {
    if (!usuario?.id) {
      setVentas([]);
      setCargando(false);
      return;
    }

    const online = typeof navigator === "undefined" ? true : navigator.onLine;
    setModoOffline(!online);

    try {
      if (!online) throw new Error("OFFLINE");

      await sincronizarColaOffline();

      const { data, error } = await supabase.rpc("obtener_ventas_pos", {
        p_usuario_id: usuario.id,
        p_rol: usuario.rol,
      });

      if (error || !Array.isArray(data)) throw error || new Error("RPC_ERR");

      const permitidas = filtrarPorPermisos(data as VentaRegistro[]);
      setVentas(permitidas);
      try {
        sessionStorage.setItem(cacheKey, JSON.stringify(permitidas));
      } catch {}
      await guardarDatoLocal(cacheKey, permitidas);
      setModoOffline(false);
    } catch {
      setModoOffline(true);
      const localDb = await leerDatoLocal<VentaRegistro[]>(cacheKey);
      if (Array.isArray(localDb)) {
        setVentas(filtrarPorPermisos(localDb));
      }
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    cargarVentas();

    const onOnline = () => cargarVentas();
    const onOffline = () => setModoOffline(true);

    window.addEventListener("pos:sync-offline", onOnline);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    return () => {
      window.removeEventListener("pos:sync-offline", onOnline);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [usuario?.id, usuario?.rol, esAdmin, cacheKey]);

  const totalVendido = ventas.reduce((acc, v) => acc + Number(v.total), 0);

  function iconoMetodo(metodo: string) {
    if (metodo === "yape_plin") {
      return <Smartphone className="w-4 h-4" strokeWidth={1.5} />;
    }
    if (metodo === "tarjeta") {
      return <CreditCard className="w-4 h-4" strokeWidth={1.5} />;
    }
    return <Banknote className="w-4 h-4" strokeWidth={1.5} />;
  }

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      {/* Header estilo Payno */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs text-slate-500">
            {esAdmin ? "Todas las operaciones" : "Mis ventas registradas"}
          </p>
          <h1 className="text-xl font-bold text-[#1c273a]">
            {esAdmin ? "Listado de Ventas" : "Mis Ventas"}
          </h1>
        </div>

        <div className="flex items-center gap-2">
          {modoOffline && (
            <span className="payno-card px-3 py-1.5 rounded-full text-xs font-semibold text-amber-700 flex items-center gap-1.5">
              <WifiOff className="w-3.5 h-3.5" strokeWidth={1.5} />
              Offline
            </span>
          )}

          <span className="payno-card px-3.5 py-1.5 rounded-full text-xs font-semibold text-[#2f4364]">
            {ventas.length} venta(s)
          </span>

          <button
            onClick={cerrarSesion}
            className="payno-card w-9 h-9 rounded-full flex items-center justify-center text-slate-500 hover:text-red-600 active:scale-95 transition shrink-0"
            title="Bloquear POS"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {/* Tarjeta Resumen */}
      <div className="payno-card rounded-[28px] p-5 flex items-center justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {esAdmin ? "Total general de ventas" : "Total de tus ventas"}
          </p>
          <p className="text-3xl font-light tracking-tight text-[#1c273a] mt-1">
            S/ {totalVendido.toFixed(2)}
          </p>
        </div>
        <div className="w-11 h-11 rounded-full bg-[#2f4364]/10 text-[#2f4364] flex items-center justify-center">
          <Receipt className="w-5 h-5" strokeWidth={1.5} />
        </div>
      </div>

      {/* Listado de Ventas */}
      <div className="payno-card rounded-[26px] divide-y divide-slate-200/50 overflow-hidden">
        {ventas.map((v) => (
          <div
            key={v.id}
            className="p-4 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-full bg-white/90 border border-slate-200/60 text-[#2f4364] flex items-center justify-center shrink-0">
                {iconoMetodo(v.metodo_pago)}
              </div>
              <div className="min-w-0">
                <p className="font-semibold text-sm text-[#1c273a] capitalize">
                  {v.metodo_pago.replace("_", "/")}
                </p>
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <span>
                    {new Date(v.created_at).toLocaleDateString([], {
                      day: "2-digit",
                      month: "short",
                    })}{" "}
                    ·{" "}
                    {new Date(v.created_at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                  {esAdmin && v.cajero_nombre && (
                    <span className="inline-flex items-center gap-1 text-[#2f4364] font-medium truncate">
                      · <User className="w-3 h-3 shrink-0" strokeWidth={1.5} />
                      {v.cajero_nombre}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <span className="font-bold text-sm text-[#1c273a] shrink-0">
              +S/ {Number(v.total).toFixed(2)}
            </span>
          </div>
        ))}

        {!cargando && ventas.length === 0 && (
          <p className="p-8 text-center text-slate-400 text-sm">
            {esAdmin
              ? "No hay ventas registradas."
              : "Aún no tienes ventas registradas."}
          </p>
        )}
      </div>
    </div>
  );
}
