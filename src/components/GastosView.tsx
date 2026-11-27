import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { getCajaCache, setCajaCache, type SesionCaja } from "../lib/caja";
import { cerrarSesion } from "../lib/auth";
import { Receipt, PlusCircle, AlertCircle, LogOut } from "lucide-react";

interface Gasto {
  id: string;
  descripcion: string;
  monto: number;
  categoria: string;
  created_at: string;
}

const GASTOS_CACHE_KEY = "gastos_turno_cache";
const CAJA_RESUMEN_CACHE_KEY = "caja_resumen_cache";

function leerGastosCache(cajaId?: string): Gasto[] {
  if (!cajaId) return [];
  try {
    const raw = sessionStorage.getItem(GASTOS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return parsed.cajaId === cajaId ? parsed.items : [];
  } catch {
    return [];
  }
}

function guardarGastosCache(cajaId: string, items: Gasto[]) {
  sessionStorage.setItem(GASTOS_CACHE_KEY, JSON.stringify({ cajaId, items }));
}

export default function GastosView() {
  const [sesion, setSesion] = useState<SesionCaja | null>(() => getCajaCache());
  const [cargandoCaja, setCargandoCaja] = useState<boolean>(
    () => !getCajaCache(),
  );
  const [gastos, setGastos] = useState<Gasto[]>(() =>
    leerGastosCache(getCajaCache()?.id),
  );

  const [descripcion, setDescripcion] = useState("");
  const [monto, setMonto] = useState("");
  const [categoria, setCategoria] = useState("Operativo");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    async function sincronizarTodo() {
      try {
        const { data, error } = await supabase.rpc("obtener_gastos_turno");
        if (error || !data) return;

        setSesion(data.caja);
        setCajaCache(data.caja);

        if (data.caja) {
          const lista: Gasto[] = data.gastos || [];
          setGastos(lista);
          guardarGastosCache(data.caja.id, lista);
        } else {
          setGastos([]);
          sessionStorage.removeItem(GASTOS_CACHE_KEY);
        }
      } finally {
        setCargandoCaja(false);
      }
    }

    sincronizarTodo();
  }, []);

  async function registrarGasto(e: React.FormEvent) {
    e.preventDefault();
    if (!sesion?.id || guardando) return;

    const descLimpia = descripcion.trim();
    const valor = parseFloat(monto);
    if (!descLimpia || isNaN(valor) || valor <= 0) return;

    setGuardando(true);
    try {
      const { data: nuevo, error } = await supabase
        .from("gastos")
        .insert({
          sesion_caja_id: sesion.id,
          descripcion: descLimpia,
          monto: valor,
          categoria,
        })
        .select("id, descripcion, monto, categoria, created_at")
        .single();

      if (error) throw error;

      if (nuevo) {
        const actualizados = [nuevo, ...gastos];
        setGastos(actualizados);
        guardarGastosCache(sesion.id, actualizados);
        sessionStorage.removeItem(CAJA_RESUMEN_CACHE_KEY);
      }

      setDescripcion("");
      setMonto("");
    } catch (err) {
      console.error(err);
      alert("Error al registrar el gasto. Intenta nuevamente.");
    } finally {
      setGuardando(false);
    }
  }

  const totalGastos = gastos.reduce((acc, g) => acc + Number(g.monto), 0);

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      {/* Header estilo Payno */}
      <div className="flex justify-between items-center">
        <div>
          <p className="text-xs text-slate-500">Salidas de Caja</p>
          <h1 className="text-xl font-bold text-[#1c273a]">Gastos del Turno</h1>
        </div>

        <div className="flex items-center gap-2">
          <span className="payno-card px-3.5 py-1.5 rounded-full text-xs font-semibold text-red-600">
            {gastos.length} registro(s)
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

      {!cargandoCaja && !sesion ? (
        <div className="payno-card rounded-[24px] p-4 bg-amber-50/70 border-amber-200/80 text-amber-800 text-xs font-medium flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            La caja está cerrada. Ábrela para continuar.
          </span>
          <a
            href="/caja"
            className="px-3.5 py-1.5 rounded-full bg-amber-600 text-white font-semibold shrink-0"
          >
            Ir a Caja
          </a>
        </div>
      ) : (
        <form
          onSubmit={registrarGasto}
          className="payno-card rounded-[28px] p-5 space-y-3.5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              placeholder="Descripción (ej. Bolsas, pasaje)"
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              className="sm:col-span-2 p-3 bg-white/85 border border-white rounded-2xl text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              placeholder="Monto (S/)"
              value={monto}
              onChange={(e) => setMonto(e.target.value)}
              className="p-3 bg-white/85 border border-white rounded-2xl text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {["Operativo", "Mercadería", "Servicios", "Otros"].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoria(cat)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition ${
                  categoria === cat
                    ? "payno-btn-primary"
                    : "bg-white/80 text-slate-600 border border-slate-200/60"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <button
            type="submit"
            disabled={!sesion?.id || guardando}
            className="payno-btn-primary w-full py-3.5 rounded-full font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-40"
          >
            <PlusCircle className="w-4 h-4" />
            {guardando ? "Registrando..." : "Registrar Gasto"}
          </button>
        </form>
      )}

      {/* Historial estilo Recent Transactions */}
      <div className="payno-card rounded-[26px] divide-y divide-slate-200/50 overflow-hidden">
        {gastos.map((g) => (
          <div key={g.id} className="p-4 flex items-center justify-between">
            <div className="flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-full bg-red-50 text-red-500 flex items-center justify-center shrink-0">
                <Receipt className="w-4 h-4" />
              </div>
              <div>
                <p className="font-semibold text-sm text-[#1c273a]">
                  {g.descripcion}
                </p>
                <p className="text-xs text-slate-400">
                  {g.categoria} ·{" "}
                  {new Date(g.created_at).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </p>
              </div>
            </div>
            <span className="font-semibold text-slate-700">
              -S/ {Number(g.monto).toFixed(2)}
            </span>
          </div>
        ))}
        {gastos.length === 0 && (
          <p className="p-8 text-center text-slate-400 text-sm">
            No hay gastos registrados en este turno.
          </p>
        )}
      </div>
    </div>
  );
}
