import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { getCajaCache, setCajaCache, type SesionCaja } from "../lib/caja";
import { cerrarSesion, getUsuarioActual } from "../lib/auth";
import {
  guardarDatoLocal,
  leerDatoLocal,
  encolarOperacionOffline,
} from "../lib/offlineDb";
import { sincronizarColaOffline } from "../lib/syncOffline";
import { toast } from "sonner";
import Swal from "sweetalert2";
import {
  LogOut,
  WifiOff,
  CreditCard,
  ArrowUpRight,
  ShoppingCart,
  Boxes,
  Receipt,
  PlusCircle,
  Users,
} from "lucide-react";

interface ResumenCaja {
  ventasEfectivo: number;
  ventasYape: number;
  ventasPlin: number;
  ventasTarjeta: number;
  ventasDale: number;
  ventasSip: number;
  ventasOtros: number;
  gastos: number;
}

const RESUMEN_CACHE_KEY = "caja_resumen_cache";
const GASTOS_CACHE_KEY = "gastos_turno_cache";
const RESUMEN_INICIAL: ResumenCaja = {
  ventasEfectivo: 0,
  ventasYape: 0,
  ventasPlin: 0,
  ventasTarjeta: 0,
  ventasDale: 0,
  ventasSip: 0,
  ventasOtros: 0,
  gastos: 0,
};

function resolverUsuarioId(): string | null {
  const actual = getUsuarioActual();
  if (actual?.id && String(actual.id).trim().length > 0) {
    return String(actual.id).trim();
  }

  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem("pos_usuario_activo");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.id && String(parsed.id).trim().length > 0) {
          return String(parsed.id).trim();
        }
      }
    } catch {}
  }

  return null;
}

function normalizarMetodo(metodo?: string | null): string {
  return (metodo ?? "").trim().toLowerCase();
}

function acumularVentaPorMetodo(
  acc: ResumenCaja,
  metodo?: string | null,
  monto = 0,
) {
  const m = normalizarMetodo(metodo);
  if (m === "efectivo") {
    acc.ventasEfectivo += monto;
  } else if (m === "yape") {
    acc.ventasYape += monto;
  } else if (m === "plin") {
    acc.ventasPlin += monto;
  } else if (m === "tarjeta") {
    acc.ventasTarjeta += monto;
  } else if (m === "dale") {
    acc.ventasDale += monto;
  } else if (m === "sip") {
    acc.ventasSip += monto;
  } else if (m === "yape_plin" || m === "yape/plin") {
    acc.ventasYape += monto;
  } else {
    acc.ventasOtros += monto;
  }
}

function normalizarResumen(
  rawResumen: Partial<ResumenCaja> | null | undefined,
): ResumenCaja {
  return {
    ventasEfectivo: Number(rawResumen?.ventasEfectivo) || 0,
    ventasYape: Number(rawResumen?.ventasYape) || 0,
    ventasPlin: Number(rawResumen?.ventasPlin) || 0,
    ventasTarjeta: Number(rawResumen?.ventasTarjeta) || 0,
    ventasDale: Number(rawResumen?.ventasDale) || 0,
    ventasSip: Number(rawResumen?.ventasSip) || 0,
    ventasOtros: Number(rawResumen?.ventasOtros) || 0,
    gastos: Number(rawResumen?.gastos) || 0,
  };
}

function leerResumenCache(cajaId?: string): ResumenCaja {
  if (!cajaId) return RESUMEN_INICIAL;
  try {
    const raw = sessionStorage.getItem(RESUMEN_CACHE_KEY);
    if (!raw) return RESUMEN_INICIAL;
    const parsed = JSON.parse(raw);
    return parsed.cajaId === cajaId && parsed.resumen
      ? normalizarResumen(parsed.resumen)
      : RESUMEN_INICIAL;
  } catch {
    return RESUMEN_INICIAL;
  }
}

function guardarResumenCache(cajaId: string, resumen: ResumenCaja) {
  try {
    sessionStorage.setItem(
      RESUMEN_CACHE_KEY,
      JSON.stringify({ cajaId, resumen }),
    );
  } catch {}
}

async function calcularResumenDirecto(cajaId: string): Promise<ResumenCaja> {
  const [{ data: ventasData }, { data: gastosData }] = await Promise.all([
    supabase
      .from("ventas")
      .select("total, metodo_pago")
      .eq("sesion_caja_id", cajaId),
    supabase.from("gastos").select("monto").eq("sesion_caja_id", cajaId),
  ]);

  const acumulado: ResumenCaja = { ...RESUMEN_INICIAL };

  for (const v of ventasData ?? []) {
    const monto = Number(v.total) || 0;
    acumularVentaPorMetodo(acumulado, v.metodo_pago, monto);
  }

  acumulado.gastos = (gastosData ?? []).reduce(
    (acc, g) => acc + (Number(g.monto) || 0),
    0,
  );

  return acumulado;
}

export default function CajaView() {
  const [sesion, setSesion] = useState<SesionCaja | null>(() => getCajaCache());
  const [cargandoCaja, setCargandoCaja] = useState<boolean>(
    () => !getCajaCache(),
  );
  const [resumen, setResumen] = useState<ResumenCaja>(() =>
    leerResumenCache(getCajaCache()?.id),
  );
  const [modoOffline, setModoOffline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );

  const [montoInicial, setMontoInicial] = useState("");
  const [montoReal, setMontoReal] = useState("");
  const [procesando, setProcesando] = useState(false);

  async function sincronizarTodo() {
    const online = typeof navigator === "undefined" ? true : navigator.onLine;
    setModoOffline(!online);

    try {
      if (!online) throw new Error("OFFLINE");
      await sincronizarColaOffline();

      const { data, error } = await supabase.rpc("obtener_resumen_caja");

      let cajaActiva: SesionCaja | null = null;
      let nuevoResumen: ResumenCaja = RESUMEN_INICIAL;

      if (!error && data) {
        cajaActiva = (data.caja ?? null) as SesionCaja | null;
        if (cajaActiva) {
          if (data.resumen) {
            nuevoResumen = normalizarResumen(data.resumen);
          } else {
            nuevoResumen = await calcularResumenDirecto(cajaActiva.id);
          }
        }
      } else {
        const { data: abierta } = await supabase
          .from("sesiones_caja")
          .select("id, fecha_apertura, monto_inicial, estado")
          .eq("estado", "abierta")
          .order("fecha_apertura", { ascending: false })
          .limit(1)
          .maybeSingle();

        cajaActiva = (abierta ?? null) as SesionCaja | null;
        if (cajaActiva) {
          nuevoResumen = await calcularResumenDirecto(cajaActiva.id);
        }
      }

      setSesion(cajaActiva);
      setCajaCache(cajaActiva);
      await guardarDatoLocal("pos_sesion_cache", cajaActiva);

      if (cajaActiva) {
        setResumen(nuevoResumen);
        guardarResumenCache(cajaActiva.id, nuevoResumen);
        await guardarDatoLocal(RESUMEN_CACHE_KEY, {
          cajaId: cajaActiva.id,
          resumen: nuevoResumen,
        });
      } else {
        setResumen(RESUMEN_INICIAL);
        sessionStorage.removeItem(RESUMEN_CACHE_KEY);
      }

      setModoOffline(false);
    } catch {
      const estaSinRed =
        typeof navigator !== "undefined" ? !navigator.onLine : false;
      setModoOffline(estaSinRed);

      const localCaja = await leerDatoLocal<SesionCaja>("pos_sesion_cache");
      if (localCaja) {
        setSesion(localCaja);
        setCajaCache(localCaja);
      }
      const localResumen = await leerDatoLocal<{
        cajaId: string;
        resumen: ResumenCaja;
      }>(RESUMEN_CACHE_KEY);
      if (localResumen?.resumen) {
        setResumen(normalizarResumen(localResumen.resumen));
      }
    } finally {
      setCargandoCaja(false);
    }
  }

  useEffect(() => {
    sincronizarTodo();

    const onOnline = () => sincronizarTodo();
    const onOffline = () => setModoOffline(true);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        sincronizarTodo();
      }
    };

    window.addEventListener("pos:sync-offline", onOnline);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("focus", onOnline);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      window.removeEventListener("pos:sync-offline", onOnline);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("focus", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  async function abrirCaja(e: React.FormEvent) {
    e.preventDefault();
    if (procesando) return;

    const monto = parseFloat(montoInicial);
    if (isNaN(monto) || monto < 0) {
      toast.warning("Ingresa un monto inicial válido.");
      return;
    }

    const ok = await Swal.fire({
      title: "¿Abrir turno de caja?",
      html: `<p style="font-size:14px;color:#334155">Monto inicial en efectivo: <b>S/ ${monto.toFixed(2)}</b></p>`,
      icon: "question",
      showCancelButton: true,
      confirmButtonText: "Abrir Caja",
      cancelButtonText: "Cancelar",
      confirmButtonColor: "#2f4364",
    });
    if (!ok.isConfirmed) return;

    setProcesando(true);
    const abiertaPorId = resolverUsuarioId();

    try {
      if (!navigator.onLine) throw new Error("OFFLINE");

      const { data, error } = await supabase
        .from("sesiones_caja")
        .insert({
          monto_inicial: monto,
          estado: "abierta",
          abierta_por: abiertaPorId,
        })
        .select("id, fecha_apertura, monto_inicial, estado, abierta_por")
        .single();

      if (error) throw error;

      if (data) {
        setCajaCache(data);
        setSesion(data);
        setResumen(RESUMEN_INICIAL);
        guardarResumenCache(data.id, RESUMEN_INICIAL);
        await guardarDatoLocal("pos_sesion_cache", data);
        setMontoInicial("");
        setModoOffline(false);
        toast.success("Turno de caja abierto correctamente.");
      }
    } catch (err) {
      console.error(err);
      const sesionOffline: SesionCaja = {
        id: `offline-caja-${Date.now()}`,
        monto_inicial: monto,
        estado: "abierta",
        fecha_apertura: new Date().toISOString(),
        abierta_por: abiertaPorId,
      };

      await encolarOperacionOffline({
        tipo: "ABRIR_CAJA",
        payload: {
          monto_inicial: monto,
          fecha_apertura: sesionOffline.fecha_apertura,
          abierta_por: abiertaPorId,
        },
      });

      setCajaCache(sesionOffline);
      setSesion(sesionOffline);
      setResumen(RESUMEN_INICIAL);
      await guardarDatoLocal("pos_sesion_cache", sesionOffline);
      setMontoInicial("");
      setModoOffline(true);
      toast.warning("Sin conexión: apertura de caja guardada localmente.");
    } finally {
      setProcesando(false);
    }
  }

  async function cerrarCaja(e: React.FormEvent) {
    e.preventDefault();
    if (!sesion || procesando) return;

    const real = parseFloat(montoReal);
    if (isNaN(real) || real < 0) {
      toast.warning("Ingresa el conteo físico real de efectivo.");
      return;
    }

    const esperado =
      Number(sesion.monto_inicial) + resumen.ventasEfectivo - resumen.gastos;
    const diferencia = real - esperado;

    const ok = await Swal.fire({
      title: "¿Confirmas el cierre de caja?",
      html: `
        <div style="font-size:13px;color:#334155;line-height:1.6">
          <p>Esperado: <b>S/ ${esperado.toFixed(2)}</b></p>
          <p>Real: <b>S/ ${real.toFixed(2)}</b></p>
          <p>Diferencia: <b style="color:${diferencia < 0 ? "#dc2626" : "#059669"}">S/ ${diferencia.toFixed(2)}</b></p>
        </div>
      `,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Cerrar Caja",
      cancelButtonText: "Cancelar",
      confirmButtonColor: "#2f4364",
    });
    if (!ok.isConfirmed) return;

    setProcesando(true);
    try {
      if (!navigator.onLine) throw new Error("OFFLINE");

      const { error } = await supabase
        .from("sesiones_caja")
        .update({
          fecha_cierre: new Date().toISOString(),
          monto_final_esperado: esperado,
          monto_final_real: real,
          diferencia,
          estado: "cerrada",
        })
        .eq("id", sesion.id);

      if (error) throw error;

      setCajaCache(null);
      sessionStorage.removeItem(RESUMEN_CACHE_KEY);
      sessionStorage.removeItem(GASTOS_CACHE_KEY);
      await guardarDatoLocal("pos_sesion_cache", null);
      setSesion(null);
      setResumen(RESUMEN_INICIAL);
      setMontoReal("");
      setModoOffline(false);
      toast.success(`Caja cerrada. Diferencia: S/ ${diferencia.toFixed(2)}`);
    } catch (err) {
      console.error(err);
      await encolarOperacionOffline({
        tipo: "CERRAR_CAJA",
        payload: {
          sesion_id: sesion.id,
          fecha_cierre: new Date().toISOString(),
          monto_final_esperado: esperado,
          monto_final_real: real,
          diferencia,
        },
      });

      setCajaCache(null);
      sessionStorage.removeItem(RESUMEN_CACHE_KEY);
      sessionStorage.removeItem(GASTOS_CACHE_KEY);
      await guardarDatoLocal("pos_sesion_cache", null);
      setSesion(null);
      setResumen(RESUMEN_INICIAL);
      setMontoReal("");
      setModoOffline(true);
      toast.warning("Sin conexión: cierre de caja guardado para sincronizar.");
    } finally {
      setProcesando(false);
    }
  }

  if (cargandoCaja) {
    return (
      <p className="text-center text-slate-400 py-10">Verificando caja...</p>
    );
  }

  if (!sesion) {
    return (
      <form
        onSubmit={abrirCaja}
        className="max-w-md mx-auto payno-card rounded-[28px] p-6 space-y-4"
      >
        <h2 className="text-xl font-bold text-[#1c273a]">Apertura de Caja</h2>
        <input
          type="number"
          step="0.01"
          min="0"
          required
          placeholder="Monto inicial en efectivo (S/)"
          value={montoInicial}
          onChange={(e) => setMontoInicial(e.target.value)}
          className="w-full p-3.5 bg-white/85 border border-white rounded-2xl text-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
        />
        <button
          type="submit"
          disabled={procesando}
          className="payno-btn-primary w-full py-3.5 rounded-full font-semibold text-sm active:scale-[0.98] transition disabled:opacity-50"
        >
          {procesando ? "Abriendo..." : "Abrir Turno de Caja"}
        </button>
      </form>
    );
  }

  const totalNoEfectivo =
    resumen.ventasYape +
    resumen.ventasPlin +
    resumen.ventasTarjeta +
    resumen.ventasDale +
    resumen.ventasSip +
    resumen.ventasOtros;

  const esperadoEfectivo =
    Number(sesion.monto_inicial) + resumen.ventasEfectivo - resumen.gastos;
  const realNum = parseFloat(montoReal);
  const tieneConteo = !isNaN(realNum);
  const diffPrevia = tieneConteo ? realNum - esperadoEfectivo : 0;

  return (
    <div className="max-w-lg mx-auto space-y-6">
      {/* Header estilo Payno */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-full payno-btn-primary flex items-center justify-center font-bold text-sm">
            POS
          </div>
          <div>
            <p className="text-xs text-slate-500">Bienvenido</p>
            <h1 className="text-base font-bold text-[#1c273a]">
              Control de Caja
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {modoOffline && (
            <span className="payno-card px-3 py-1.5 rounded-full text-xs font-semibold text-amber-700 flex items-center gap-1.5">
              <WifiOff className="w-3.5 h-3.5" strokeWidth={1.5} />
              Offline
            </span>
          )}
          <span className="payno-card px-3 py-1.5 rounded-full text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            Abierta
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

      {/* Tarjeta Principal de Balance (Efectivo Esperado) */}
      <div className="payno-card rounded-[28px] p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-slate-500 text-xs font-medium">
            <span className="w-7 h-7 rounded-full bg-slate-100 text-[#2f4364] flex items-center justify-center">
              <CreditCard className="w-3.5 h-3.5" strokeWidth={1.5} />
            </span>
            <span>Efectivo Esperado en Caja</span>
          </div>
          <a
            href="/ventas"
            className="payno-btn-primary w-9 h-9 rounded-full flex items-center justify-center text-sm active:scale-95 transition"
            title="Ver ventas"
          >
            <ArrowUpRight className="w-4 h-4" strokeWidth={1.5} />
          </a>
        </div>

        <div>
          <p className="text-4xl font-light tracking-tight text-[#1c273a]">
            S/ {esperadoEfectivo.toFixed(2)}
          </p>
          <span className="inline-block mt-2.5 px-3 py-1 rounded-full bg-white/80 border border-slate-200/70 text-[11px] font-medium text-slate-500">
            Inicial: S/ {Number(sesion.monto_inicial).toFixed(2)} · Otros: S/{" "}
            {totalNoEfectivo.toFixed(2)}
          </span>
        </div>
      </div>

      {/* Acciones Rápidas (4 botones circulares) */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-[#1c273a] px-1">
          Acciones Rápidas
        </h2>
        <div className="grid grid-cols-5 gap-3 text-center">
          {[
            { label: "Vender", href: "/", icon: ShoppingCart },
            { label: "Stock", href: "/stock", icon: Boxes },
            { label: "Gasto", href: "/gastos", icon: Receipt },
            { label: "Almacén", href: "/almacen", icon: PlusCircle },
            { label: "Usuarios", href: "/usuarios", icon: Users },
          ].map((item) => {
            const Icono = item.icon;
            return (
              <a
                key={item.label}
                href={item.href}
                className="flex flex-col items-center gap-2 group"
              >
                <div className="payno-card w-14 h-14 rounded-full flex items-center justify-center text-[#2f4364] group-active:scale-95 transition">
                  <Icono className="w-5 h-5" strokeWidth={1.5} />
                </div>
                <span className="text-xs font-medium text-slate-600">
                  {item.label}
                </span>
              </a>
            );
          })}
        </div>
      </div>

      {/* Resumen del Turno */}
      <div className="space-y-2.5">
        <div className="flex justify-between items-center px-1">
          <h2 className="text-sm font-semibold text-[#1c273a]">
            Resumen del Turno
          </h2>
          <a href="/ventas" className="text-xs font-medium text-slate-500">
            Ver todo
          </a>
        </div>

        <div className="payno-card rounded-[24px] divide-y divide-slate-200/50 overflow-hidden">
          {[
            {
              label: "Ventas en Efectivo",
              sub: "Ingresos directos",
              monto: resumen.ventasEfectivo,
              signo: "+",
              color: "text-emerald-600",
              badgeBg: "bg-emerald-50 text-emerald-600",
            },
            {
              label: "Yape",
              sub: "Billetera digital",
              monto: resumen.ventasYape,
              signo: "+",
              color: "text-purple-600",
              badgeBg: "bg-purple-50 text-purple-600",
            },
            {
              label: "Plin",
              sub: "Billetera digital",
              monto: resumen.ventasPlin,
              signo: "+",
              color: "text-sky-600",
              badgeBg: "bg-sky-50 text-sky-600",
            },
            {
              label: "Tarjeta",
              sub: "POS / Débito o Crédito",
              monto: resumen.ventasTarjeta,
              signo: "+",
              color: "text-[#2f4364]",
              badgeBg: "bg-slate-100 text-[#2f4364]",
            },
            {
              label: "Dale",
              sub: "Pago digital",
              monto: resumen.ventasDale,
              signo: "+",
              color: "text-indigo-600",
              badgeBg: "bg-indigo-50 text-indigo-600",
            },
            {
              label: "SIP",
              sub: "Pago digital",
              monto: resumen.ventasSip,
              signo: "+",
              color: "text-teal-600",
              badgeBg: "bg-teal-50 text-teal-600",
            },
            {
              label: "Otros Pagos",
              sub: "Transferencias u otros",
              monto: resumen.ventasOtros,
              signo: "+",
              color: "text-slate-700",
              badgeBg: "bg-slate-100 text-slate-600",
            },
          ].map((item) => (
            <div
              key={item.label}
              className="p-4 flex items-center justify-between"
            >
              <div className="flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center font-bold ${item.badgeBg}`}
                >
                  {item.signo}
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#1c273a]">
                    {item.label}
                  </p>
                  <p className="text-xs text-slate-400">{item.sub}</p>
                </div>
              </div>
              <span className={`font-semibold ${item.color}`}>
                {item.signo}S/ {Number(item.monto || 0).toFixed(2)}
              </span>
            </div>
          ))}

          <div className="p-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-red-50 text-red-500 flex items-center justify-center font-bold">
                -
              </div>
              <div>
                <p className="text-sm font-semibold text-[#1c273a]">
                  Gastos Registrados
                </p>
                <p className="text-xs text-slate-400">Salidas de caja</p>
              </div>
            </div>
            <span className="font-semibold text-slate-700">
              -S/ {resumen.gastos.toFixed(2)}
            </span>
          </div>
        </div>
      </div>

      {/* Cierre de Caja */}
      <form
        onSubmit={cerrarCaja}
        className="payno-card rounded-[28px] p-5 space-y-3"
      >
        <label className="block text-xs font-semibold text-slate-600">
          Conteo físico real para cerrar turno (S/)
        </label>
        <input
          type="number"
          step="0.01"
          min="0"
          required
          placeholder="0.00"
          value={montoReal}
          onChange={(e) => setMontoReal(e.target.value)}
          className="w-full p-3.5 bg-white/90 border border-slate-200/80 rounded-2xl text-lg focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
        />

        {tieneConteo && (
          <div
            className={`p-3 rounded-2xl text-xs font-semibold flex justify-between ${
              Math.abs(diffPrevia) < 0.01
                ? "bg-emerald-50 text-emerald-700"
                : diffPrevia > 0
                  ? "bg-blue-50 text-blue-700"
                  : "bg-red-50 text-red-700"
            }`}
          >
            <span>
              {Math.abs(diffPrevia) < 0.01
                ? "Cuadre exacto"
                : diffPrevia > 0
                  ? "Sobrante"
                  : "Faltante"}
            </span>
            <span>
              {diffPrevia > 0 ? "+" : ""}S/ {diffPrevia.toFixed(2)}
            </span>
          </div>
        )}

        <button
          type="submit"
          disabled={procesando}
          className="payno-btn-primary w-full py-3.5 rounded-full font-semibold text-sm active:scale-[0.98] transition disabled:opacity-50"
        >
          {procesando ? "Cerrando..." : "Cerrar y Cuadrar Caja"}
        </button>
      </form>
    </div>
  );
}
