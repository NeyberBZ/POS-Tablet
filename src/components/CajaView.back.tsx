/* Vista Principal estilo Payno (CajaView.tsx rediseñada)Este bloque replica fielmente la pantalla de la imagen dentro de tu CajaView.tsx (saludo superior, tarjeta grande con el Efectivo en Caja, los 4 botones circulares de Acciones Rápidas hacia Venta/Almacén/Gastos/Stock, y el cierre de turno limpio).   Reemplaza solo el return (...) final de src/components/CajaView.tsx (cuando sesion está abierta) por este diseño: */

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
      <span className="payno-card px-3 py-1.5 rounded-full text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
        Caja Abierta
      </span>
    </div>

    {/* Tarjeta Principal de Balance (Efectivo Esperado) */}
    <div className="payno-card rounded-[28px] p-6 space-y-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-slate-500 text-xs font-medium">
          <span className="w-7 h-7 rounded-full bg-slate-100 flex items-center justify-center">
            💳
          </span>
          <span>Efectivo Esperado en Caja</span>
        </div>
        <a
          href="/ventas"
          className="payno-btn-primary w-9 h-9 rounded-full flex items-center justify-center text-sm active:scale-95 transition"
          title="Ver ventas"
        >
          ↗
        </a>
      </div>

      <div>
        <p className="text-4xl font-light tracking-tight text-[#1c273a]">
          S/ {esperadoEfectivo.toFixed(2)}
        </p>
        <span className="inline-block mt-2.5 px-3 py-1 rounded-full bg-white/80 border border-slate-200/70 text-[11px] font-medium text-slate-500">
          ↗ Inicial: S/ {Number(sesion.monto_inicial).toFixed(2)} · Otros: S/{" "}
          {resumen.ventasOtros.toFixed(2)}
        </span>
      </div>
    </div>

    {/* Acciones Rápidas (4 botones circulares) */}
    <div className="space-y-3">
      <h2 className="text-sm font-semibold text-[#1c273a] px-1">
        Acciones Rápidas
      </h2>
      <div className="grid grid-cols-4 gap-3 text-center">
        {[
          { label: "Vender", href: "/", icon: "🛒" },
          { label: "Stock", href: "/stock", icon: "📦" },
          { label: "Gasto", href: "/gastos", icon: "💸" },
          { label: "Almacén", href: "/almacen", icon: "➕" },
        ].map((item) => (
          <a
            key={item.label}
            href={item.href}
            className="flex flex-col items-center gap-2 group"
          >
            <div className="payno-card w-14 h-14 rounded-full flex items-center justify-center text-lg group-active:scale-95 transition">
              {item.icon}
            </div>
            <span className="text-xs font-medium text-slate-600">
              {item.label}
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
            <div className="w-10 h-10 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
              +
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

/* Aquí tienes src/components/CajaView.tsx revisado y con la optimización de la RPC obtener_resumen_caja aplicada (se eliminó cargarResumen, el import sin uso sincronizarCajaActiva y las consultas duplicadas):
 */
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { getCajaCache, setCajaCache, type SesionCaja } from "../lib/caja";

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
      <form
        onSubmit={abrirCaja}
        className="max-w-md mx-auto bg-white p-6 rounded-2xl border shadow-sm space-y-4"
      >
        <h2 className="text-xl font-bold">Apertura de Caja</h2>
        <input
          type="number"
          step="0.01"
          min="0"
          required
          placeholder="Monto inicial en efectivo (S/)"
          value={montoInicial}
          onChange={(e) => setMontoInicial(e.target.value)}
          className="w-full p-3.5 border rounded-xl text-lg"
        />
        <button
          type="submit"
          disabled={procesando}
          className="w-full py-3.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-bold rounded-xl active:scale-[0.98] transition"
        >
          {procesando ? "Abriendo..." : "Abrir Turno de Caja"}
        </button>
      </form>
    );
  }

  const esperadoEfectivo =
    Number(sesion.monto_inicial) + resumen.ventasEfectivo - resumen.gastos;
  const realNum = parseFloat(montoReal);
  const tieneConteo = !isNaN(realNum);
  const diffPrevia = tieneConteo ? realNum - esperadoEfectivo : 0;

  return (
    <div className="max-w-lg mx-auto bg-white p-6 rounded-2xl border shadow-sm space-y-5">
      <div className="flex justify-between items-center">
        <div>
          <h2 className="text-xl font-bold">Cuadre de Caja</h2>
          <p className="text-xs text-slate-500">
            Apertura:{" "}
            {new Date(sesion.fecha_apertura).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </p>
        </div>
        <span className="px-3 py-1 bg-emerald-100 text-emerald-700 text-xs font-bold rounded-full">
          ABIERTA
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 text-sm">
        <div className="p-3 bg-slate-50 rounded-xl">
          <p className="text-slate-500">Monto Inicial</p>
          <p className="text-lg font-bold">
            S/ {Number(sesion.monto_inicial).toFixed(2)}
          </p>
        </div>
        <div className="p-3 bg-emerald-50 rounded-xl">
          <p className="text-emerald-700">Ventas Efectivo</p>
          <p className="text-lg font-bold text-emerald-700">
            + S/ {resumen.ventasEfectivo.toFixed(2)}
          </p>
        </div>
        <div className="p-3 bg-red-50 rounded-xl">
          <p className="text-red-700">Gastos</p>
          <p className="text-lg font-bold text-red-700">
            - S/ {resumen.gastos.toFixed(2)}
          </p>
        </div>
        <div className="p-3 bg-blue-50 rounded-xl">
          <p className="text-blue-700">Otros (Yape/Tarj)</p>
          <p className="text-lg font-bold text-blue-700">
            S/ {resumen.ventasOtros.toFixed(2)}
          </p>
        </div>
      </div>

      <div className="p-4 bg-slate-900 text-white rounded-xl flex justify-between items-center">
        <span className="font-medium">Efectivo Esperado en Caja</span>
        <span className="text-2xl font-bold">
          S/ {esperadoEfectivo.toFixed(2)}
        </span>
      </div>

      <form onSubmit={cerrarCaja} className="space-y-3 pt-2 border-t">
        <label className="block text-sm font-medium text-slate-700">
          Conteo físico real en caja (S/)
        </label>
        <input
          type="number"
          step="0.01"
          min="0"
          required
          placeholder="0.00"
          value={montoReal}
          onChange={(e) => setMontoReal(e.target.value)}
          className="w-full p-3.5 border rounded-xl text-lg"
        />

        {tieneConteo && (
          <div
            className={`p-3 rounded-xl text-sm font-semibold flex justify-between ${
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
          className="w-full py-3.5 bg-red-600 hover:bg-red-700 disabled:bg-slate-300 text-white font-bold rounded-xl active:scale-[0.98] transition"
        >
          {procesando ? "Cerrando..." : "Cerrar y Cuadrar Caja"}
        </button>
      </form>
    </div>
  );
}
