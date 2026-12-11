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

function normalizarMetodo(metodo?: string | null): string {
  return (metodo ?? "").trim().toLowerCase();
}

function sumarMetodoSimple(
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
  } else if (m) {
    acc.ventasOtros += monto;
  }
}

function acumularVentaPorMetodo(
  acc: ResumenCaja,
  metodo?: string | null,
  monto = 0,
) {
  const texto = normalizarMetodo(metodo);
  if (!texto) return;

  // Soporta dos métodos cualesquiera: "yape:15.00+plin:10.00" o "efectivo:15.00+yape:10.00"
  if (texto.includes("+")) {
    const partes = texto.split("+").filter(Boolean);
    for (const parte of partes) {
      const [subMetodo, subMontoStr] = parte.split(":");
      const subMonto = Number(subMontoStr);
      if (!Number.isNaN(subMonto) && subMonto >= 0) {
        sumarMetodoSimple(acc, subMetodo, subMonto);
      }
    }
    return;
  }

  sumarMetodoSimple(acc, texto, monto);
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
  const usuario = getUsuarioActual();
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
      if (error) throw error;

      const cajaActiva: SesionCaja | null = data?.caja ?? null;
      setSesion(cajaActiva);
      setCajaCache(cajaActiva);

      if (cajaActiva) {
        await guardarDatoLocal("pos_sesion_cache", cajaActiva);
        const resDirecto = await calcularResumenDirecto(cajaActiva.id);
        setResumen(resDirecto);
        guardarResumenCache(cajaActiva.id, resDirecto);
        await guardarDatoLocal(`caja_resumen_${cajaActiva.id}`, resDirecto);
      } else {
        setResumen(RESUMEN_INICIAL);
      }

      setModoOffline(false);
    } catch {
      setModoOffline(true);
      const localCaja = await leerDatoLocal<SesionCaja>("pos_sesion_cache");
      if (localCaja) {
        setSesion(localCaja);
        setCajaCache(localCaja);
        const localResumen = await leerDatoLocal<ResumenCaja>(
          `caja_resumen_${localCaja.id}`,
        );
        if (localResumen) {
          setResumen(normalizarResumen(localResumen));
        }
      }
    } finally {
      setCargandoCaja(false);
    }
  }

  useEffect(() => {
    sincronizarTodo();

    const onOnline = () => sincronizarTodo();
    const onOffline = () => setModoOffline(true);

    window.addEventListener("pos:sync-offline", onOnline);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    return () => {
      window.removeEventListener("pos:sync-offline", onOnline);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  async function abrirCaja(e: React.FormEvent) {
    e.preventDefault();
    if (procesando) return;
    const monto = parseFloat(montoInicial);
    if (Number.isNaN(monto) || monto < 0) return;

    setProcesando(true);
    try {
      if (!navigator.onLine) throw new Error("OFFLINE");

      const { data, error } = await supabase
        .from("sesiones_caja")
        .insert({
          monto_inicial: monto,
          estado: "abierta",
          abierta_por: usuario?.id ?? null,
        })
        .select("id, fecha_apertura, monto_inicial, estado")
        .single();

      if (error || !data) throw error || new Error("OPEN_ERR");

      setSesion(data);
      setCajaCache(data);
      setResumen(RESUMEN_INICIAL);
      guardarResumenCache(data.id, RESUMEN_INICIAL);
      await guardarDatoLocal("pos_sesion_cache", data);
      await guardarDatoLocal(`caja_resumen_${data.id}`, RESUMEN_INICIAL);
      sessionStorage.removeItem(GASTOS_CACHE_KEY);
      setMontoInicial("");
      setModoOffline(false);
      toast.success("Caja abierta correctamente.");
    } catch {
      const cajaOffline: SesionCaja = {
        id: `offline-caja-${Date.now()}`,
        fecha_apertura: new Date().toISOString(),
        monto_inicial: monto,
        estado: "abierta",
      };

      await encolarOperacionOffline({
        tipo: "AJUSTE_STOCK",
        payload: {
          p_producto_id: cajaOffline.id,
          p_nuevo_stock: monto,
          p_diferencia: monto,
          p_motivo: `Apertura de caja offline (${monto.toFixed(2)})`,
        },
      });

      setSesion(cajaOffline);
      setCajaCache(cajaOffline);
      setResumen(RESUMEN_INICIAL);
      await guardarDatoLocal("pos_sesion_cache", cajaOffline);
      setMontoInicial("");
      setModoOffline(true);
      toast.warning("Sin conexión: apertura registrada localmente.");
    } finally {
      setProcesando(false);
    }
  }

  async function cerrarCaja(e: React.FormEvent) {
    e.preventDefault();
    if (!sesion || procesando) return;
    const real = parseFloat(montoReal);
    if (Number.isNaN(real) || real < 0) return;

    const esperado =
      Number(sesion.monto_inicial) +
      Number(resumen.ventasEfectivo) -
      Number(resumen.gastos);
    const diferencia = real - esperado;

    const confirmacion = await Swal.fire({
      title: "¿Cerrar turno de caja?",
      html: `<p style="font-size:13px;color:#334155">Efectivo esperado: <b>S/ ${esperado.toFixed(2)}</b><br/>Efectivo contado: <b>S/ ${real.toFixed(2)}</b><br/>Diferencia: <b>S/ ${diferencia.toFixed(2)}</b></p>`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Sí, cerrar caja",
      cancelButtonText: "Cancelar",
      confirmButtonColor: "#2f4364",
    });

    if (!confirmacion.isConfirmed) return;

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

      setSesion(null);
      setCajaCache(null);
      setResumen(RESUMEN_INICIAL);
      setMontoReal("");
      sessionStorage.removeItem(RESUMEN_CACHE_KEY);
      sessionStorage.removeItem(GASTOS_CACHE_KEY);
      await guardarDatoLocal("pos_sesion_cache", null);
      setModoOffline(false);
      toast.success("Caja cerrada correctamente.");
    } catch {
      toast.error("No se pudo cerrar la caja sin conexión.");
    } finally {
      setProcesando(false);
    }
  }

  const montoInicialNum = Number(sesion?.monto_inicial || 0);
  const ventasEfectivoNum = Number(resumen.ventasEfectivo || 0);
  const ventasYapeNum = Number(resumen.ventasYape || 0);
  const ventasPlinNum = Number(resumen.ventasPlin || 0);
  const ventasTarjetaNum = Number(resumen.ventasTarjeta || 0);
  const ventasDaleNum = Number(resumen.ventasDale || 0);
  const ventasSipNum = Number(resumen.ventasSip || 0);
  const ventasOtrosNum = Number(resumen.ventasOtros || 0);
  const gastosNum = Number(resumen.gastos || 0);

  const totalDigital =
    ventasYapeNum +
    ventasPlinNum +
    ventasTarjetaNum +
    ventasDaleNum +
    ventasSipNum +
    ventasOtrosNum;

  const efectivoEsperado = montoInicialNum + ventasEfectivoNum - gastosNum;

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      {/* Header estilo Payno */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs text-slate-500">Control de Turno</p>
          <h1 className="text-xl font-bold text-[#1c273a]">Caja y Cuadre</h1>
        </div>

        <div className="flex items-center gap-2">
          {modoOffline && (
            <span className="payno-card px-3 py-1.5 rounded-full text-xs font-semibold text-amber-700 flex items-center gap-1.5">
              <WifiOff className="w-3.5 h-3.5" strokeWidth={1.5} />
              Offline
            </span>
          )}

          {!cargandoCaja && (
            <span
              className={`payno-card px-3.5 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 ${
                sesion ? "text-emerald-700" : "text-amber-700"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  sesion ? "bg-emerald-500" : "bg-amber-500 animate-pulse"
                }`}
              />
              {sesion ? "Abierta" : "Cerrada"}
            </span>
          )}

          <button
            type="button"
            onClick={cerrarSesion}
            className="payno-card w-9 h-9 rounded-full flex items-center justify-center text-slate-500 hover:text-red-600 active:scale-95 transition shrink-0"
            title="Bloquear POS"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {/* Accesos rápidos */}
      <div className="grid grid-cols-3 gap-2.5">
        <a
          href="/"
          className="payno-card rounded-2xl p-3 flex items-center justify-center gap-2 text-xs font-semibold text-[#1c273a] hover:bg-white/90 transition"
        >
          <ShoppingCart className="w-4 h-4 text-[#2f4364]" strokeWidth={1.5} />
          <span>POS</span>
        </a>
        <a
          href="/almacen"
          className="payno-card rounded-2xl p-3 flex items-center justify-center gap-2 text-xs font-semibold text-[#1c273a] hover:bg-white/90 transition"
        >
          <Boxes className="w-4 h-4 text-[#2f4364]" strokeWidth={1.5} />
          <span>Almacén</span>
        </a>
        <a
          href="/gastos"
          className="payno-card rounded-2xl p-3 flex items-center justify-center gap-2 text-xs font-semibold text-[#1c273a] hover:bg-white/90 transition"
        >
          <Receipt className="w-4 h-4 text-[#2f4364]" strokeWidth={1.5} />
          <span>Gastos</span>
        </a>
      </div>

      {cargandoCaja ? (
        <div className="payno-card rounded-[28px] p-8 text-center text-slate-400 text-sm">
          Cargando estado de caja...
        </div>
      ) : !sesion ? (
        <form
          onSubmit={abrirCaja}
          className="payno-card rounded-[28px] p-6 space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-[#2f4364]/10 text-[#2f4364] flex items-center justify-center">
              <PlusCircle className="w-4 h-4" strokeWidth={1.6} />
            </div>
            <div>
              <h2 className="font-bold text-sm text-[#1c273a]">
                Aperturar Caja
              </h2>
              <p className="text-xs text-slate-500">
                Ingresa el efectivo inicial para comenzar el turno
              </p>
            </div>
          </div>

          <input
            type="number"
            step="0.01"
            min="0"
            required
            placeholder="Monto inicial en efectivo (S/)"
            value={montoInicial}
            onChange={(e) => setMontoInicial(e.target.value)}
            className="w-full p-3.5 bg-white/90 border border-white rounded-2xl text-sm font-semibold text-[#1c273a] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
          />

          <button
            type="submit"
            disabled={procesando}
            className="payno-btn-primary w-full py-3.5 rounded-full font-semibold text-sm active:scale-[0.98] transition disabled:opacity-40"
          >
            {procesando ? "Abriendo caja..." : "Abrir Caja"}
          </button>
        </form>
      ) : (
        <div className="space-y-4">
          {/* Resumen de Efectivo Esperado */}
          <div className="payno-card rounded-[28px] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">
                Efectivo esperado en caja
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full">
                <ArrowUpRight className="w-3.5 h-3.5" />
                Turno activo
              </span>
            </div>

            <p className="text-3xl font-bold tracking-tight text-[#1c273a]">
              S/ {efectivoEsperado.toFixed(2)}
            </p>

            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/60 text-xs">
              <div>
                <span className="block text-[11px] text-slate-400">
                  Inicial
                </span>
                <strong className="text-[#1c273a]">
                  S/ {montoInicialNum.toFixed(2)}
                </strong>
              </div>
              <div>
                <span className="block text-[11px] text-slate-400">
                  + Ventas Efectivo
                </span>
                <strong className="text-emerald-700">
                  S/ {ventasEfectivoNum.toFixed(2)}
                </strong>
              </div>
              <div>
                <span className="block text-[11px] text-slate-400">
                  - Gastos
                </span>
                <strong className="text-red-600">
                  S/ {gastosNum.toFixed(2)}
                </strong>
              </div>
            </div>
          </div>

          {/* Desglose por método de pago */}
          <div className="payno-card rounded-[28px] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-sm text-[#1c273a] flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-[#2f4364]" />
                Ventas por método de pago
              </h2>
              <span className="text-xs font-semibold text-[#2f4364]">
                Digital: S/ {totalDigital.toFixed(2)}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-2xl bg-white/80 p-3 border border-white">
                <span className="block text-[11px] text-slate-500">
                  Efectivo
                </span>
                <strong className="text-sm text-[#1c273a]">
                  S/ {ventasEfectivoNum.toFixed(2)}
                </strong>
              </div>
              <div className="rounded-2xl bg-white/80 p-3 border border-white">
                <span className="block text-[11px] text-slate-500">Yape</span>
                <strong className="text-sm text-[#1c273a]">
                  S/ {ventasYapeNum.toFixed(2)}
                </strong>
              </div>
              <div className="rounded-2xl bg-white/80 p-3 border border-white">
                <span className="block text-[11px] text-slate-500">Plin</span>
                <strong className="text-sm text-[#1c273a]">
                  S/ {ventasPlinNum.toFixed(2)}
                </strong>
              </div>
              <div className="rounded-2xl bg-white/80 p-3 border border-white">
                <span className="block text-[11px] text-slate-500">
                  Tarjeta
                </span>
                <strong className="text-sm text-[#1c273a]">
                  S/ {ventasTarjetaNum.toFixed(2)}
                </strong>
              </div>
              <div className="rounded-2xl bg-white/80 p-3 border border-white">
                <span className="block text-[11px] text-slate-500">Dale</span>
                <strong className="text-sm text-[#1c273a]">
                  S/ {ventasDaleNum.toFixed(2)}
                </strong>
              </div>
              <div className="rounded-2xl bg-white/80 p-3 border border-white">
                <span className="block text-[11px] text-slate-500">SIP</span>
                <strong className="text-sm text-[#1c273a]">
                  S/ {ventasSipNum.toFixed(2)}
                </strong>
              </div>
            </div>
          </div>

          {/* Cerrar / Cuadrar Caja */}
          <form
            onSubmit={cerrarCaja}
            className="payno-card rounded-[28px] p-5 space-y-3"
          >
            <h3 className="font-bold text-sm text-[#1c273a]">
              Cuadre y Cierre de Caja
            </h3>
            <input
              type="number"
              step="0.01"
              min="0"
              required
              placeholder="Efectivo real contado en caja (S/)"
              value={montoReal}
              onChange={(e) => setMontoReal(e.target.value)}
              className="w-full p-3.5 bg-white/90 border border-white rounded-2xl text-sm font-semibold text-[#1c273a] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
            <button
              type="submit"
              disabled={procesando}
              className="payno-btn-primary w-full py-3.5 rounded-full font-semibold text-sm active:scale-[0.98] transition disabled:opacity-40"
            >
              {procesando ? "Cerrando caja..." : "Cerrar Caja"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
