import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { cerrarSesion, getUsuarioActual } from "../lib/auth";
import { guardarDatoLocal, leerDatoLocal } from "../lib/offlineDb";
import { sincronizarColaOffline } from "../lib/syncOffline";
import { toast } from "sonner";
import Swal from "sweetalert2";
import "sweetalert2/dist/sweetalert2.min.css";
import {
  ReceiptText,
  LogOut,
  WifiOff,
  Banknote,
  Smartphone,
  CreditCard,
  User,
  ChevronDown,
  ChevronUp,
  Calendar,
  Trash2,
} from "lucide-react";

interface DetalleVenta {
  id: string;
  cantidad: number;
  precio_unitario: number;
  productos: { nombre: string } | null;
}

interface VentaRegistro {
  id: string;
  sesion_caja_id?: string | null;
  usuario_id?: string | null;
  cajero_nombre?: string | null;
  descuento?: number | null;
  total: number;
  metodo_pago:
    | "efectivo"
    | "yape"
    | "plin"
    | "tarjeta"
    | "dale"
    | "sip"
    | "otros"
    | "yape_plin"
    | string;
  created_at: string;
  detalle_ventas?: DetalleVenta[];
}

type FiltroVentas = "turno" | "todas";

const SWAL_VENTAS_CUSTOM_CLASS = {
  container: "z-[9999]",
  popup:
    "rounded-[28px] bg-white/95 backdrop-blur-md border border-white shadow-xl p-6 max-w-sm w-full text-[#1c273a]",
  title: "text-base font-bold text-[#1c273a] p-0",
  htmlContainer: "m-0 mt-2 p-0 text-xs text-slate-600",
  actions: "flex items-center justify-end gap-2 mt-5 w-full",
  confirmButton:
    "px-4 py-2.5 rounded-full bg-red-600 hover:bg-red-700 text-white text-xs font-semibold transition active:scale-95 cursor-pointer",
  cancelButton:
    "px-4 py-2.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition active:scale-95 cursor-pointer",
};

function formatearFechaGrupo(isoDate: string): string {
  const fecha = new Date(isoDate);
  const dia = String(fecha.getDate()).padStart(2, "0");
  const mes = String(fecha.getMonth() + 1).padStart(2, "0");
  const anio = fecha.getFullYear();
  return `${dia}-${mes}-${anio}`;
}

export default function VentasView() {
  const usuario = getUsuarioActual();
  const esAdmin = usuario?.rol === "admin";

  const [filtro, setFiltro] = useState<FiltroVentas>("turno");
  const cacheKey = `ventas_pos_${usuario?.rol || "invitado"}_${usuario?.id || "anon"}_${filtro}`;

  const [ventas, setVentas] = useState<VentaRegistro[]>(() => {
    try {
      const raw = sessionStorage.getItem(cacheKey);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [cargando, setCargando] = useState<boolean>(true);
  const [expandida, setExpandida] = useState<string | null>(null);
  const [eliminandoId, setEliminandoId] = useState<string | null>(null);
  const [modoOffline, setModoOffline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );

  function filtrarPorPermisos(lista: VentaRegistro[]): VentaRegistro[] {
    if (!usuario?.id) return [];
    if (esAdmin) return lista;
    return lista.filter((v) => v.usuario_id === usuario.id);
  }

  async function cargarVentas(filtroActual: FiltroVentas) {
    if (!usuario?.id) {
      setVentas([]);
      setCargando(false);
      return;
    }

    const keyActual = `ventas_pos_${usuario.rol}_${usuario.id}_${filtroActual}`;

    try {
      const cached = sessionStorage.getItem(keyActual);
      if (cached) {
        setVentas(filtrarPorPermisos(JSON.parse(cached)));
        setCargando(false);
      } else {
        setCargando(true);
      }
    } catch {
      setCargando(true);
    }

    const online = typeof navigator === "undefined" ? true : navigator.onLine;
    setModoOffline(!online);

    try {
      if (!online) throw new Error("OFFLINE");

      await sincronizarColaOffline();

      const { data, error } = await supabase.rpc("obtener_ventas_pos", {
        p_usuario_id: usuario.id,
        p_rol: usuario.rol,
        p_filtro: filtroActual,
      });

      if (error || !Array.isArray(data)) throw error || new Error("RPC_ERR");

      const permitidas = filtrarPorPermisos(data as VentaRegistro[]);
      setVentas(permitidas);
      try {
        sessionStorage.setItem(keyActual, JSON.stringify(permitidas));
      } catch {}
      await guardarDatoLocal(keyActual, permitidas);
      setModoOffline(false);
    } catch {
      setModoOffline(true);
      const localDb = await leerDatoLocal<VentaRegistro[]>(keyActual);
      if (Array.isArray(localDb)) {
        setVentas(filtrarPorPermisos(localDb));
      }
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    cargarVentas(filtro);

    const onOnline = () => cargarVentas(filtro);
    const onOffline = () => setModoOffline(true);

    window.addEventListener("pos:sync-offline", onOnline);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    return () => {
      window.removeEventListener("pos:sync-offline", onOnline);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [filtro, usuario?.id, usuario?.rol, esAdmin]);

  async function eliminarVenta(venta: VentaRegistro, e: React.MouseEvent) {
    e.stopPropagation();
    if (!esAdmin || !usuario?.id || eliminandoId) return;

    const confirmacion = await Swal.fire({
      title: "¿Eliminar esta venta?",
      html: `<p class="text-xs text-slate-600 leading-relaxed">Se eliminará la venta por <strong class="text-[#1c273a]">S/ ${Number(venta.total || 0).toFixed(2)}</strong> y se repondrá el stock.</p>`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Sí, eliminar",
      cancelButtonText: "Cancelar",
      reverseButtons: true,
      buttonsStyling: false,
      customClass: SWAL_VENTAS_CUSTOM_CLASS,
    });

    if (!confirmacion.isConfirmed) return;

    setEliminandoId(venta.id);
    try {
      if (!navigator.onLine) throw new Error("OFFLINE");

      const { error } = await supabase.rpc("eliminar_venta_pos", {
        p_venta_id: venta.id,
        p_usuario_id: usuario.id,
        p_rol: usuario.rol,
      });

      if (error) throw error;

      const actualizadas = ventas.filter((v) => v.id !== venta.id);
      setVentas(actualizadas);
      if (expandida === venta.id) setExpandida(null);

      try {
        sessionStorage.removeItem("caja_resumen_cache");
        sessionStorage.removeItem("pos_productos_cache");
        sessionStorage.removeItem("stock_productos_cache");
        for (let i = sessionStorage.length - 1; i >= 0; i--) {
          const clave = sessionStorage.key(i);
          if (clave && clave.startsWith("ventas_pos_")) {
            sessionStorage.removeItem(clave);
          }
        }
      } catch {}

      await guardarDatoLocal(cacheKey, actualizadas);
      toast.success("Venta eliminada y stock repuesto.");
    } catch (err) {
      console.error(err);
      toast.error(
        "No se pudo eliminar la venta. Verifica tu conexión o permisos.",
      );
    } finally {
      setEliminandoId(null);
    }
  }

  const totalGeneral = ventas.reduce((acc, v) => acc + Number(v.total || 0), 0);
  const totalDescuentos = ventas.reduce(
    (acc, v) => acc + (Number(v.descuento) || 0),
    0,
  );

  const iconoPago = (metodo: string) => {
    if (metodo === "efectivo") {
      return (
        <Banknote className="w-3.5 h-3.5 text-emerald-600" strokeWidth={1.6} />
      );
    }
    if (metodo === "tarjeta") {
      return (
        <CreditCard className="w-3.5 h-3.5 text-[#2f4364]" strokeWidth={1.6} />
      );
    }
    return (
      <Smartphone className="w-3.5 h-3.5 text-purple-600" strokeWidth={1.6} />
    );
  };

  const gruposPorFecha = ventas.reduce<
    { fechaLabel: string; items: VentaRegistro[] }[]
  >((grupos, venta) => {
    const fechaLabel = formatearFechaGrupo(venta.created_at);
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.fechaLabel === fechaLabel) {
      ultimo.items.push(venta);
    } else {
      grupos.push({ fechaLabel, items: [venta] });
    }
    return grupos;
  }, []);

  const renderFilaVenta = (v: VentaRegistro) => {
    const abierta = expandida === v.id;
    const fecha = new Date(v.created_at);
    const detalles = Array.isArray(v.detalle_ventas) ? v.detalle_ventas : [];
    const descuento = Number(v.descuento) || 0;
    const totalVenta = Number(v.total) || 0;
    const subtotalEstimado = totalVenta + descuento;

    return (
      <div key={v.id}>
        <button
          type="button"
          onClick={() => setExpandida(abierta ? null : v.id)}
          className="w-full p-4 flex items-center justify-between text-left hover:bg-white/60 active:bg-white/80 transition gap-3"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-full bg-white border border-slate-200/70 shadow-2xs flex items-center justify-center text-[#1c273a] shrink-0">
              <ReceiptText className="w-4 h-4" strokeWidth={1.6} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-sm text-[#1c273a]">
                  +S/ {totalVenta.toFixed(2)}
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/90 border border-slate-200/70 text-[11px] font-medium capitalize text-slate-600">
                  {iconoPago(v.metodo_pago)}
                  {v.metodo_pago.replace("_", "/")}
                </span>
                {descuento > 0 && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/70 text-[11px] font-semibold text-emerald-700">
                    Desc. -S/ {descuento.toFixed(2)}
                  </span>
                )}
              </div>

              <p
                className="text-[11px] font-mono text-slate-400 truncate mt-0.5"
                title={v.id}
              >
                {v.id}
              </p>

              <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400 mt-0.5">
                <span>
                  {fecha.toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
                <span>· {detalles.length} ítem(s)</span>
                {esAdmin && v.cajero_nombre && (
                  <span className="inline-flex items-center gap-1 text-[#2f4364] font-medium">
                    · <User className="w-3 h-3 shrink-0" strokeWidth={1.6} />
                    {v.cajero_nombre}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {esAdmin && (
              <button
                type="button"
                disabled={eliminandoId === v.id}
                onClick={(e) => eliminarVenta(v, e)}
                className="w-8 h-8 rounded-full bg-white border border-rose-200/80 text-rose-600 hover:bg-rose-50 flex items-center justify-center active:scale-95 transition disabled:opacity-40 shadow-2xs"
                title="Eliminar venta"
              >
                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
              </button>
            )}
            {abierta ? (
              <ChevronUp
                className="w-4 h-4 text-slate-400 shrink-0"
                strokeWidth={1.6}
              />
            ) : (
              <ChevronDown
                className="w-4 h-4 text-slate-400 shrink-0"
                strokeWidth={1.6}
              />
            )}
          </div>
        </button>

        {abierta && (
          <div className="px-5 pb-4 pt-2.5 bg-white/70 border-t border-slate-200/50 space-y-2">
            {detalles.length === 0 ? (
              <p className="text-xs text-slate-400">Sin detalle disponible.</p>
            ) : (
              detalles.map((d) => (
                <div
                  key={d.id}
                  className="flex justify-between text-xs text-slate-600"
                >
                  <span>
                    <strong className="text-[#1c273a]">{d.cantidad}x</strong>{" "}
                    {d.productos?.nombre || "Producto eliminado"}
                  </span>
                  <span className="font-semibold text-[#1c273a]">
                    S/ {(d.cantidad * Number(d.precio_unitario)).toFixed(2)}
                  </span>
                </div>
              ))
            )}

            {descuento > 0 && (
              <div className="pt-2 mt-2 border-t border-slate-200/60 space-y-1 text-xs">
                <div className="flex justify-between text-slate-500">
                  <span>Subtotal</span>
                  <span>S/ {subtotalEstimado.toFixed(2)}</span>
                </div>
                <div className="flex justify-between font-semibold text-emerald-700">
                  <span>Descuento aplicado</span>
                  <span>-S/ {descuento.toFixed(2)}</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      {/* Header limpio con selector en cápsula */}
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {esAdmin ? "Historial general" : "Mis ventas registradas"}
          </p>
          <h1 className="text-xl font-bold tracking-tight text-[#1c273a]">
            {esAdmin ? "Listado de Ventas" : "Mis Ventas"}
          </h1>
        </div>

        <div className="flex items-center gap-2">
          {modoOffline && (
            <span className="px-3 py-1.5 rounded-full bg-amber-50/90 border border-amber-200/80 text-xs font-semibold text-amber-700 flex items-center gap-1.5 shadow-2xs">
              <WifiOff className="w-3.5 h-3.5" strokeWidth={1.6} />
              Offline
            </span>
          )}

          <div className="flex bg-white/75 backdrop-blur-md border border-white p-1 rounded-full text-xs font-semibold shadow-2xs">
            <button
              type="button"
              onClick={() => {
                setExpandida(null);
                setFiltro("turno");
              }}
              className={`px-3.5 py-1.5 rounded-full transition ${
                filtro === "turno"
                  ? "bg-[#1c273a] text-white shadow-2xs"
                  : "text-slate-500 hover:text-[#1c273a]"
              }`}
            >
              Turno Actual
            </button>
            <button
              type="button"
              onClick={() => {
                setExpandida(null);
                setFiltro("todas");
              }}
              className={`px-3.5 py-1.5 rounded-full transition ${
                filtro === "todas"
                  ? "bg-[#1c273a] text-white shadow-2xs"
                  : "text-slate-500 hover:text-[#1c273a]"
              }`}
            >
              Últimas 50
            </button>
          </div>

          <button
            type="button"
            onClick={cerrarSesion}
            className="w-9 h-9 rounded-full bg-white/80 hover:bg-white border border-white flex items-center justify-center text-slate-500 hover:text-red-600 active:scale-95 transition shrink-0 shadow-2xs"
            title="Bloquear POS"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.6} />
          </button>
        </div>
      </div>

      {/* Tarjeta Resumen */}
      <div className="rounded-[32px] bg-white/82 backdrop-blur-xl border border-white/95 shadow-sm p-5 sm:p-6 flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Total {filtro === "turno" ? "del turno" : "mostrado"}
          </p>
          <p className="text-3xl sm:text-4xl font-semibold tracking-tight text-[#1c273a] mt-1">
            S/ {totalGeneral.toFixed(2)}
          </p>
          {totalDescuentos > 0 && (
            <span className="inline-block mt-2.5 px-3 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/70 text-[11px] font-semibold text-emerald-700">
              Descuentos: -S/ {totalDescuentos.toFixed(2)}
            </span>
          )}
        </div>
        <span className="px-3.5 py-1.5 rounded-full bg-white border border-slate-200/80 text-xs font-semibold text-[#2f4364] shrink-0 shadow-2xs">
          {ventas.length} ticket(s)
        </span>
      </div>

      {/* Listado */}
      {cargando ? (
        <div className="rounded-[28px] bg-white/80 backdrop-blur-xl border border-white p-8 text-center text-slate-400 text-sm shadow-xs">
          Cargando ventas...
        </div>
      ) : ventas.length === 0 ? (
        <div className="rounded-[28px] bg-white/80 backdrop-blur-xl border border-white p-8 text-center text-slate-400 text-sm shadow-xs">
          {esAdmin
            ? "No hay ventas registradas en este filtro."
            : "Aún no tienes ventas registradas en este filtro."}
        </div>
      ) : filtro === "turno" ? (
        <div className="rounded-[28px] bg-white/80 backdrop-blur-xl border border-white/95 shadow-xs divide-y divide-slate-200/50 overflow-hidden">
          {ventas.map((v) => renderFilaVenta(v))}
        </div>
      ) : (
        <div className="space-y-4">
          {gruposPorFecha.map((grupo) => (
            <div key={grupo.fechaLabel} className="space-y-2">
              <div className="flex items-center justify-between px-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2f4364]">
                  <Calendar className="w-3.5 h-3.5" strokeWidth={1.6} />
                  {grupo.fechaLabel}
                </span>
                <span className="text-[11px] font-medium text-slate-400">
                  {grupo.items.length} venta(s)
                </span>
              </div>

              <div className="rounded-[28px] bg-white/80 backdrop-blur-xl border border-white/95 shadow-xs divide-y divide-slate-200/50 overflow-hidden">
                {grupo.items.map((v) => renderFilaVenta(v))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
