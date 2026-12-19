import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { getCajaCache, setCajaCache, type SesionCaja } from "../lib/caja";
import { cerrarSesion, getUsuarioActual } from "../lib/auth";
import ColaOfflineBanner from "./ColaOfflineBanner";
import {
  guardarDatoLocal,
  leerDatoLocal,
  encolarOperacionOffline,
} from "../lib/offlineDb";
import { sincronizarColaOffline } from "../lib/syncOffline";
import {
  obtenerEstadoEditarTotal,
  actualizarEstadoEditarTotal,
  obtenerEstadoMostrarPrecio,
  actualizarEstadoMostrarPrecio,
} from "../lib/configPos";
import {
  compartirODescargarReporteTurno,
  type FormatoReporteImagen,
} from "../lib/reporteTurno";
import { IconoMetodoPago, type MetodoPago } from "../lib/metodosPago";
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
  Warehouse,
  Users,
  Wallet,
  History,
  X,
  Share2,
  AlertCircle,
} from "lucide-react";

interface SesionCajaExtendida extends SesionCaja {
  abierta_por?: string | null;
  fecha_cierre?: string | null;
  monto_final_esperado?: number | null;
  monto_final_real?: number | null;
  diferencia?: number | null;
}

interface ResumenCaja {
  ventasEfectivo: number;
  ventasYape: number;
  ventasPlin: number;
  ventasTarjeta: number;
  ventasDale: number;
  ventasSip: number;
  ventasOtros: number;
  gastosEfectivo: number;
  gastosDigitales: number;
  gastos: number;
  gastosPorMetodo: Record<string, number>;
}

interface ResumenMetodosSesion {
  ventas: Record<string, number>;
  gastos: Record<string, number>;
  totalVentasDigitales: number;
  totalGastos: number;
}

const RESUMEN_CACHE_KEY = "caja_resumen_cache";
const GASTOS_CACHE_KEY = "gastos_turno_cache";
const HISTORIAL_CACHE_KEY = "caja_historial_sesiones_cache";
const HISTORIAL_DETALLE_CACHE_KEY = "caja_historial_detalle_cache";

const RESUMEN_INICIAL: ResumenCaja = {
  ventasEfectivo: 0,
  ventasYape: 0,
  ventasPlin: 0,
  ventasTarjeta: 0,
  ventasDale: 0,
  ventasSip: 0,
  ventasOtros: 0,
  gastosEfectivo: 0,
  gastosDigitales: 0,
  gastos: 0,
  gastosPorMetodo: {},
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

function obtenerClaveAlcanceResumen(
  esAdmin: boolean,
  usuarioId?: string | null,
): string {
  return esAdmin ? "admin" : `user_${usuarioId || "anon"}`;
}

function obtenerClaveFechaLocal(isoOrDate?: string | Date | null): string {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  const anio = d.getFullYear();
  const mes = String(d.getMonth() + 1).padStart(2, "0");
  const dia = String(d.getDate()).padStart(2, "0");
  return `${anio}-${mes}-${dia}`;
}

function formatearFechaHora(isoOrDate?: string | Date | null): string {
  if (!isoOrDate) return "—";
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("es-PE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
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

function sumarMetodoEnMapa(
  mapa: Record<string, number>,
  metodoRaw: string | null | undefined,
  monto: number,
) {
  const m = normalizarMetodo(metodoRaw);
  if (!m) {
    mapa.efectivo = (mapa.efectivo || 0) + monto;
    return;
  }

  if (m.includes("+")) {
    const partes = m.split("+").filter(Boolean);
    for (const parte of partes) {
      const [subMetodo, subMontoStr] = parte.split(":");
      const subMonto = Number(subMontoStr);
      if (!Number.isNaN(subMonto) && subMonto >= 0) {
        const key = normalizarMetodo(subMetodo) || "otros";
        mapa[key] = (mapa[key] || 0) + subMonto;
      }
    }
    return;
  }

  const key = m === "yape_plin" || m === "yape/plin" ? "yape" : m;
  mapa[key] = (mapa[key] || 0) + monto;
}

function etiquetaMetodoLegible(clave: string): string {
  const k = normalizarMetodo(clave);
  if (k === "efectivo") return "Efectivo";
  if (k === "yape") return "Yape";
  if (k === "plin") return "Plin";
  if (k === "tarjeta") return "Tarjeta";
  if (k === "dale") return "Dale";
  if (k === "sip") return "SIP";
  return k.charAt(0).toUpperCase() + k.slice(1);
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
  const gastosEfectivo = Number(rawResumen?.gastosEfectivo) || 0;
  const gastosDigitales = Number(rawResumen?.gastosDigitales) || 0;
  const gastosTotal =
    rawResumen?.gastos !== undefined
      ? Number(rawResumen.gastos) || 0
      : gastosEfectivo + gastosDigitales;

  const efectivoFinal =
    rawResumen?.gastosEfectivo !== undefined ? gastosEfectivo : gastosTotal;

  const mapaGastos: Record<string, number> = {};
  if (
    rawResumen?.gastosPorMetodo &&
    typeof rawResumen.gastosPorMetodo === "object"
  ) {
    for (const [k, v] of Object.entries(rawResumen.gastosPorMetodo)) {
      const clave = normalizarMetodo(k) || "efectivo";
      const val = Number(v) || 0;
      if (val > 0) mapaGastos[clave] = (mapaGastos[clave] || 0) + val;
    }
  }

  return {
    ventasEfectivo: Number(rawResumen?.ventasEfectivo) || 0,
    ventasYape: Number(rawResumen?.ventasYape) || 0,
    ventasPlin: Number(rawResumen?.ventasPlin) || 0,
    ventasTarjeta: Number(rawResumen?.ventasTarjeta) || 0,
    ventasDale: Number(rawResumen?.ventasDale) || 0,
    ventasSip: Number(rawResumen?.ventasSip) || 0,
    ventasOtros: Number(rawResumen?.ventasOtros) || 0,
    gastosEfectivo: efectivoFinal,
    gastosDigitales,
    gastos: gastosTotal,
    gastosPorMetodo: mapaGastos,
  };
}

function leerResumenCache(
  cajaId?: string,
  alcanceKey?: string,
): ResumenCaja {
  if (!cajaId) return RESUMEN_INICIAL;
  try {
    const raw = sessionStorage.getItem(RESUMEN_CACHE_KEY);
    if (!raw) return RESUMEN_INICIAL;
    const parsed = JSON.parse(raw);
    if (
      parsed.cajaId === cajaId &&
      (!alcanceKey || parsed.alcance === alcanceKey) &&
      parsed.resumen
    ) {
      return normalizarResumen(parsed.resumen);
    }
    return RESUMEN_INICIAL;
  } catch {
    return RESUMEN_INICIAL;
  }
}

function guardarResumenCache(
  cajaId: string,
  alcanceKey: string,
  resumen: ResumenCaja,
) {
  try {
    sessionStorage.setItem(
      RESUMEN_CACHE_KEY,
      JSON.stringify({ cajaId, alcance: alcanceKey, resumen }),
    );
  } catch {}
}

async function calcularResumenDirecto(
  cajaId: string,
  esAdmin: boolean,
  usuarioId?: string | null,
): Promise<ResumenCaja> {
  const filtrarPorUsuario = !esAdmin && Boolean(usuarioId);

  let ventasQuery = supabase
    .from("ventas")
    .select("total, metodo_pago, usuario_id")
    .eq("sesion_caja_id", cajaId);

  let gastosQuery = supabase
    .from("gastos")
    .select("monto, metodo_pago, usuario_id")
    .eq("sesion_caja_id", cajaId);

  if (filtrarPorUsuario && usuarioId) {
    ventasQuery = ventasQuery.eq("usuario_id", usuarioId);
    gastosQuery = gastosQuery.eq("usuario_id", usuarioId);
  }

  const [
    { data: ventasData, error: errVentas },
    { data: gastosData, error: errGastos },
  ] = await Promise.all([ventasQuery, gastosQuery]);

  if (errVentas && filtrarPorUsuario && usuarioId) {
    const { data: todasVentas } = await supabase
      .from("ventas")
      .select("total, metodo_pago, usuario_id")
      .eq("sesion_caja_id", cajaId);

    const propias = (todasVentas ?? []).filter(
      (v: { usuario_id?: string | null }) => v.usuario_id === usuarioId,
    );
    return acumularDesdeFilas(propias, gastosData ?? []);
  }

  if (errGastos && filtrarPorUsuario && usuarioId) {
    const { data: todosGastos } = await supabase
      .from("gastos")
      .select("monto, metodo_pago, usuario_id")
      .eq("sesion_caja_id", cajaId);

    const propiosGastos = (todosGastos ?? []).filter(
      (g: { usuario_id?: string | null }) => g.usuario_id === usuarioId,
    );
    return acumularDesdeFilas(ventasData ?? [], propiosGastos);
  }

  return acumularDesdeFilas(ventasData ?? [], gastosData ?? []);
}

function acumularDesdeFilas(
  ventasData: Array<{
    total?: number | string | null;
    metodo_pago?: string | null;
  }>,
  gastosData: Array<{
    monto?: number | string | null;
    metodo_pago?: string | null;
  }>,
): ResumenCaja {
  const acumulado: ResumenCaja = {
    ...RESUMEN_INICIAL,
    gastosPorMetodo: {},
  };

  for (const v of ventasData) {
    const monto = Number(v.total) || 0;
    acumularVentaPorMetodo(acumulado, v.metodo_pago, monto);
  }

  for (const g of gastosData) {
    const montoGasto = Number(g.monto) || 0;
    const metodoGasto = normalizarMetodo(g.metodo_pago) || "efectivo";
    acumulado.gastos += montoGasto;
    acumulado.gastosPorMetodo[metodoGasto] =
      (acumulado.gastosPorMetodo[metodoGasto] || 0) + montoGasto;

    if (metodoGasto === "efectivo") {
      acumulado.gastosEfectivo += montoGasto;
    } else {
      acumulado.gastosDigitales += montoGasto;
    }
  }

  return acumulado;
}

export default function CajaView() {
  const usuario = getUsuarioActual();
  const esAdmin = usuario?.rol === "admin";
  const alcanceResumen = obtenerClaveAlcanceResumen(esAdmin, usuario?.id);
  const claveResumenStorage = `${RESUMEN_CACHE_KEY}_${alcanceResumen}`;
  const claveHistorialUsuario = `${HISTORIAL_CACHE_KEY}_${esAdmin ? "admin" : usuario?.id || "anon"}`;
  const claveHistorialDetalleUsuario = `${HISTORIAL_DETALLE_CACHE_KEY}_${esAdmin ? "admin" : usuario?.id || "anon"}`;

  const [sesion, setSesion] = useState<SesionCajaExtendida | null>(() =>
    getCajaCache(),
  );
  const [cargandoCaja, setCargandoCaja] = useState<boolean>(
    () => !getCajaCache(),
  );
  const [resumen, setResumen] = useState<ResumenCaja>(() =>
    leerResumenCache(getCajaCache()?.id, alcanceResumen),
  );
  const [modoOffline, setModoOffline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );

  const [montoInicial, setMontoInicial] = useState("");
  const [montoReal, setMontoReal] = useState("");
  const [procesando, setProcesando] = useState(false);

  const [permitirEditarTotal, setPermitirEditarTotal] = useState(false);
  const [guardandoConfigTotal, setGuardandoConfigTotal] = useState(false);

  const [mostrarPrecioProducto, setMostrarPrecioProducto] = useState(true);
  const [guardandoConfigPrecio, setGuardandoConfigPrecio] = useState(false);

  const [formatoReporte, setFormatoReporte] =
    useState<FormatoReporteImagen>("webp");
  const [exportandoReporte, setExportandoReporte] = useState(false);

  const [historialSesiones, setHistorialSesiones] = useState<
    SesionCajaExtendida[]
  >(() => {
    try {
      const raw = sessionStorage.getItem(claveHistorialUsuario);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [detalleHistorial, setDetalleHistorial] = useState<
    Record<string, ResumenMetodosSesion>
  >(() => {
    try {
      const raw = sessionStorage.getItem(claveHistorialDetalleUsuario);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [mostrarHistorial, setMostrarHistorial] = useState(false);
  const [cargandoHistorial, setCargandoHistorial] = useState(false);

  async function cargarHistorialSesiones() {
    setCargandoHistorial(true);
    try {
      if (!esAdmin && !usuario?.id) {
        setHistorialSesiones([]);
        setDetalleHistorial({});
        return;
      }

      let query = supabase
        .from("sesiones_caja")
        .select(
          "id, fecha_apertura, fecha_cierre, monto_inicial, monto_final_esperado, monto_final_real, diferencia, estado, abierta_por",
        )
        .order("fecha_apertura", { ascending: false })
        .limit(30);

      if (!esAdmin && usuario?.id) {
        query = query.eq("abierta_por", usuario.id);
      }

      const { data, error } = await query;

      if (!error && Array.isArray(data)) {
        const lista = data as SesionCajaExtendida[];
        setHistorialSesiones(lista);
        try {
          sessionStorage.setItem(claveHistorialUsuario, JSON.stringify(lista));
        } catch {}
        await guardarDatoLocal(claveHistorialUsuario, lista);

        const ids = lista
          .map((s) => s.id)
          .filter((id) => id && !String(id).startsWith("offline-"));

        if (ids.length > 0) {
          const [
            { data: ventasHist, error: errVentasHist },
            { data: gastosHist, error: errGastosHist },
          ] = await Promise.all([
            supabase
              .from("ventas")
              .select("sesion_caja_id, total, metodo_pago")
              .in("sesion_caja_id", ids),
            supabase
              .from("gastos")
              .select("sesion_caja_id, monto, metodo_pago")
              .in("sesion_caja_id", ids),
          ]);

          if (errVentasHist) {
            console.error("Error ventas historial:", errVentasHist);
          }
          if (errGastosHist) {
            console.error("Error gastos historial:", errGastosHist);
          }

          const nuevoDetalle: Record<string, ResumenMetodosSesion> = {};
          for (const id of ids) {
            nuevoDetalle[id] = {
              ventas: {},
              gastos: {},
              totalVentasDigitales: 0,
              totalGastos: 0,
            };
          }

          for (const v of ventasHist ?? []) {
            const sid = String(v.sesion_caja_id);
            if (!nuevoDetalle[sid]) continue;
            const monto = Number(v.total) || 0;
            sumarMetodoEnMapa(nuevoDetalle[sid].ventas, v.metodo_pago, monto);
          }

          for (const g of gastosHist ?? []) {
            const sid = String(g.sesion_caja_id);
            if (!nuevoDetalle[sid]) continue;
            const monto = Number(g.monto) || 0;
            const medio = normalizarMetodo(g.metodo_pago) || "efectivo";
            nuevoDetalle[sid].gastos[medio] =
              (nuevoDetalle[sid].gastos[medio] || 0) + monto;
            nuevoDetalle[sid].totalGastos += monto;
          }

          for (const id of ids) {
            const entry = nuevoDetalle[id];
            entry.totalVentasDigitales = Object.entries(entry.ventas).reduce(
              (acc, [k, val]) => (k === "efectivo" ? acc : acc + val),
              0,
            );
          }

          setDetalleHistorial(nuevoDetalle);
          try {
            sessionStorage.setItem(
              claveHistorialDetalleUsuario,
              JSON.stringify(nuevoDetalle),
            );
          } catch {}
          await guardarDatoLocal(claveHistorialDetalleUsuario, nuevoDetalle);
        }
      }
    } catch {
      const [localHist, localDetalle] = await Promise.all([
        leerDatoLocal<SesionCajaExtendida[]>(claveHistorialUsuario),
        leerDatoLocal<Record<string, ResumenMetodosSesion>>(
          claveHistorialDetalleUsuario,
        ),
      ]);
      if (Array.isArray(localHist)) {
        setHistorialSesiones(localHist);
      }
      if (localDetalle && typeof localDetalle === "object") {
        setDetalleHistorial(localDetalle);
      }
    } finally {
      setCargandoHistorial(false);
    }
  }

  async function cargarConfiguracionAdmin() {
    if (!esAdmin) return;
    const [activoEditar, visiblePrecio] = await Promise.all([
      obtenerEstadoEditarTotal(),
      obtenerEstadoMostrarPrecio(),
    ]);
    setPermitirEditarTotal(activoEditar);
    setMostrarPrecioProducto(visiblePrecio);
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

  async function toggleMostrarPrecioGlobal() {
    if (!esAdmin || guardandoConfigPrecio) return;
    const nuevoValor = !mostrarPrecioProducto;
    setGuardandoConfigPrecio(true);
    try {
      const guardado = await actualizarEstadoMostrarPrecio(nuevoValor);
      setMostrarPrecioProducto(guardado);
      toast.success(
        guardado
          ? "Precio de productos visible para todos en el POS."
          : "Precio de productos oculto para todos en el POS.",
      );
    } catch (err) {
      console.error(err);
      toast.error("No se pudo actualizar la visibilidad de precios.");
    } finally {
      setGuardandoConfigPrecio(false);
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
      Number(resumenVencido.gastosEfectivo);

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
    sessionStorage.removeItem(claveResumenStorage);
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
        esAdmin ? cargarHistorialSesiones() : Promise.resolve(),
      ]);

      let cajaActiva: SesionCajaExtendida | null = null;
      let nuevoResumen: ResumenCaja = RESUMEN_INICIAL;

      if (!error && data) {
        cajaActiva = (data.caja ?? null) as SesionCajaExtendida | null;
        if (cajaActiva) {
          nuevoResumen = await calcularResumenDirecto(
            cajaActiva.id,
            esAdmin,
            usuario?.id,
          );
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
          nuevoResumen = await calcularResumenDirecto(
            cajaActiva.id,
            esAdmin,
            usuario?.id,
          );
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
        guardarResumenCache(cajaActiva.id, alcanceResumen, nuevoResumen);
        await guardarDatoLocal(claveResumenStorage, {
          cajaId: cajaActiva.id,
          resumen: nuevoResumen,
        });
      } else {
        setResumen(RESUMEN_INICIAL);
        sessionStorage.removeItem(RESUMEN_CACHE_KEY);
        sessionStorage.removeItem(claveResumenStorage);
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
      }>(claveResumenStorage);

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
    if (!esAdmin || procesando) return;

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
        guardarResumenCache(data.id, alcanceResumen, RESUMEN_INICIAL);
        await guardarDatoLocal("pos_sesion_cache", data);
        sessionStorage.removeItem(GASTOS_CACHE_KEY);
        setMontoInicial("");
        setModoOffline(false);
        await cargarHistorialSesiones();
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
    if (!esAdmin || !sesion || procesando) return;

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
      Number(sesion.monto_inicial) +
      resumen.ventasEfectivo -
      resumen.gastosEfectivo;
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
      sessionStorage.removeItem(claveResumenStorage);
      sessionStorage.removeItem(GASTOS_CACHE_KEY);
      await guardarDatoLocal("pos_sesion_cache", null);
      setSesion(null);
      setResumen(RESUMEN_INICIAL);
      setMontoReal("");
      setModoOffline(false);
      await cargarHistorialSesiones();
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
      sessionStorage.removeItem(claveResumenStorage);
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

  const abrirHistorialModal = () => {
    if (!esAdmin) return;
    setMostrarHistorial(true);
    cargarHistorialSesiones();
  };

  const renderHistorialModal = () =>
    esAdmin && mostrarHistorial ? (
      <div
        className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4"
        onClick={() => setMostrarHistorial(false)}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-lg max-h-[85dvh] rounded-4xl bg-white/95 backdrop-blur-xl border border-white shadow-xl p-5 sm:p-6 flex flex-col gap-4"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200/70 shrink-0">
            <div>
              <p className="text-[11px] font-semibold text-[#2f4364]">
                Todas las sesiones
              </p>
              <h2 className="text-base font-bold text-[#1c273a]">
                Historial de Aperturas y Cierres
              </h2>
            </div>
            <a
              href="/historial-caja"
              className="px-3 py-1.5 rounded-full bg-[#1c273a] hover:bg-[#2f4364] text-white text-[11px] font-semibold transition"
            >
              Ver calendario
            </a>
            <button
              type="button"
              onClick={() => setMostrarHistorial(false)}
              aria-label="Cerrar historial"
              className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition"
            >
              <X className="w-4 h-4" strokeWidth={1.7} />
            </button>
          </div>

          <div className="overflow-y-auto space-y-2.5 pr-1 flex-1">
            {cargandoHistorial && historialSesiones.length === 0 ? (
              <p className="text-center text-xs text-slate-400 py-8">
                Cargando historial de cajas...
              </p>
            ) : historialSesiones.length === 0 ? (
              <p className="text-center text-xs text-slate-400 py-8">
                No hay sesiones de caja registradas aún.
              </p>
            ) : (
              historialSesiones.map((item) => {
                const estaAbierta = item.estado === "abierta";
                const dif = Number(item.diferencia ?? 0);
                const det = detalleHistorial[item.id];
                const billeterasBase = [
                  "yape",
                  "plin",
                  "tarjeta",
                  "dale",
                  "sip",
                ];

                const ventasDigitales = billeterasBase
                  .map(
                    (clave) => [clave, det?.ventas?.[clave] ?? 0] as const,
                  )
                  .filter(([, monto]) => monto > 0);

                const otrosDigitales = Object.entries(det?.ventas ?? {}).filter(
                  ([clave, monto]) =>
                    clave !== "efectivo" &&
                    !billeterasBase.includes(clave) &&
                    monto > 0,
                );

                const listaDigitales = [...ventasDigitales, ...otrosDigitales];
                const gastosPorMedio = Object.entries(det?.gastos ?? {}).filter(
                  ([, monto]) => monto > 0,
                );

                return (
                  <div
                    key={item.id}
                    className="rounded-2xl bg-slate-50/90 border border-slate-200/70 p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#1c273a]">
                        Apertura: {formatearFechaHora(item.fecha_apertura)}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${
                          estaAbierta
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-slate-200/80 text-slate-700"
                        }`}
                      >
                        {estaAbierta ? "Abierta" : "Cerrada"}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] text-slate-600">
                      <div>
                        <span className="block text-[10px] text-slate-400">
                          Monto inicial
                        </span>
                        <strong className="text-[#1c273a]">
                          S/ {Number(item.monto_inicial || 0).toFixed(2)}
                        </strong>
                      </div>

                      <div>
                        <span className="block text-[10px] text-slate-400">
                          Cierre
                        </span>
                        <strong className="text-[#1c273a]">
                          {estaAbierta
                            ? "En curso"
                            : formatearFechaHora(item.fecha_cierre)}
                        </strong>
                      </div>

                      <div>
                        <span className="block text-[10px] text-slate-400">
                          {estaAbierta ? "Esperado actual" : "Real / Dif."}
                        </span>
                        {estaAbierta ? (
                          <strong className="text-[#2f4364]">
                            Turno activo
                          </strong>
                        ) : (
                          <strong
                            className={
                              Math.abs(dif) < 0.01
                                ? "text-emerald-700"
                                : dif > 0
                                  ? "text-blue-700"
                                  : "text-rose-700"
                            }
                          >
                            S/ {Number(item.monto_final_real ?? 0).toFixed(2)} (
                            {dif > 0 ? "+" : ""}
                            {dif.toFixed(2)})
                          </strong>
                        )}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-200/70 space-y-2 text-[11px]">
                      <div className="space-y-1">
                        <span className="block text-[10px] font-semibold text-indigo-700">
                          Pagos con billeteras / digital (Total: S/{" "}
                          {(det?.totalVentasDigitales ?? 0).toFixed(2)})
                        </span>
                        {listaDigitales.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {listaDigitales.map(([metodo, monto]) => (
                              <span
                                key={metodo}
                                className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-semibold border border-indigo-100"
                              >
                                {etiquetaMetodoLegible(metodo)}: S/{" "}
                                {monto.toFixed(2)}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-400">
                            Sin pagos digitales en este turno
                          </span>
                        )}
                      </div>

                      <div className="space-y-1">
                        <span className="block text-[10px] font-semibold text-rose-700">
                          Gastos por medio (Total: -S/{" "}
                          {(det?.totalGastos ?? 0).toFixed(2)})
                        </span>
                        {gastosPorMedio.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {gastosPorMedio.map(([metodo, monto]) => (
                              <span
                                key={metodo}
                                className={`px-2 py-0.5 rounded-full font-semibold border ${
                                  metodo === "efectivo"
                                    ? "bg-rose-50 text-rose-700 border-rose-100"
                                    : "bg-amber-50 text-amber-800 border-amber-200/70"
                                }`}
                              >
                                {etiquetaMetodoLegible(metodo)}: -S/{" "}
                                {monto.toFixed(2)}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-400">
                            Sin gastos registrados en este turno
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    ) : null;

  const renderControlesAdmin = () =>
    esAdmin ? (
      <div className="space-y-2.5">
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

        <div className="rounded-[28px] bg-white/80 backdrop-blur-xl border border-white/95 shadow-xs p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#1c273a]">
              Mostrar precio de productos en POS
            </p>
            <p className="text-xs text-slate-400">
              {mostrarPrecioProducto
                ? "Visible para todos en el catálogo del POS"
                : "Oculto para todos en el catálogo del POS"}
            </p>
          </div>

          <button
            type="button"
            disabled={guardandoConfigPrecio}
            onClick={toggleMostrarPrecioGlobal}
            className={`px-4 py-2 rounded-full text-xs font-semibold shrink-0 active:scale-95 transition disabled:opacity-40 ${
              mostrarPrecioProducto
                ? "bg-[#1c273a] text-white shadow-2xs"
                : "bg-white border border-slate-200/80 text-slate-600 hover:text-[#1c273a]"
            }`}
          >
            {guardandoConfigPrecio
              ? "Guardando..."
              : mostrarPrecioProducto
                ? "Visible"
                : "Oculto"}
          </button>
        </div>
      </div>
    ) : null;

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
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-medium text-slate-500">Turno diario</p>
            <h1 className="text-xl font-bold tracking-tight text-[#1c273a]">
              {esAdmin ? "Apertura de Caja" : "Caja del Día"}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            {esAdmin && (
              <button
                type="button"
                onClick={abrirHistorialModal}
                className="px-3.5 py-2 rounded-full bg-white/85 hover:bg-white border border-white text-xs font-semibold text-[#2f4364] inline-flex items-center gap-1.5 active:scale-95 transition shadow-2xs"
              >
                <History className="w-3.5 h-3.5" strokeWidth={1.6} />
                <span>Historial</span>
              </button>
            )}
            <button
              type="button"
              onClick={cerrarSesion}
              className="w-9 h-9 rounded-full bg-white/80 hover:bg-white border border-white flex items-center justify-center text-slate-500 hover:text-red-600 transition shadow-2xs"
              title="Bloquear POS"
            >
              <LogOut className="w-4 h-4" strokeWidth={1.6} />
            </button>
          </div>
        </div>

        <ColaOfflineBanner onSyncCompleta={sincronizarTodo} />

        {esAdmin ? (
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
        ) : (
          <div className="rounded-4xl bg-white/82 backdrop-blur-xl border border-white/95 shadow-sm p-6 flex items-center gap-3 text-xs text-slate-600">
            <AlertCircle
              className="w-4 h-4 text-amber-600 shrink-0"
              strokeWidth={1.6}
            />
            <span>No hay una sesión de caja abierta en este momento.</span>
          </div>
        )}

        {renderControlesAdmin()}
        {renderHistorialModal()}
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
    Number(sesion.monto_inicial) +
    resumen.ventasEfectivo -
    resumen.gastosEfectivo;

  const baseBarra = Math.max(
    1,
    Number(sesion.monto_inicial) + resumen.ventasEfectivo,
  );
  const porcentajeGasto = Math.min(
    100,
    Math.round((resumen.gastosEfectivo / baseBarra) * 100),
  );
  const porcentajeNeto = Math.max(0, 100 - porcentajeGasto);

  const realNum = parseFloat(montoReal);
  const tieneConteo = !isNaN(realNum);
  const diffPrevia = tieneConteo ? realNum - esperadoEfectivo : 0;

  const accionesPermitidas = [
    { label: "Vender", href: "/", icon: ShoppingCart, soloAdmin: false },
    { label: "Stock", href: "/stock", icon: Boxes, soloAdmin: true },
    { label: "Gasto", href: "/gastos", icon: Receipt, soloAdmin: false },
    { label: "Almacén", href: "/almacen", icon: Warehouse, soloAdmin: true },
    { label: "Usuarios", href: "/usuarios", icon: Users, soloAdmin: true },
  ].filter((item) => esAdmin || !item.soloAdmin);

  async function manejarExportarReporteTurno() {
    if (!sesion || exportandoReporte) return;
    setExportandoReporte(true);
    try {
      const estado = await compartirODescargarReporteTurno(
        {
          titulo: "Reporte de Turno",
          usuarioNombre: usuario?.nombre || "Usuario",
          usuarioRol: usuario?.rol || null,
          sesionId: sesion.id,
          fechaApertura: sesion.fecha_apertura,
          montoInicial: Number(sesion.monto_inicial) || 0,
          ventasEfectivo: resumen.ventasEfectivo,
          ventasDigitales: totalNoEfectivo,
          totalVentas: totalVentasTurno,
          gastos: resumen.gastos,
          esperadoEfectivo,
          montoReal: esAdmin && tieneConteo ? realNum : null,
          diferencia: esAdmin && tieneConteo ? diffPrevia : null,
          desgloseMetodos: [
            { etiqueta: "Efectivo", monto: resumen.ventasEfectivo },
            { etiqueta: "Yape", monto: resumen.ventasYape },
            { etiqueta: "Plin", monto: resumen.ventasPlin },
            { etiqueta: "Tarjeta", monto: resumen.ventasTarjeta },
            { etiqueta: "Dale", monto: resumen.ventasDale },
            { etiqueta: "SIP", monto: resumen.ventasSip },
            { etiqueta: "Otros pagos", monto: resumen.ventasOtros },
          ],
        },
        formatoReporte,
      );

      toast.success(
        estado === "compartido"
          ? `Reporte compartido en ${formatoReporte.toUpperCase()}.`
          : `Reporte descargado en formato .${formatoReporte === "jpeg" ? "jpg" : "webp"}.`,
      );
    } catch (err: unknown) {
      const esAbort = err instanceof Error && err.name === "AbortError";
      if (!esAbort) {
        console.error(err);
        toast.error("No se pudo generar o compartir el reporte.");
      }
    } finally {
      setExportandoReporte(false);
    }
  }

  return (
    <div className="max-w-lg mx-auto space-y-5">
      {/* Header limpio */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-full bg-[#1c273a] text-white flex items-center justify-center font-bold text-xs shadow-xs shrink-0">
            POS
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 truncate">
              {usuario?.nombre ? `Hola, ${usuario.nombre}` : "Control diario"}
            </p>
            <h1 className="text-lg font-bold tracking-tight text-[#1c273a] truncate">
              Caja del Día
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {modoOffline && (
            <span className="px-3 py-1.5 rounded-full bg-amber-50/90 border border-amber-200/80 text-xs font-semibold text-amber-700 flex items-center gap-1.5 shadow-2xs">
              <WifiOff className="w-3.5 h-3.5" strokeWidth={1.6} />
              Offline
            </span>
          )}
          {esAdmin && (
            <button
              type="button"
              onClick={abrirHistorialModal}
              className="px-3 py-1.5 rounded-full bg-white/85 hover:bg-white border border-white text-xs font-semibold text-[#2f4364] flex items-center gap-1.5 active:scale-95 transition shadow-2xs"
              title="Historial de cajas"
            >
              <History className="w-3.5 h-3.5" strokeWidth={1.6} />
              <span className="hidden sm:inline">Historial</span>
            </button>
          )}
          <span className="px-3 py-1.5 rounded-full bg-white/85 border border-white text-xs font-semibold text-emerald-700 flex items-center gap-1.5 shadow-2xs">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            Abierta
          </span>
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

      {/* Cola offline y conflictos (Paso 3) */}
      <ColaOfflineBanner onSyncCompleta={sincronizarTodo} />

      {/* 1. Efectivo Esperado */}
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

        <div className="space-y-1.5 pt-1">
          <div className="flex justify-between text-[11px] font-medium text-slate-500">
            <span>Efectivo neto ({porcentajeNeto}%)</span>
            <span>Gastos efectivo ({porcentajeGasto}%)</span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
            <div
              style={{ width: `${porcentajeNeto}%` }}
              className="h-full bg-linear-to-r from-[#4f6d9a] to-[#2f4364] rounded-full transition-all"
            />
          </div>
        </div>
      </div>

      {/* 2. Reporte de Turno */}
      <div className="rounded-[28px] bg-white/80 backdrop-blur-xl border border-white/95 shadow-xs p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[#1c273a]">
            Reporte de turno (imagen)
          </p>
          <p className="text-xs text-slate-400">
            Envía por WhatsApp, Telegram o descarga el resumen
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <select
            aria-label="Formato de imagen del reporte"
            value={formatoReporte}
            onChange={(e) =>
              setFormatoReporte(e.target.value as FormatoReporteImagen)
            }
            className="px-3 py-2 rounded-full bg-white border border-slate-200/80 text-xs font-semibold text-[#1c273a] focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
          >
            <option value="webp">WEBP</option>
            <option value="jpeg">JPEG</option>
          </select>

          <button
            type="button"
            disabled={exportandoReporte}
            onClick={manejarExportarReporteTurno}
            className="payno-btn-primary px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 active:scale-95 transition disabled:opacity-40"
          >
            <Share2 className="w-3.5 h-3.5" strokeWidth={1.7} />
            <span>
              {exportandoReporte ? "Generando..." : "Compartir reporte"}
            </span>
          </button>
        </div>
      </div>

      {/* 3. Acciones Rápidas (solo enlaces permitidos para el usuario) */}
      <div className="space-y-3">
        <h2 className="text-sm font-bold text-[#1c273a] px-1">
          Acciones Rápidas
        </h2>
        <div
          className={`grid gap-2.5 text-center ${
            accionesPermitidas.length <= 2
              ? "grid-cols-5 max-w-xs mx-auto"
              : "grid-cols-5 sm:grid-cols-5"
          }`}
        >
          {accionesPermitidas.map((item) => {
            const Icono = item.icon;
            return (
              <a
                key={item.label}
                href={item.href}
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

      {/* Controles exclusivos de administrador */}
      {renderControlesAdmin()}

      {/* 4. Resumen del Turno */}
      <div className="space-y-3">
        <div className="flex justify-between items-center px-1">
          <div>
            <h2 className="text-sm font-bold text-[#1c273a]">
              Resumen del Turno
            </h2>
            <p className="text-[11px] text-slate-400">
              {esAdmin
                ? "Acumulado general del turno (todos los usuarios)"
                : `Tus registros en este turno (${usuario?.nombre || "Usuario"})`}
            </p>
          </div>
          <a
            href="/ventas"
            className="text-xs font-semibold text-[#2f4364] hover:underline"
          >
            Ver todo
          </a>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {(
            [
              {
                metodoId: "efectivo",
                claveGasto: "efectivo",
                label: "Efectivo",
                sub: esAdmin ? "Ingresos directos" : "Tus cobros en efectivo",
                monto: resumen.ventasEfectivo,
                valorClase: "text-emerald-700",
                cardClase:
                  "bg-linear-to-br from-green-100/85 via-green/90 to-green/95 border-white/95",
              },
              {
                metodoId: "tarjeta",
                claveGasto: "tarjeta",
                label: "Tarjeta",
                sub: esAdmin ? "POS / Débito o Crédito" : "Tus cobros con tarjeta",
                monto: resumen.ventasTarjeta,
                valorClase: "text-amber-700",
                cardClase:
                  "bg-linear-to-br from-amber-100/85 via-amber/90 to-amber/95 border-white/95",
              },
              {
                metodoId: "yape",
                claveGasto: "yape",
                label: "Yape",
                sub: esAdmin ? "Billetera digital" : "Tus cobros con Yape",
                monto: resumen.ventasYape,
                valorClase: "text-purple-700",
                cardClase:
                  "bg-linear-to-br from-purple-100/85 via-purple/90 to-purple/95 border-white/95",
              },
              {
                metodoId: "plin",
                claveGasto: "plin",
                label: "Plin",
                sub: esAdmin ? "Billetera digital" : "Tus cobros con Plin",
                monto: resumen.ventasPlin,
                valorClase: "text-cyan-700",
                cardClase:
                  "bg-linear-to-br from-cyan-100/85 via-cyan/90 to-cyan/95 border-white/95",
              },
              {
                metodoId: "dale",
                claveGasto: "dale",
                label: "Dale",
                sub: esAdmin ? "Pago digital" : "Tus cobros con Dale",
                monto: resumen.ventasDale,
                valorClase: "text-slate-700",
                cardClase:
                  "bg-linear-to-br from-indigo-100/85 via-indigo/90 to-indigo/95 border-white/95",
              },
              {
                metodoId: "sip",
                claveGasto: "sip",
                label: "SIP",
                sub: esAdmin ? "Pago digital" : "Tus cobros con SIP",
                monto: resumen.ventasSip,
                valorClase: "text-sky-700",
                cardClase:
                  "bg-linear-to-br from-sky-100/85 via-sky/90 to-sky/95 border-white/95",
              },
            ] as const
          ).map((item) => {
            const gastoDelMedio =
              Number(resumen.gastosPorMetodo?.[item.claveGasto]) || 0;

            return (
              <div
                key={item.label}
                className={`rounded-[28px] backdrop-blur-xl border shadow-xs p-4 flex flex-col justify-between gap-3 ${item.cardClase}`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-white/95 border border-white flex items-center justify-center shrink-0 shadow-2xs overflow-hidden">
                    <IconoMetodoPago
                      metodo={item.metodoId as MetodoPago}
                      className="w-6 h-6"
                    />
                  </div>
                  <span className="text-base font-semibold text-slate-600 truncate">
                    {item.label}
                  </span>
                </div>

                <div className="space-y-1 min-w-0">
                  <p
                    className={`text-xl sm:text-2xl font-bold tracking-tight truncate ${item.valorClase}`}
                  >
                    S/ {Number(item.monto || 0).toFixed(2)}
                  </p>
                  <p className="text-xs text-slate-600 truncate">{item.sub}</p>
                  {gastoDelMedio > 0 && (
                    <p className="text-[11px] font-semibold text-rose-600 truncate pt-0.5">
                      Gasto: -S/ {gastoDelMedio.toFixed(2)}
                    </p>
                  )}
                </div>
              </div>
            );
          })}

          {/* Tarjeta Gastos Efectivo */}
          <div className="rounded-[28px] bg-red-100 backdrop-blur-xl border border-white/95 shadow-xs p-4 flex flex-col justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-red-50/90 border border-white text-rose-600 flex items-center justify-center shrink-0 shadow-2xs overflow-hidden">
                <IconoMetodoPago metodo="efectivo" className="w-5 h-5" />
              </div>
              <span className="text-xs font-semibold text-slate-600 truncate">
                Gastos Efectivo
              </span>
            </div>

            <div className="space-y-0.5 min-w-0">
              <p className="text-xl sm:text-2xl font-bold tracking-tight text-rose-600 truncate">
                -S/ {resumen.gastosEfectivo.toFixed(2)}
              </p>
              <p className="text-xs text-slate-600 truncate">
                {esAdmin ? "Descontado de caja" : "Tus gastos en efectivo"}
              </p>
            </div>
          </div>

          {/* Tarjeta Gastos Billeteras */}
          <div className="rounded-[28px] bg-amber-100 backdrop-blur-xl border border-white/95 shadow-xs p-4 flex flex-col justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-amber-50/90 border border-white text-amber-700 flex items-center justify-center shrink-0 shadow-2xs">
                <Wallet className="w-4 h-4" strokeWidth={1.6} />
              </div>
              <span className="text-xs font-semibold text-slate-600 truncate">
                Gastos Billeteras
              </span>
            </div>

            <div className="space-y-0.5 min-w-0">
              <p className="text-xl sm:text-2xl font-bold tracking-tight text-amber-700 truncate">
                -S/ {resumen.gastosDigitales.toFixed(2)}
              </p>
              <p className="text-xs text-slate-600 truncate">
                {esAdmin ? "Digitales / otros" : "Tus gastos digitales"}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Cierre de Caja (solo administrador) */}
      {esAdmin && (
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
      )}

      {renderHistorialModal()}
    </div>
  );
}