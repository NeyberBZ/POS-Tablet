import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { getCajaCache, setCajaCache, type SesionCaja } from "../lib/caja";
import { cerrarSesion } from "../lib/auth";
import {
  LogOut,
  Wallet,
  ArrowUpRight,
  TrendingUp,
  ShoppingBag,
  Boxes,
  Receipt,
  Plus,
  ArrowDownLeft,
  UserPlus,
} from "lucide-react";

interface ResumenCaja {
  ventasEfectivo: number;
  ventasOtros: number;
  gastos: number;
}

const RESUMEN_CACHE_KEY = "caja_resumen_cache";
const GASTOS_CACHE_KEY = "gastos_turno_cache";
const RESUMEN_INICIAL: ResumenCaja = {
  ventasEfectivo: 0,
  ventasOtros: 0,
  gastos: 0,
};

function leerResumenCache(cajaId?: string): ResumenCaja {
  if (!cajaId) return RESUMEN_INICIAL;
  try {
    const raw = sessionStorage.getItem(RESUMEN_CACHE_KEY);
    if (!raw) return RESUMEN_INICIAL;
    const parsed = JSON.parse(raw);
    return parsed.cajaId === cajaId ? parsed.resumen : RESUMEN_INICIAL;
  } catch {
    return RESUMEN_INICIAL;
  }
}

function guardarResumenCache(cajaId: string, resumen: ResumenCaja) {
  sessionStorage.setItem(
    RESUMEN_CACHE_KEY,
    JSON.stringify({ cajaId, resumen }),
  );
}

export default function CajaView() {
  const [sesion, setSesion] = useState<SesionCaja | null>(() => getCajaCache());
  const [cargandoCaja, setCargandoCaja] = useState<boolean>(
    () => !getCajaCache(),
  );
  const [resumen, setResumen] = useState<ResumenCaja>(() =>
    leerResumenCache(getCajaCache()?.id),
  );

  const [montoInicial, setMontoInicial] = useState("");
  const [montoReal, setMontoReal] = useState("");
  const [procesando, setProcesando] = useState(false);

  useEffect(() => {
    async function sincronizarTodo() {
      try {
        const { data, error } = await supabase.rpc("obtener_resumen_caja");
        if (error || !data) return;

        setSesion(data.caja);
        setCajaCache(data.caja);

        if (data.caja && data.resumen) {
          const nuevoResumen: ResumenCaja = {
            ventasEfectivo: Number(data.resumen.ventasEfectivo) || 0,
            ventasOtros: Number(data.resumen.ventasOtros) || 0,
            gastos: Number(data.resumen.gastos) || 0,
          };
          setResumen(nuevoResumen);
          guardarResumenCache(data.caja.id, nuevoResumen);
        } else {
          setResumen(RESUMEN_INICIAL);
          sessionStorage.removeItem(RESUMEN_CACHE_KEY);
        }
      } finally {
        setCargandoCaja(false);
      }
    }

    sincronizarTodo();
  }, []);

  async function abrirCaja(e: React.FormEvent) {
    e.preventDefault();
    if (procesando) return;

    const monto = parseFloat(montoInicial);
    if (isNaN(monto) || monto < 0) {
      return alert("Ingresa un monto inicial válido.");
    }

    setProcesando(true);
    try {
      const { data, error } = await supabase
        .from("sesiones_caja")
        .insert({ monto_inicial: monto, estado: "abierta" })
        .select("id, fecha_apertura, monto_inicial, estado")
        .single();

      if (error) throw error;

      if (data) {
        setCajaCache(data);
        setSesion(data);
        setResumen(RESUMEN_INICIAL);
        guardarResumenCache(data.id, RESUMEN_INICIAL);
        setMontoInicial("");
      }
    } catch (err) {
      console.error(err);
      alert("Error al abrir la caja. Intenta nuevamente.");
    } finally {
      setProcesando(false);
    }
  }

  async function cerrarCaja(e: React.FormEvent) {
    e.preventDefault();
    if (!sesion || procesando) return;

    const real = parseFloat(montoReal);
    if (isNaN(real) || real < 0) {
      return alert("Ingresa el conteo físico real de efectivo.");
    }

    const esperado =
      Number(sesion.monto_inicial) + resumen.ventasEfectivo - resumen.gastos;
    const diferencia = real - esperado;

    const confirmado = confirm(
      `¿Confirmas el cierre de caja?\nEsperado: S/ ${esperado.toFixed(2)}\nReal: S/ ${real.toFixed(2)}\nDiferencia: S/ ${diferencia.toFixed(2)}`,
    );
    if (!confirmado) return;

    setProcesando(true);
    try {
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
      setSesion(null);
      setResumen(RESUMEN_INICIAL);
      setMontoReal("");
      alert(`Caja cerrada. Diferencia: S/ ${diferencia.toFixed(2)}`);
    } catch (err) {
      console.error(err);
      alert("Error al cerrar la caja. Intenta nuevamente.");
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
                Apertura de Caja
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="payno-card px-3 py-1.5 rounded-full text-xs font-semibold text-amber-700 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              Cerrada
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

        {/* Tarjeta de Apertura estilo Payno */}
        <form
          onSubmit={abrirCaja}
          className="payno-card rounded-[28px] p-6 space-y-5"
        >
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-full bg-white/90 border border-slate-200/60 flex items-center justify-center text-[#2f4364]">
              <Wallet className="w-5 h-5" strokeWidth={1.5} />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#1c273a]">
                Iniciar nuevo turno
              </h2>
              <p className="text-xs text-slate-500">
                Ingresa el fondo inicial en efectivo
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-600 px-1">
              Monto inicial (S/)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              required
              placeholder="0.00"
              value={montoInicial}
              onChange={(e) => setMontoInicial(e.target.value)}
              className="w-full p-4 bg-white/90 border border-white rounded-2xl text-2xl font-light tracking-tight text-[#1c273a] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
          </div>

          <button
            type="submit"
            disabled={procesando}
            className="payno-btn-primary w-full py-3.5 rounded-full font-semibold text-sm active:scale-[0.98] transition disabled:opacity-50"
          >
            {procesando ? "Abriendo..." : "Abrir Turno de Caja"}
          </button>
        </form>
      </div>
    );
  }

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
            <p className="text-xs text-slate-500">Bienvenido 👋</p>
            <h1 className="text-base font-bold text-[#1c273a]">Turno Activo</h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="payno-card px-3 py-1.5 rounded-full text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            Caja Abierta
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
            <span className="w-8 h-8 rounded-full bg-white/90 border border-slate-200/60 flex items-center justify-center text-[#2f4364]">
              <Wallet className="w-4 h-4" strokeWidth={1.5} />
            </span>
            <span>Efectivo Esperado en Caja</span>
          </div>
          <a
            href="/ventas"
            className="payno-btn-primary w-9 h-9 rounded-full flex items-center justify-center active:scale-95 transition"
            title="Ver ventas"
          >
            <ArrowUpRight className="w-4 h-4" strokeWidth={1.75} />
          </a>
        </div>

        <div>
          <p className="text-4xl font-light tracking-tight text-[#1c273a]">
            S/ {esperadoEfectivo.toFixed(2)}
          </p>
          <span className="inline-flex items-center gap-1.5 mt-2.5 px-3 py-1 rounded-full bg-white/80 border border-slate-200/70 text-[11px] font-medium text-slate-500">
            <TrendingUp
              className="w-3.5 h-3.5 text-[#2f4364]"
              strokeWidth={1.5}
            />
            Inicial: S/ {Number(sesion.monto_inicial).toFixed(2)} · Otros: S/{" "}
            {resumen.ventasOtros.toFixed(2)}
          </span>
        </div>
      </div>

      {/* Acciones Rápidas (4 botones circulares lineales) */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-[#1c273a] px-1">
          Acciones Rápidas
        </h2>
        <div className="grid grid-cols-4 gap-3 text-center">
          {[
            { label: "Vender", href: "/", Icon: ShoppingBag },
            { label: "Stock", href: "/stock", Icon: Boxes },
            { label: "Gasto", href: "/gastos", Icon: Receipt },
            { label: "Almacén", href: "/almacen", Icon: Plus },
            { label: "Usuarios", href: "/usuarios", Icon: UserPlus },
          ].map(({ label, href, Icon }) => (
            <a
              key={label}
              href={href}
              className="flex flex-col items-center gap-2 group"
            >
              <div className="payno-card w-14 h-14 rounded-full flex items-center justify-center text-[#1c273a] group-active:scale-95 transition">
                <Icon className="w-5 h-5" strokeWidth={1.5} />
              </div>
              <span className="text-xs font-medium text-slate-600">
                {label}
              </span>
            </a>
          ))}
        </div>
      </div>

      {/* Resumen tipo "Recent Transactions" */}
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
          <div className="p-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-white/90 border border-slate-200/60 text-emerald-600 flex items-center justify-center">
                <ArrowDownLeft className="w-4 h-4" strokeWidth={1.5} />
              </div>
              <div>
                <p className="text-sm font-semibold text-[#1c273a]">
                  Ventas en Efectivo
                </p>
                <p className="text-xs text-slate-400">Ingresos directos</p>
              </div>
            </div>
            <span className="font-semibold text-emerald-600">
              +S/ {resumen.ventasEfectivo.toFixed(2)}
            </span>
          </div>

          <div className="p-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-white/90 border border-slate-200/60 text-slate-600 flex items-center justify-center">
                <ArrowUpRight className="w-4 h-4" strokeWidth={1.5} />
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
