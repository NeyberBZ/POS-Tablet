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
import {
  obtenerEstadoEditarTotal,
  actualizarEstadoEditarTotal,
} from "../lib/configPos";
import { toast } from "sonner";
import Swal from "sweetalert2";
import "sweetalert2/dist/sweetalert2.min.css";
import {
  LogOut,
  WifiOff,
  CreditCard,
  ArrowUpRight,
  ShoppingCart,
  Boxes,
  Receipt,
  PlusCircle,
  Warehouse,
  Users,
  Wallet,
} from "lucide-react";

interface SesionCajaExtendida extends SesionCaja {
  abierta_por?: string | null;
}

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

const SWAL_CAJA_CUSTOM_CLASS = {
  container: "z-[9999]",
  popup:
    "rounded-[28px] bg-white/95 backdrop-blur-md border border-white shadow-xl p-6 max-w-sm w-full text-[#1c273a]",
  title: "text-base font-bold text-[#1c273a] p-0",
  htmlContainer: "m-0 mt-2 p-0 text-xs text-slate-600",
  actions: "flex items-center justify-end gap-2 mt-5 w-full",
  confirmButton:
    "px-4 py-2.5 rounded-full bg-[#1c273a] hover:bg-[#2f4364] text-white text-xs font-semibold transition active:scale-95 cursor-pointer",
  cancelButton:
    "px-4 py-2.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition active:scale-95 cursor-pointer",
};

function obtenerClaveFechaLocal(isoOrDate?: string | Date | null): string {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  const anio = d.getFullYear();
  const mes = String(d.getMonth() + 1).padStart(2, "0");
  const dia = String(d.getDate()).padStart(2, "0");
  return `${anio}-${mes}-${dia}`;
}

function esSesionDelMismoDia(fechaApertura?: string | Date | null): boolean {
  if (!fechaApertura) return false;
  return (
    obtenerClaveFechaLocal(fechaApertura) === obtenerClaveFechaLocal(new Date())
  );
}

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
  const esAdmin = usuario?.rol === "admin";

  const [sesion, setSesion] = useState<SesionCajaExtendida | null>(() =>
    getCajaCache(),
  );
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

  const [permitirEditarTotal, setPermitirEditarTotal] = useState(false);
  const [guardandoConfigTotal, setGuardandoConfigTotal] = useState(false);

  async function cargarConfiguracionAdmin() {
    if (!esAdmin) return;
    const activo = await obtenerEstadoEditarTotal();
    setPermitirEditarTotal(activo);
  }

  async function toggleEditarTotalGlobal() {
    if (!esAdmin || guardandoConfigTotal) return;
    const nuevoValor = !permitirEditarTotal;
    setGuardandoConfigTotal(true);
    try {
      const guardado = await actualizarEstadoEditarTotal(nuevoValor);
      setPermitirEditarTotal(guardado);
      toast.success(
        guardado
          ? "Edición de monto total activada para todos los usuarios."
          : "Edición de monto total desactivada para todos los usuarios.",
      );
    } catch (err) {
      console.error(err);
      toast.error("No se pudo actualizar la configuración global.");
    } finally {
      setGuardandoConfigTotal(false);
    }
  }

  async function limpiarSesionVencida(
    cajaVencida: SesionCajaExtendida,
    resumenVencido: ResumenCaja,
    online: boolean,
  ) {
    const esperadoAnterior =
      Number(cajaVencida.monto_inicial) +
      Number(resumenVencido.ventasEfectivo) -
      Number(resumenVencido.gastos);

    if (online && !String(cajaVencida.id).startsWith("offline-")) {
      await supabase
        .from("sesiones_caja")
        .update({
          fecha_cierre: new Date().toISOString(),
          monto_final_esperado: esperadoAnterior,
          monto_final_real: esperadoAnterior,
          diferencia: 0,
          estado: "cerrada",
        })
        .eq("id", cajaVencida.id)
        .eq("estado", "abierta");
    }

    setCajaCache(null);
    setSesion(null);
    setResumen(RESUMEN_INICIAL);
    sessionStorage.removeItem(RESUMEN_CACHE_KEY);
    sessionStorage.removeItem(GASTOS_CACHE_KEY);
    await guardarDatoLocal("pos_sesion_cache", null);
    toast.info(
      "La apertura de caja era de otro día y se cerró automáticamente. Abre una nueva caja para hoy.",
    );
  }

  async function sincronizarTodo() {
    const online = typeof navigator === "undefined" ? true : navigator.onLine;
    setModoOffline(!online);

    try {
      if (!online) throw new Error("OFFLINE");
      await sincronizarColaOffline();

      const [{ data, error }] = await Promise.all([
        supabase.rpc("obtener_resumen_caja"),
        cargarConfiguracionAdmin(),
      ]);

      let cajaActiva: SesionCajaExtendida | null = null;
      let nuevoResumen: ResumenCaja = RESUMEN_INICIAL;

      if (!error && data) {
        cajaActiva = (data.caja ?? null) as SesionCajaExtendida | null;
        if (cajaActiva) {
          nuevoResumen = await calcularResumenDirecto(cajaActiva.id);
        }
      } else {
        const { data: abierta } = await supabase
          .from("sesiones_caja")
          .select("id, fecha_apertura, monto_inicial, estado, abierta_por")
          .eq("estado", "abierta")
          .order("fecha_apertura", { ascending: false })
          .limit(1)
          .maybeSingle();

        cajaActiva = (abierta ?? null) as SesionCajaExtendida | null;
        if (cajaActiva) {
          nuevoResumen = await calcularResumenDirecto(cajaActiva.id);
        }
      }

      if (cajaActiva && !esSesionDelMismoDia(cajaActiva.fecha_apertura)) {
        await limpiarSesionVencida(cajaActiva, nuevoResumen, true);
        setModoOffline(false);
        return;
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

      const localCaja =
        await leerDatoLocal<SesionCajaExtendida>("pos_sesion_cache");
      const localResumen = await leerDatoLocal<{
        cajaId: string;
        resumen: ResumenCaja;
      }>(RESUMEN_CACHE_KEY);

      const resumenBase = localResumen?.resumen
        ? normalizarResumen(localResumen.resumen)
        : RESUMEN_INICIAL;

      if (localCaja && !esSesionDelMismoDia(localCaja.fecha_apertura)) {
        await limpiarSesionVencida(localCaja, resumenBase, false);
        return;
      }

      if (localCaja) {
        setSesion(localCaja);
        setCajaCache(localCaja);
      }
      if (localResumen?.resumen) {
        setResumen(resumenBase);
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
      html: `<p>Monto inicial en efectivo: <strong class="text-[#1c273a]">S/ ${monto.toFixed(2)}</strong></p>`,
      icon: "question",
      showCancelButton: true,
      confirmButtonText: "Abrir Caja",
      cancelButtonText: "Cancelar",
      reverseButtons: true,
      buttonsStyling: false,
      customClass: SWAL_CAJA_CUSTOM_CLASS,
    });
    if (!ok.isConfirmed) return;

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
        .select("id, fecha_apertura, monto_inicial, estado, abierta_por")
        .single();

      if (error) throw error;

      if (data) {
        setCajaCache(data);
        setSesion(data);
        setResumen(RESUMEN_INICIAL);
        guardarResumenCache(data.id, RESUMEN_INICIAL);
        await guardarDatoLocal("pos_sesion_cache", data);
        sessionStorage.removeItem(GASTOS_CACHE_KEY);
        setMontoInicial("");
        setModoOffline(false);
        toast.success("Turno de caja abierto correctamente.");
      }
    } catch (err) {
      console.error(err);
      const sesionOffline: SesionCajaExtendida = {
        id: `offline-caja-${Date.now()}`,
        monto_inicial: monto,
        estado: "abierta",
        fecha_apertura: new Date().toISOString(),
        abierta_por: usuario?.id ?? null,
      };

      await encolarOperacionOffline({
        tipo: "ABRIR_CAJA",
        payload: {
          monto_inicial: monto,
          abierta_por: usuario?.id ?? null,
          fecha_apertura: sesionOffline.fecha_apertura,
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

    if (!esSesionDelMismoDia(sesion.fecha_apertura)) {
      toast.warning(
        "Esta apertura corresponde a otro día y se cerrará automáticamente.",
      );
      await sincronizarTodo();
      return;
    }

    if (
      sesion.abierta_por &&
      usuario?.id &&
      sesion.abierta_por !== usuario.id
    ) {
      toast.warning("Solo el usuario que abrió esta caja puede cerrarla.");
      return;
    }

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
        <div class="space-y-1 leading-relaxed">
          <p>Esperado: <strong class="text-[#1c273a]">S/ ${esperado.toFixed(2)}</strong></p>
          <p>Real: <strong class="text-[#1c273a]">S/ ${real.toFixed(2)}</strong></p>
          <p>Diferencia: <strong class="${diferencia < 0 ? "text-red-600" : "text-emerald-600"}">S/ ${diferencia.toFixed(2)}</strong></p>
        </div>
      `,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Cerrar Caja",
      cancelButtonText: "Cancelar",
      reverseButtons: true,
      buttonsStyling: false,
      customClass: SWAL_CAJA_CUSTOM_CLASS,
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
      <div className="max-w-md mx-auto rounded-[30px] bg-white/80 backdrop-blur-xl border border-white p-8 text-center text-slate-400 text-sm shadow-xs">
        Verificando caja...
      </div>
    );
  }

  if (!sesion) {
    return (
      <div className="max-w-md mx-auto space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Turno diario</p>
            <h1 className="text-xl font-bold tracking-tight text-[#1c273a]">
              Apertura de Caja
            </h1>
          </div>
          <button
            type="button"
            onClick={cerrarSesion}
            className="w-9 h-9 rounded-full bg-white/80 hover:bg-white border border-white flex items-center justify-center text-slate-500 hover:text-red-600 transition shadow-2xs"
            title="Bloquear POS"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.6} />
          </button>
        </div>

        <form
          onSubmit={abrirCaja}
          className="rounded-4xl bg-white/82 backdrop-blur-xl border border-white/95 shadow-sm p-6 space-y-4"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-white border border-slate-200/70 text-[#2f4364] flex items-center justify-center shadow-2xs">
              <Wallet className="w-4 h-4" strokeWidth={1.6} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#1c273a]">
                Iniciar turno de hoy
              </h2>
              <p className="text-[11px] text-slate-400">
                La caja se cierra automáticamente al cambiar de día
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
            className="w-full px-4 py-3.5 bg-white border border-slate-200/80 rounded-2xl text-lg font-semibold text-[#1c273a] shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
          />
          <button
            type="submit"
            disabled={procesando}
            className="payno-btn-primary w-full py-3.5 rounded-full font-semibold text-sm active:scale-[0.98] transition disabled:opacity-50"
          >
            {procesando ? "Abriendo..." : "Abrir Turno de Caja"}
          </button>
        </form>

        {esAdmin && (
          <div className="rounded-[28px] bg-white/80 backdrop-blur-xl border border-white/95 shadow-xs p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#1c273a]">
                Editar monto total en cobro
              </p>
              <p className="text-xs text-slate-400">
                {permitirEditarTotal
                  ? "Activo para todos · No altera precios unitarios"
                  : "Desactivado para todos los usuarios"}
              </p>
            </div>

            <button
              type="button"
              disabled={guardandoConfigTotal}
              onClick={toggleEditarTotalGlobal}
              className={`px-4 py-2 rounded-full text-xs font-semibold shrink-0 active:scale-95 transition disabled:opacity-40 ${
                permitirEditarTotal
                  ? "bg-[#1c273a] text-white shadow-2xs"
                  : "bg-white border border-slate-200/80 text-slate-600 hover:text-[#1c273a]"
              }`}
            >
              {guardandoConfigTotal
                ? "Guardando..."
                : permitirEditarTotal
                  ? "Activado"
                  : "Desactivado"}
            </button>
          </div>
        )}
      </div>
    );
  }

  const totalNoEfectivo =
    resumen.ventasYape +
    resumen.ventasPlin +
    resumen.ventasTarjeta +
    resumen.ventasDale +
    resumen.ventasSip +
    resumen.ventasOtros;

  const totalVentasTurno = resumen.ventasEfectivo + totalNoEfectivo;
  const esperadoEfectivo =
    Number(sesion.monto_inicial) + resumen.ventasEfectivo - resumen.gastos;

  const baseBarra = Math.max(
    1,
    Number(sesion.monto_inicial) + resumen.ventasEfectivo,
  );
  const porcentajeGasto = Math.min(
    100,
    Math.round((resumen.gastos / baseBarra) * 100),
  );
  const porcentajeNeto = Math.max(0, 100 - porcentajeGasto);

  const realNum = parseFloat(montoReal);
  const tieneConteo = !isNaN(realNum);
  const diffPrevia = tieneConteo ? realNum - esperadoEfectivo : 0;

  return (
    <div className="max-w-lg mx-auto space-y-5">
      {/* Header limpio */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-full bg-[#1c273a] text-white flex items-center justify-center font-bold text-xs shadow-xs">
            POS
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">
              {usuario?.nombre ? `Hola, ${usuario.nombre}` : "Control diario"}
            </p>
            <h1 className="text-lg font-bold tracking-tight text-[#1c273a]">
              Caja del Día
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {modoOffline && (
            <span className="px-3 py-1.5 rounded-full bg-amber-50/90 border border-amber-200/80 text-xs font-semibold text-amber-700 flex items-center gap-1.5 shadow-2xs">
              <WifiOff className="w-3.5 h-3.5" strokeWidth={1.6} />
              Offline
            </span>
          )}
          <span className="px-3 py-1.5 rounded-full bg-white/85 border border-white text-xs font-semibold text-emerald-700 flex items-center gap-1.5 shadow-2xs">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            Abierta
          </span>
          <button
            type="button"
            onClick={cerrarSesion}
            className="w-9 h-9 rounded-full bg-white/80 hover:bg-white border border-white flex items-center justify-center text-slate-500 hover:text-red-600 active:scale-95 transition shadow-2xs"
            title="Bloquear POS"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.6} />
          </button>
        </div>
      </div>

      {/* Tarjeta Principal de Balance + Barra Comparativa */}
      <div className="rounded-4xl bg-white/82 backdrop-blur-xl border border-white/95 shadow-sm p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 text-slate-500 text-xs font-medium">
            <span className="w-8 h-8 rounded-full bg-white border border-slate-200/70 text-[#2f4364] flex items-center justify-center shadow-2xs">
              <CreditCard className="w-4 h-4" strokeWidth={1.6} />
            </span>
            <div>
              <span className="block font-semibold text-[#1c273a]">
                Efectivo Esperado
              </span>
              <span className="text-[11px] text-slate-400">
                Apertura {obtenerClaveFechaLocal(sesion.fecha_apertura)}
              </span>
            </div>
          </div>

          <a
            href="/ventas"
            className="w-9 h-9 rounded-full bg-white hover:bg-slate-50 border border-slate-200/80 text-[#1c273a] flex items-center justify-center active:scale-95 transition shadow-2xs"
            title="Ver ventas"
          >
            <ArrowUpRight className="w-4 h-4" strokeWidth={1.6} />
          </a>
        </div>

        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-4xl font-semibold tracking-tight text-[#1c273a]">
            S/ {esperadoEfectivo.toFixed(2)}
          </p>
          <span className="px-3 py-1 rounded-full bg-blue-200/90 text-blue-900 text-sm font-semibold">
            Total ventas: S/ {totalVentasTurno.toFixed(2)}
          </span>
        </div>

        {/* Mini tarjetas métricas estilo dashboard */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-2xl bg-white/90 border border-white p-3.5">
            <span className="block text-xs text-slate-400 font-medium">
              Base inicial
            </span>
            <span className="block text-xl font-bold text-green-900 mt-0.5">
              S/ {Number(sesion.monto_inicial).toFixed(2)}
            </span>
          </div>
          <div className="rounded-2xl bg-white/90 border border-white p-3.5">
            <span className="block text-xs text-slate-400 font-medium">
              Pagos digitales
            </span>
            <span className="block text-xl font-bold text-indigo-700 mt-0.5">
              S/ {totalNoEfectivo.toFixed(2)}
            </span>
          </div>
        </div>

        {/* Barra comparativa Efectivo disponible vs Gastos */}
        <div className="space-y-1.5 pt-1">
          <div className="flex justify-between text-[11px] font-medium text-slate-500">
            <span>Efectivo neto ({porcentajeNeto}%)</span>
            <span>Gastos ({porcentajeGasto}%)</span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
            <div
              style={{ width: `${porcentajeNeto}%` }}
              className="h-full bg-linear-to-r from-[#4f6d9a] to-[#2f4364] rounded-full transition-all"
            />
          </div>
        </div>
      </div>

      {/* Acciones Rápidas */}
      <div className="space-y-3">
        <h2 className="text-sm font-bold text-[#1c273a] px-1">
          Acciones Rápidas
        </h2>
        <div className="grid grid-cols-6 sm:grid-cols-5 gap-2.5 text-center">
          {[
            { label: "Vender", href: "/", icon: ShoppingCart },
            { label: "Stock", href: "/stock", icon: Boxes },
            { label: "Gasto", href: "/gastos", icon: Receipt },
            { label: "Almacén", href: "/almacen", icon: Warehouse },
            { label: "Usuarios", href: "/usuarios", icon: Users },
          ].map((item) => {
            const Icono = item.icon;
            return (
              <a
                key={item.label}
                href={item.href}
                data-admin-only={item.label === "Usuarios" ? "true" : undefined}
                className="flex flex-col items-center gap-2 group"
              >
                <div className="w-12 h-12 sm:w-13 sm:h-13 rounded-full bg-white/85 hover:bg-white border border-white shadow-xs flex items-center justify-center text-[#1c273a] group-active:scale-95 transition">
                  <Icono className="w-5 h-5" strokeWidth={1.6} />
                </div>
                <span className="text-xs font-medium text-slate-600 truncate w-full">
                  {item.label}
                </span>
              </a>
            );
          })}
        </div>
      </div>

      {/* Permiso global para administrador */}
      {esAdmin && (
        <div className="rounded-[28px] bg-white/80 backdrop-blur-xl border border-white/95 shadow-xs p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#1c273a]">
              Editar monto total en cobro
            </p>
            <p className="text-xs text-slate-400">
              {permitirEditarTotal
                ? "Activo para todos · No altera precios unitarios"
                : "Desactivado para todos los usuarios"}
            </p>
          </div>

          <button
            type="button"
            disabled={guardandoConfigTotal}
            onClick={toggleEditarTotalGlobal}
            className={`px-4 py-2 rounded-full text-xs font-semibold shrink-0 active:scale-95 transition disabled:opacity-40 ${
              permitirEditarTotal
                ? "bg-[#1c273a] text-white shadow-2xs"
                : "bg-white border border-slate-200/80 text-slate-600 hover:text-[#1c273a]"
            }`}
          >
            {guardandoConfigTotal
              ? "Guardando..."
              : permitirEditarTotal
                ? "Activado"
                : "Desactivado"}
          </button>
        </div>
      )}

      {/* Resumen del Turno */}
      <div className="space-y-2.5">
        <div className="flex justify-between items-center px-1">
          <h2 className="text-sm font-bold text-[#1c273a]">
            Resumen del Turno
          </h2>
          <a
            href="/ventas"
            className="text-xs font-semibold text-[#2f4364] hover:underline"
          >
            Ver todo
          </a>
        </div>

        <div className="rounded-[28px] bg-white/80 backdrop-blur-xl border border-white/95 shadow-xs divide-y divide-slate-200/50 overflow-hidden">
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
              <span className={`font-semibold text-sm ${item.color}`}>
                {item.signo}S/ {Number(item.monto || 0).toFixed(2)}
              </span>
            </div>
          ))}

          <div className="p-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center font-bold">
                -
              </div>
              <div>
                <p className="text-sm font-semibold text-[#1c273a]">
                  Gastos Registrados
                </p>
                <p className="text-xs text-slate-400">Salidas de caja</p>
              </div>
            </div>
            <span className="font-semibold text-sm text-rose-600">
              -S/ {resumen.gastos.toFixed(2)}
            </span>
          </div>
        </div>
      </div>

      {/* Cierre de Caja */}
      <form
        onSubmit={cerrarCaja}
        className="rounded-[30px] bg-white/82 backdrop-blur-xl border border-white/95 shadow-sm p-5 space-y-3"
      >
        <label className="block text-xs font-semibold text-[#1c273a]">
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
          className="w-full px-4 py-3.5 bg-white border border-slate-200/80 rounded-2xl text-lg font-semibold text-[#1c273a] focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
        />

        {tieneConteo && (
          <div
            className={`px-3.5 py-2.5 rounded-2xl text-xs font-semibold flex justify-between ${
              Math.abs(diffPrevia) < 0.01
                ? "bg-emerald-50 text-emerald-700"
                : diffPrevia > 0
                  ? "bg-blue-50 text-blue-700"
                  : "bg-rose-50 text-rose-700"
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
