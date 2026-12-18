import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { getUsuarioActual, cerrarSesion, type UsuarioPos } from "../lib/auth";
import { IconoMetodoPago, type MetodoPago } from "../lib/metodosPago";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  Filter,
  X,
  LogOut,
  TrendingUp,
  Wallet,
  Receipt,
  User,
  RotateCcw,
} from "lucide-react";

interface VentaRow {
  id: string;
  total: number;
  metodo_pago?: string | null;
  usuario_id?: string | null;
  created_at: string;
  sesion_caja_id?: string | null;
}

interface GastoRow {
  id: string;
  descripcion: string;
  monto: number;
  categoria?: string | null;
  metodo_pago?: string | null;
  usuario_id?: string | null;
  created_at: string;
  sesion_caja_id?: string | null;
}

interface ResumenDia {
  claveFecha: string;
  totalVentas: number;
  totalGastos: number;
  totalDigitales: number;
  ventasEfectivo: number;
  gastosEfectivo: number;
  gastosDigitales: number;
  ventasPorMetodo: Record<string, number>;
  gastosPorMetodo: Record<string, number>;
  ventas: VentaRow[];
  gastos: GastoRow[];
}

const DIAS_SEMANA = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const MESES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];

function leerMontoSeguro(valor: unknown): number {
  if (typeof valor === "number") {
    return Number.isFinite(valor) ? valor : 0;
  }
  if (typeof valor === "string") {
    const limpio = valor
      .replace(",", ".")
      .replace(/[^0-9.-]/g, "")
      .trim();
    const num = parseFloat(limpio);
    return Number.isFinite(num) ? num : 0;
  }
  return 0;
}

function obtenerClaveFechaLocal(isoOrDate: string | Date): string {
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return "";
  const anio = d.getFullYear();
  const mes = String(d.getMonth() + 1).padStart(2, "0");
  const dia = String(d.getDate()).padStart(2, "0");
  return `${anio}-${mes}-${dia}`;
}

function normalizarMetodo(metodo?: string | null): string {
  return (metodo ?? "").trim().toLowerCase();
}

function normalizarMedioGasto(metodoRaw: unknown): string {
  const m = normalizarMetodo(typeof metodoRaw === "string" ? metodoRaw : "");
  if (!m || m === "efectivo") return "efectivo";
  if (m === "yape_plin" || m === "yape/plin") return "yape";
  return m;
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

function acumularMetodo(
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
      const subMonto = leerMontoSeguro(subMontoStr);
      if (subMonto >= 0) {
        const key = normalizarMetodo(subMetodo) || "otros";
        mapa[key] = (mapa[key] || 0) + subMonto;
      }
    }
    return;
  }

  const key = m === "yape_plin" || m === "yape/plin" ? "yape" : m;
  mapa[key] = (mapa[key] || 0) + monto;
}

function formatearHora(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit" });
}

function formatearFechaLarga(claveFecha: string): string {
  const [y, m, d] = claveFecha.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString("es-PE", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

export default function HistorialCajaView() {
  const [montado, setMontado] = useState(false);
  const [usuario, setUsuario] = useState<UsuarioPos | null>(null);
  const esAdmin = usuario?.rol === "admin";

  const hoy = new Date();
  const [anioActual, setAnioActual] = useState(hoy.getFullYear());
  const [mesActual, setMesActual] = useState(hoy.getMonth());

  const [ventas, setVentas] = useState<VentaRow[]>([]);
  const [gastos, setGastos] = useState<GastoRow[]>([]);
  const [asesores, setAsesores] = useState<UsuarioPos[]>([]);
  const [cargando, setCargando] = useState(true);

  const [fechaInicio, setFechaInicio] = useState("");
  const [fechaFin, setFechaFin] = useState("");
  const [montoMin, setMontoMin] = useState("");
  const [montoMax, setMontoMax] = useState("");
  const [asesorId, setAsesorId] = useState<string>("todos");
  const [mostrarFiltros, setMostrarFiltros] = useState(true);

  const [diaSeleccionado, setDiaSeleccionado] = useState<string | null>(null);

  useEffect(() => {
    const actual = getUsuarioActual();
    setUsuario(actual);
    if (actual?.rol !== "admin" && actual?.id) {
      setAsesorId(actual.id);
    }
    setMontado(true);
  }, []);

  useEffect(() => {
    if (!montado) return;

    let cancelado = false;
    async function cargarDatos() {
      setCargando(true);
      try {
        const rolAdmin = usuario?.rol === "admin";
        let qVentas = supabase
          .from("ventas")
          .select("id, total, metodo_pago, usuario_id, created_at, sesion_caja_id")
          .order("created_at", { ascending: false })
          .limit(2000);

        let qGastos = supabase
          .from("gastos")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(1000);

        if (!rolAdmin && usuario?.id) {
          qVentas = qVentas.eq("usuario_id", usuario.id);
          qGastos = qGastos.eq("usuario_id", usuario.id);
        }

        const [resVentas, resGastos, resUsuarios] = await Promise.all([
          qVentas,
          qGastos,
          supabase
            .from("usuarios_pos")
            .select("id, nombre, email, rol")
            .order("nombre", { ascending: true }),
        ]);

        if (cancelado) return;
        if (Array.isArray(resVentas.data)) {
          setVentas(resVentas.data as VentaRow[]);
        }
        if (Array.isArray(resGastos.data)) {
          const normalizados = (resGastos.data as Array<Record<string, unknown>>).map(
            (row) => ({
              id: String(row.id ?? ""),
              descripcion: String(row.descripcion ?? "Gasto"),
              monto: leerMontoSeguro(row.monto ?? row.importe ?? row.total ?? 0),
              categoria:
                typeof row.categoria === "string" ? row.categoria : "Operativo",
              metodo_pago: normalizarMedioGasto(
                row.metodo_pago ?? row.medio_pago ?? "efectivo",
              ),
              usuario_id:
                typeof row.usuario_id === "string" ? row.usuario_id : null,
              created_at: String(row.created_at ?? ""),
              sesion_caja_id:
                typeof row.sesion_caja_id === "string"
                  ? row.sesion_caja_id
                  : null,
            }),
          );
          setGastos(normalizados);
        }
        if (Array.isArray(resUsuarios.data)) {
          setAsesores(resUsuarios.data as UsuarioPos[]);
        }
      } catch (err) {
        console.error("Error cargando historial de caja:", err);
      } finally {
        if (!cancelado) setCargando(false);
      }
    }

    cargarDatos();
    return () => {
      cancelado = true;
    };
  }, [montado, usuario?.id, usuario?.rol]);

  const mapaAsesores = useMemo(() => {
    const mapa = new Map<string, string>();
    for (const a of asesores) {
      mapa.set(a.id, a.nombre);
    }
    return mapa;
  }, [asesores]);

  const { ventasFiltradas, gastosFiltrados } = useMemo(() => {
    const minVal = montoMin.trim() !== "" ? parseFloat(montoMin) : null;
    const maxVal = montoMax.trim() !== "" ? parseFloat(montoMax) : null;

    const vFilt = ventas.filter((v) => {
      const clave = obtenerClaveFechaLocal(v.created_at);
      if (fechaInicio && clave < fechaInicio) return false;
      if (fechaFin && clave > fechaFin) return false;
      if (asesorId !== "todos" && (v.usuario_id ?? "") !== asesorId) {
        return false;
      }
      const total = leerMontoSeguro(v.total);
      if (minVal !== null && !Number.isNaN(minVal) && total < minVal) {
        return false;
      }
      if (maxVal !== null && !Number.isNaN(maxVal) && total > maxVal) {
        return false;
      }
      return true;
    });

    const gFilt = gastos.filter((g) => {
      const clave = obtenerClaveFechaLocal(g.created_at);
      if (fechaInicio && clave < fechaInicio) return false;
      if (fechaFin && clave > fechaFin) return false;
      if (asesorId !== "todos" && (g.usuario_id ?? "") !== asesorId) {
        return false;
      }
      const monto = leerMontoSeguro(g.monto);
      if (minVal !== null && !Number.isNaN(minVal) && monto < minVal) {
        return false;
      }
      if (maxVal !== null && !Number.isNaN(maxVal) && monto > maxVal) {
        return false;
      }
      return true;
    });

    return { ventasFiltradas: vFilt, gastosFiltrados: gFilt };
  }, [ventas, gastos, fechaInicio, fechaFin, montoMin, montoMax, asesorId]);

  const resumenPorDia = useMemo(() => {
    const mapa: Record<string, ResumenDia> = {};

    const asegurarDia = (clave: string) => {
      if (!mapa[clave]) {
        mapa[clave] = {
          claveFecha: clave,
          totalVentas: 0,
          totalGastos: 0,
          totalDigitales: 0,
          ventasEfectivo: 0,
          gastosEfectivo: 0,
          gastosDigitales: 0,
          ventasPorMetodo: {},
          gastosPorMetodo: {},
          ventas: [],
          gastos: [],
        };
      }
      return mapa[clave];
    };

    for (const v of ventasFiltradas) {
      const clave = obtenerClaveFechaLocal(v.created_at);
      if (!clave) continue;
      const entry = asegurarDia(clave);
      const total = leerMontoSeguro(v.total);
      entry.totalVentas += total;
      entry.ventas.push({ ...v, total });

      const antes: Record<string, number> = {};
      acumularMetodo(antes, v.metodo_pago, total);
      for (const [k, val] of Object.entries(antes)) {
        entry.ventasPorMetodo[k] = (entry.ventasPorMetodo[k] || 0) + val;
        if (k === "efectivo") {
          entry.ventasEfectivo += val;
        } else {
          entry.totalDigitales += val;
        }
      }
    }

    for (const g of gastosFiltrados) {
      const clave = obtenerClaveFechaLocal(g.created_at);
      if (!clave) continue;
      const entry = asegurarDia(clave);
      const monto = leerMontoSeguro(g.monto);
      const medio = normalizarMedioGasto(g.metodo_pago);
      entry.gastos.push({ ...g, monto, metodo_pago: medio });
    }

    for (const entry of Object.values(mapa)) {
      let totalGastos = 0;
      let gastosEfectivo = 0;
      let gastosDigitales = 0;
      const gastosPorMetodo: Record<string, number> = {};

      for (const g of entry.gastos) {
        const monto = leerMontoSeguro(g.monto);
        const medio = normalizarMedioGasto(g.metodo_pago);
        totalGastos += monto;
        gastosPorMetodo[medio] = (gastosPorMetodo[medio] || 0) + monto;

        if (medio === "efectivo") {
          gastosEfectivo += monto;
        } else {
          gastosDigitales += monto;
        }
      }

      entry.totalGastos = totalGastos;
      entry.gastosEfectivo = gastosEfectivo;
      entry.gastosDigitales = gastosDigitales;
      entry.gastosPorMetodo = gastosPorMetodo;
    }

    return mapa;
  }, [ventasFiltradas, gastosFiltrados]);

  const totalesFiltro = useMemo(() => {
    let totalVentas = 0;
    let totalDigitales = 0;
    let totalGastos = 0;

    for (const dia of Object.values(resumenPorDia)) {
      totalVentas += dia.totalVentas;
      totalDigitales += dia.totalDigitales;
      totalGastos += dia.totalGastos;
    }

    return {
      totalVentas,
      totalDigitales,
      totalGastos,
      neto: totalVentas - totalGastos,
      diasConMovimiento: Object.keys(resumenPorDia).length,
    };
  }, [resumenPorDia]);

  const celdasCalendario = useMemo(() => {
    const primerDia = new Date(anioActual, mesActual, 1);
    const totalDiasMes = new Date(anioActual, mesActual + 1, 0).getDate();
    const offsetLunes = (primerDia.getDay() + 6) % 7;

    const celdas: Array<{ numero: number; claveFecha: string } | null> = [];
    for (let i = 0; i < offsetLunes; i++) {
      celdas.push(null);
    }
    for (let d = 1; d <= totalDiasMes; d++) {
      const mm = String(mesActual + 1).padStart(2, "0");
      const dd = String(d).padStart(2, "0");
      celdas.push({
        numero: d,
        claveFecha: `${anioActual}-${mm}-${dd}`,
      });
    }
    return celdas;
  }, [anioActual, mesActual]);

  const cambiarMes = (delta: number) => {
    const nueva = new Date(anioActual, mesActual + delta, 1);
    setAnioActual(nueva.getFullYear());
    setMesActual(nueva.getMonth());
  };

  const limpiarFiltros = () => {
    setFechaInicio("");
    setFechaFin("");
    setMontoMin("");
    setMontoMax("");
    setAsesorId(esAdmin ? "todos" : usuario?.id || "todos");
  };

  const detalleDia = diaSeleccionado ? resumenPorDia[diaSeleccionado] : null;
  const hoyClave = obtenerClaveFechaLocal(new Date());

  const gastosEfecModal = leerMontoSeguro(detalleDia?.gastosEfectivo);
  const gastosDigModal = leerMontoSeguro(detalleDia?.gastosDigitales);

  const subtituloHeader = !montado
    ? "Cargando historial..."
    : esAdmin
      ? "Historial global de operaciones"
      : `Tus registros (${usuario?.nombre || "Usuario"})`;

  return (
    <div className="max-w-4xl mx-auto space-y-5 pb-10">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <a
            href="/caja"
            className="w-10 h-10 rounded-full bg-white/85 hover:bg-white border border-white flex items-center justify-center text-[#1c273a] shadow-2xs shrink-0 active:scale-95 transition"
            title="Volver a Caja"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.7} />
          </a>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 truncate">
              {subtituloHeader}
            </p>
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[#1c273a] truncate">
              Historial de Caja
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMostrarFiltros((prev) => !prev)}
            className="px-3.5 py-2 rounded-full bg-white/85 hover:bg-white border border-white text-xs font-semibold text-[#2f4364] inline-flex items-center gap-1.5 shadow-2xs active:scale-95 transition"
          >
            <Filter className="w-3.5 h-3.5" strokeWidth={1.6} />
            <span className="hidden sm:inline">Filtros</span>
          </button>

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

      {mostrarFiltros && (
        <div className="rounded-[28px] bg-white/85 backdrop-blur-xl border border-white/95 shadow-xs p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#1c273a] inline-flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-[#2f4364]" strokeWidth={1.7} />
              Filtrar historial
            </span>
            <button
              type="button"
              onClick={limpiarFiltros}
              className="text-[11px] font-semibold text-[#2f4364] hover:underline inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" strokeWidth={1.7} />
              Limpiar
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <label className="space-y-1">
              <span className="block text-[10px] font-semibold text-slate-500 px-1">
                Desde
              </span>
              <input
                type="date"
                value={fechaInicio}
                onChange={(e) => setFechaInicio(e.target.value)}
                className="w-full px-3 py-2 rounded-2xl bg-white border border-slate-200/80 text-xs text-[#1c273a] focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[10px] font-semibold text-slate-500 px-1">
                Hasta
              </span>
              <input
                type="date"
                value={fechaFin}
                onChange={(e) => setFechaFin(e.target.value)}
                className="w-full px-3 py-2 rounded-2xl bg-white border border-slate-200/80 text-xs text-[#1c273a] focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[10px] font-semibold text-slate-500 px-1">
                Monto mín. (S/)
              </span>
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={montoMin}
                onChange={(e) => setMontoMin(e.target.value)}
                className="w-full px-3 py-2 rounded-2xl bg-white border border-slate-200/80 text-xs text-[#1c273a] focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[10px] font-semibold text-slate-500 px-1">
                Monto máx. (S/)
              </span>
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="Sin límite"
                value={montoMax}
                onChange={(e) => setMontoMax(e.target.value)}
                className="w-full px-3 py-2 rounded-2xl bg-white border border-slate-200/80 text-xs text-[#1c273a] focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[10px] font-semibold text-slate-500 px-1">
                Asesor de ventas
              </span>
              <select
                value={asesorId}
                disabled={!esAdmin}
                onChange={(e) => setAsesorId(e.target.value)}
                className="w-full px-3 py-2 rounded-2xl bg-white border border-slate-200/80 text-xs font-medium text-[#1c273a] focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30 disabled:opacity-60"
              >
                {esAdmin && <option value="todos">Todos los asesores</option>}
                {asesores.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nombre}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-[28px] bg-linear-to-br from-emerald-50/90 via-white to-white border border-white/95 shadow-xs p-4 flex flex-col gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
            <span className="w-8 h-8 rounded-full bg-emerald-100/80 text-emerald-700 flex items-center justify-center">
              <TrendingUp className="w-4 h-4" strokeWidth={1.7} />
            </span>
            Total Ventas (filtro)
          </div>
          <p className="text-2xl font-bold text-emerald-700 tracking-tight">
            S/ {totalesFiltro.totalVentas.toFixed(2)}
          </p>
          <span className="text-[11px] text-slate-400">
            {totalesFiltro.diasConMovimiento} día(s) con actividad
          </span>
        </div>

        <div className="rounded-[28px] bg-linear-to-br from-indigo-50/90 via-white to-white border border-white/95 shadow-xs p-4 flex flex-col gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
            <span className="w-8 h-8 rounded-full bg-indigo-100/80 text-indigo-700 flex items-center justify-center">
              <Wallet className="w-4 h-4" strokeWidth={1.7} />
            </span>
            Total Billeteras Digitales
          </div>
          <p className="text-2xl font-bold text-indigo-700 tracking-tight">
            S/ {totalesFiltro.totalDigitales.toFixed(2)}
          </p>
          <span className="text-[11px] text-slate-400">
            Yape, Plin, Tarjeta, Dale, SIP
          </span>
        </div>

        <div className="rounded-[28px] bg-linear-to-br from-rose-50/90 via-white to-white border border-white/95 shadow-xs p-4 flex flex-col gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
            <span className="w-8 h-8 rounded-full bg-rose-100/80 text-rose-700 flex items-center justify-center">
              <Receipt className="w-4 h-4" strokeWidth={1.7} />
            </span>
            Total Gastos (filtro)
          </div>
          <p className="text-2xl font-bold text-rose-600 tracking-tight">
            -S/ {totalesFiltro.totalGastos.toFixed(2)}
          </p>
          <span className="text-[11px] text-slate-400">
            Neto: S/ {totalesFiltro.neto.toFixed(2)}
          </span>
        </div>
      </div>

      <div className="rounded-[30px] bg-white/85 backdrop-blur-xl border border-white/95 shadow-sm p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarIcon
              className="w-4 h-4 text-[#2f4364]"
              strokeWidth={1.7}
            />
            <h2 className="text-base font-bold text-[#1c273a]">
              {MESES[mesActual]} {anioActual}
            </h2>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => cambiarMes(-1)}
              aria-label="Mes anterior"
              className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-[#1c273a] flex items-center justify-center transition"
            >
              <ChevronLeft className="w-4 h-4" strokeWidth={1.7} />
            </button>
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                setAnioActual(now.getFullYear());
                setMesActual(now.getMonth());
              }}
              className="px-3 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-[#1c273a] transition"
            >
              Hoy
            </button>
            <button
              type="button"
              onClick={() => cambiarMes(1)}
              aria-label="Mes siguiente"
              className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-[#1c273a] flex items-center justify-center transition"
            >
              <ChevronRight className="w-4 h-4" strokeWidth={1.7} />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1.5 text-center">
          {DIAS_SEMANA.map((d) => (
            <span
              key={d}
              className="text-[11px] font-semibold text-slate-400 uppercase py-1"
            >
              {d}
            </span>
          ))}
        </div>

        {cargando ? (
          <p className="text-center text-xs text-slate-400 py-10">
            Cargando calendario de movimientos...
          </p>
        ) : (
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {celdasCalendario.map((celda, idx) => {
              if (!celda) {
                return (
                  <div key={`vacio-${idx}`} className="min-h-20 sm:min-h-24" />
                );
              }

              const dataDia = resumenPorDia[celda.claveFecha];
              const esHoy = celda.claveFecha === hoyClave;
              const tieneMovs = Boolean(
                dataDia && (dataDia.totalVentas > 0 || dataDia.totalGastos > 0),
              );

              return (
                <button
                  key={celda.claveFecha}
                  type="button"
                  onClick={() => setDiaSeleccionado(celda.claveFecha)}
                  className={`min-h-20 sm:min-h-24 rounded-2xl border p-1.5 sm:p-2 text-left flex flex-col justify-between gap-1 transition active:scale-95 ${
                    esHoy
                      ? "bg-[#1c273a]/5 border-[#2f4364]/40 shadow-2xs"
                      : tieneMovs
                        ? "bg-white hover:bg-slate-50 border-slate-200/80 shadow-2xs"
                        : "bg-slate-50/60 hover:bg-white border-transparent text-slate-400"
                  }`}
                >
                  <span
                    className={`text-[11px] font-bold self-end ${
                      esHoy
                        ? "px-1.5 py-0.5 rounded-full bg-[#1c273a] text-white"
                        : tieneMovs
                          ? "text-[#1c273a]"
                          : "text-slate-400"
                    }`}
                  >
                    {celda.numero}
                  </span>

                  {tieneMovs && dataDia ? (
                    <div className="space-y-0.5 w-full overflow-hidden">
                      <span className="block text-[9px] sm:text-[10px] font-bold text-emerald-700 bg-emerald-50 rounded-md px-1 truncate">
                        V: {dataDia.totalVentas.toFixed(0)}
                      </span>
                      <span className="block text-[9px] sm:text-[10px] font-bold text-indigo-700 bg-indigo-50 rounded-md px-1 truncate">
                        D: {dataDia.totalDigitales.toFixed(0)}
                      </span>
                      {dataDia.totalGastos > 0 && (
                        <span className="block text-[9px] sm:text-[10px] font-bold text-rose-600 bg-rose-50 rounded-md px-1 truncate">
                          G: -{dataDia.totalGastos.toFixed(0)}
                        </span>
                      )}
                    </div>
                  ) : (
                    <span className="text-[9px] text-slate-300 hidden sm:block">
                      Sin mov.
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-200/60 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500/80" /> V =
            Ventas totales
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-indigo-500/80" /> D =
            Billeteras digitales
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-rose-500/80" /> G =
            Gastos
          </span>
        </div>
      </div>

      {diaSeleccionado && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDiaSeleccionado(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[85dvh] rounded-4xl bg-white/95 backdrop-blur-xl border border-white shadow-xl p-5 sm:p-6 flex flex-col gap-4"
          >
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-200/70 shrink-0">
              <div>
                <p className="text-[11px] font-semibold text-[#2f4364] capitalize">
                  Detalle diario
                </p>
                <h3 className="text-base font-bold text-[#1c273a] capitalize">
                  {formatearFechaLarga(diaSeleccionado)}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDiaSeleccionado(null)}
                aria-label="Cerrar detalle del día"
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition"
              >
                <X className="w-4 h-4" strokeWidth={1.7} />
              </button>
            </div>

            {!detalleDia ? (
              <p className="text-center text-xs text-slate-400 py-10">
                No hay ventas ni gastos registrados en este día con los filtros
                actuales.
              </p>
            ) : (
              <div className="overflow-y-auto space-y-4 pr-1 flex-1">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="rounded-2xl bg-emerald-50/80 border border-emerald-100 p-2.5">
                    <span className="block text-[10px] font-medium text-emerald-700">
                      Ventas
                    </span>
                    <strong className="text-sm font-bold text-emerald-800 whitespace-nowrap">
                      S/ {detalleDia.totalVentas.toFixed(2)}
                    </strong>
                  </div>
                  <div className="rounded-2xl bg-indigo-50/80 border border-indigo-100 p-2.5">
                    <span className="block text-[10px] font-medium text-indigo-700">
                      Digitales
                    </span>
                    <strong className="text-sm font-bold text-indigo-800 whitespace-nowrap">
                      S/ {detalleDia.totalDigitales.toFixed(2)}
                    </strong>
                  </div>
                  <div className="rounded-2xl bg-rose-50/80 border border-rose-100 p-2.5">
                    <span className="block text-[10px] font-medium text-rose-700">
                      Gastos Efectivo
                    </span>
                    <strong className="text-sm font-bold text-rose-700 whitespace-nowrap">
                      -S/ {gastosEfecModal.toFixed(2)}
                    </strong>
                  </div>
                  <div className="rounded-2xl bg-amber-50/80 border border-amber-100 p-2.5">
                    <span className="block text-[10px] font-medium text-amber-800">
                      Gastos Billeteras
                    </span>
                    <strong className="text-sm font-bold text-amber-800 whitespace-nowrap">
                      -S/ {gastosDigModal.toFixed(2)}
                    </strong>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <h4 className="text-xs font-bold text-[#1c273a]">
                    Ingresos por método de pago
                  </h4>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(detalleDia.ventasPorMetodo).map(
                      ([metodo, monto]) => (
                        <span
                          key={metodo}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200/80 text-[11px] font-semibold text-[#1c273a] whitespace-nowrap"
                        >
                          {metodo !== "otros" && (
                            <IconoMetodoPago
                              metodo={metodo as MetodoPago}
                              className="w-4 h-4 shrink-0"
                            />
                          )}
                          {etiquetaMetodoLegible(metodo)}: S/{" "}
                          {leerMontoSeguro(monto).toFixed(2)}
                        </span>
                      ),
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <h4 className="text-xs font-bold text-rose-700">
                    Gastos por medio (Total: -S/{" "}
                    {detalleDia.totalGastos.toFixed(2)})
                  </h4>
                  {Object.keys(detalleDia.gastosPorMetodo).length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(detalleDia.gastosPorMetodo).map(
                        ([medio, monto]) => {
                          const esEfec = normalizarMedioGasto(medio) === "efectivo";
                          return (
                            <span
                              key={medio}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border whitespace-nowrap ${
                                esEfec
                                  ? "bg-rose-50 text-rose-700 border-rose-200/80"
                                  : "bg-amber-50 text-amber-800 border-amber-200/80"
                              }`}
                            >
                              {medio !== "otros" && (
                                <IconoMetodoPago
                                  metodo={medio as MetodoPago}
                                  className="w-4 h-4 shrink-0"
                                />
                              )}
                              {etiquetaMetodoLegible(medio)}: -S/{" "}
                              {leerMontoSeguro(monto).toFixed(2)}
                            </span>
                          );
                        },
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-400">
                      Sin gastos registrados en este día.
                    </p>
                  )}
                </div>

                {detalleDia.ventas.length > 0 && (
                  <div className="space-y-1.5">
                    <h4 className="text-xs font-bold text-[#1c273a]">
                      Ventas ({detalleDia.ventas.length})
                    </h4>
                    <div className="rounded-2xl border border-slate-200/70 divide-y divide-slate-200/50 bg-slate-50/50 overflow-hidden">
                      {detalleDia.ventas.map((v) => (
                        <div
                          key={v.id}
                          className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-[#1c273a] truncate">
                              {etiquetaMetodoLegible(
                                v.metodo_pago || "efectivo",
                              )}
                            </p>
                            <p className="text-[10px] text-slate-400 inline-flex items-center gap-1">
                              {formatearHora(v.created_at)} ·{" "}
                              <User className="w-3 h-3" />
                              {mapaAsesores.get(v.usuario_id || "") ||
                                "Sin asesor"}
                            </p>
                          </div>
                          <span className="font-bold text-emerald-700 shrink-0 whitespace-nowrap">
                            +S/ {leerMontoSeguro(v.total).toFixed(2)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {detalleDia.gastos.length > 0 && (
                  <div className="space-y-1.5">
                    <h4 className="text-xs font-bold text-rose-700">
                      Gastos ({detalleDia.gastos.length})
                    </h4>
                    <div className="rounded-2xl border border-rose-100 divide-y divide-rose-100/70 bg-rose-50/30 overflow-hidden">
                      {detalleDia.gastos.map((g) => (
                        <div
                          key={g.id}
                          className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-[#1c273a] truncate">
                              {g.descripcion}
                            </p>
                            <p className="text-[10px] text-slate-400">
                              {etiquetaMetodoLegible(
                                g.metodo_pago || "efectivo",
                              )}{" "}
                              · {formatearHora(g.created_at)} ·{" "}
                              {mapaAsesores.get(g.usuario_id || "") ||
                                "Sin asesor"}
                            </p>
                          </div>
                          <span className="font-bold text-rose-600 shrink-0 whitespace-nowrap">
                            -S/ {leerMontoSeguro(g.monto).toFixed(2)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}