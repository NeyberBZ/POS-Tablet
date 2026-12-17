import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { getCajaCache, setCajaCache, type SesionCaja } from "../lib/caja";
import { cerrarSesion, getUsuarioActual } from "../lib/auth";
import {
  METODOS_PAGO,
  IconoMetodoPago,
  obtenerEtiquetaMetodo,
  type MetodoPago,
} from "../lib/metodosPago";
import { toast } from "sonner";
import Swal from "sweetalert2";
import "sweetalert2/dist/sweetalert2.min.css";
import {
  Receipt,
  PlusCircle,
  AlertCircle,
  LogOut,
  Pencil,
  Trash2,
  X,
} from "lucide-react";

interface Gasto {
  id: string;
  descripcion: string;
  monto: number;
  categoria: string;
  metodo_pago?: string | null;
  created_at: string;
}

const GASTOS_CACHE_KEY = "gastos_turno_cache";
const CAJA_RESUMEN_CACHE_KEY = "caja_resumen_cache";

const CATEGORIAS_GASTO = ["Operativo", "Mercadería", "Servicios", "Otros"];

const SWAL_GASTO_CUSTOM_CLASS = {
  container: "z-[9999]",
  popup:
    "rounded-[28px] bg-white/95 backdrop-blur-md border border-white shadow-xl p-6 max-w-sm w-full text-[#1c273a]",
  title: "text-base font-bold text-[#1c273a] p-0",
  htmlContainer: "m-0 mt-2 p-0 text-xs text-slate-600",
  actions: "flex items-center justify-end gap-2 mt-5 w-full",
  confirmButton:
    "px-4 py-2.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition active:scale-95 cursor-pointer",
  cancelButton:
    "px-4 py-2.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition active:scale-95 cursor-pointer",
};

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
  try {
    sessionStorage.setItem(GASTOS_CACHE_KEY, JSON.stringify({ cajaId, items }));
  } catch {}
}

export default function GastosView() {
  const usuario = getUsuarioActual();
  const esAdmin = usuario?.rol === "admin";

  const [sesion, setSesion] = useState<SesionCaja | null>(() => getCajaCache());
  const [cargandoCaja, setCargandoCaja] = useState<boolean>(
    () => !getCajaCache(),
  );
  const [gastos, setGastos] = useState<Gasto[]>(() =>
    leerGastosCache(getCajaCache()?.id),
  );

  // Estado registro nuevo gasto
  const [descripcion, setDescripcion] = useState("");
  const [monto, setMonto] = useState("");
  const [categoria, setCategoria] = useState("Operativo");
  const [metodoPago, setMetodoPago] = useState<MetodoPago>("efectivo");
  const [guardando, setGuardando] = useState(false);

  // Estado edición (solo admin)
  const [gastoEditando, setGastoEditando] = useState<Gasto | null>(null);
  const [editDescripcion, setEditDescripcion] = useState("");
  const [editMonto, setEditMonto] = useState("");
  const [editCategoria, setEditCategoria] = useState("Operativo");
  const [editMetodoPago, setEditMetodoPago] = useState<MetodoPago>("efectivo");
  const [guardandoEdicion, setGuardandoEdicion] = useState(false);
  const [eliminandoId, setEliminandoId] = useState<string | null>(null);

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

  useEffect(() => {
    if (!gastoEditando) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !guardandoEdicion) {
        cancelarEdicion();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [gastoEditando, guardandoEdicion]);

  function actualizarGastosYCache(nuevaLista: Gasto[]) {
    setGastos(nuevaLista);
    if (sesion?.id) {
      guardarGastosCache(sesion.id, nuevaLista);
    }
    try {
      sessionStorage.removeItem(CAJA_RESUMEN_CACHE_KEY);
    } catch {}
  }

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
          metodo_pago: metodoPago,
        })
        .select("id, descripcion, monto, categoria, metodo_pago, created_at")
        .single();

      if (error) throw error;

      if (nuevo) {
        actualizarGastosYCache([nuevo, ...gastos]);
      }

      setDescripcion("");
      setMonto("");
      setMetodoPago("efectivo");
      toast.success(
        `Gasto registrado (${obtenerEtiquetaMetodo(metodoPago)}): S/ ${valor.toFixed(2)}`,
      );
    } catch (err) {
      console.error(err);
      toast.error("Error al registrar el gasto. Intenta nuevamente.");
    } finally {
      setGuardando(false);
    }
  }

  function iniciarEdicion(gasto: Gasto) {
    if (!esAdmin) {
      toast.warning("Solo el administrador puede editar gastos.");
      return;
    }
    setGastoEditando(gasto);
    setEditDescripcion(gasto.descripcion);
    setEditMonto(String(gasto.monto ?? ""));
    setEditCategoria(gasto.categoria || "Operativo");
    setEditMetodoPago((gasto.metodo_pago as MetodoPago) || "efectivo");
  }

  function cancelarEdicion() {
    setGastoEditando(null);
    setEditDescripcion("");
    setEditMonto("");
    setEditCategoria("Operativo");
    setEditMetodoPago("efectivo");
  }

  async function guardarEdicionGasto(e: React.FormEvent) {
    e.preventDefault();
    if (!esAdmin) {
      toast.warning("Solo el administrador puede editar gastos.");
      return;
    }
    if (!gastoEditando || guardandoEdicion) return;

    const descLimpia = editDescripcion.trim();
    const valor = parseFloat(editMonto);
    if (!descLimpia || isNaN(valor) || valor <= 0) {
      toast.warning("Ingresa una descripción y un monto válido mayor a 0.");
      return;
    }

    setGuardandoEdicion(true);
    try {
      const { data: actualizado, error } = await supabase
        .from("gastos")
        .update({
          descripcion: descLimpia,
          monto: valor,
          categoria: editCategoria,
          metodo_pago: editMetodoPago,
        })
        .eq("id", gastoEditando.id)
        .select("id, descripcion, monto, categoria, metodo_pago, created_at")
        .single();

      if (error) throw error;

      const filaFinal: Gasto = actualizado ?? {
        ...gastoEditando,
        descripcion: descLimpia,
        monto: valor,
        categoria: editCategoria,
        metodo_pago: editMetodoPago,
      };

      const nuevaLista = gastos.map((item) =>
        item.id === gastoEditando.id ? filaFinal : item,
      );
      actualizarGastosYCache(nuevaLista);
      cancelarEdicion();
      toast.success("Gasto actualizado.");
    } catch (err) {
      console.error(err);
      toast.error("No se pudo actualizar el gasto.");
    } finally {
      setGuardandoEdicion(false);
    }
  }

  async function eliminarGasto(gasto: Gasto) {
    if (!esAdmin) {
      toast.warning("Solo el administrador puede eliminar gastos.");
      return;
    }
    if (eliminandoId) return;

    const res = await Swal.fire({
      title: "¿Eliminar gasto?",
      html: `<p class="text-xs text-slate-600 leading-relaxed">Se eliminará <strong class="text-[#1c273a]">${gasto.descripcion}</strong> por <strong class="text-rose-600">S/ ${Number(gasto.monto).toFixed(2)}</strong>.</p>`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Sí, eliminar",
      cancelButtonText: "Cancelar",
      reverseButtons: true,
      buttonsStyling: false,
      customClass: SWAL_GASTO_CUSTOM_CLASS,
    });

    if (!res.isConfirmed) return;

    setEliminandoId(gasto.id);
    try {
      const { error } = await supabase
        .from("gastos")
        .delete()
        .eq("id", gasto.id);

      if (error) throw error;

      const nuevaLista = gastos.filter((item) => item.id !== gasto.id);
      actualizarGastosYCache(nuevaLista);
      if (gastoEditando?.id === gasto.id) {
        cancelarEdicion();
      }
      toast.success("Gasto eliminado.");
    } catch (err) {
      console.error(err);
      toast.error("No se pudo eliminar el gasto.");
    } finally {
      setEliminandoId(null);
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
            {gastos.length} registro(s) · S/ {totalGastos.toFixed(2)}
          </span>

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

      {!cargandoCaja && !sesion ? (
        <div className="payno-card rounded-2xl p-4 bg-amber-50/70 border-amber-200/80 text-amber-800 text-xs font-medium flex items-center justify-between gap-3">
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
          className="payno-card rounded-[28px] p-5 space-y-4"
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

          {/* Categoría del gasto */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-semibold text-slate-500 px-1">
              Categoría
            </span>
            <div className="flex flex-wrap gap-2">
              {CATEGORIAS_GASTO.map((cat) => (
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
          </div>

          {/* Origen del dinero: Efectivo o Billeteras digitales */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-semibold text-slate-500 px-1">
              ¿De dónde sale el dinero?
            </span>
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              {METODOS_PAGO.map((m) => {
                const activo = metodoPago === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMetodoPago(m.id)}
                    className={`px-3 py-2 rounded-full border inline-flex items-center gap-1.5 shrink-0 text-xs transition active:scale-95 ${
                      activo
                        ? "bg-[#1c273a] text-white border-[#1c273a] font-semibold shadow-2xs"
                        : "bg-white/85 text-slate-600 border-slate-200/70 hover:bg-white font-medium"
                    }`}
                  >
                    <IconoMetodoPago metodo={m.id} className="w-5 h-5" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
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

      {/* Modal Editar Gasto (solo admin) */}
      {esAdmin && gastoEditando && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => {
            if (!guardandoEdicion) cancelarEdicion();
          }}
        >
          <form
            onSubmit={guardarEdicionGasto}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-4xl bg-white/95 backdrop-blur-xl border border-white shadow-xl p-5 sm:p-6 space-y-4 my-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold text-[#2f4364]">
                  Solo administrador
                </p>
                <h2 className="font-bold text-base text-[#1c273a]">
                  Editar Gasto
                </h2>
              </div>
              <button
                type="button"
                disabled={guardandoEdicion}
                onClick={cancelarEdicion}
                aria-label="Cerrar modal de edición"
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition shrink-0 disabled:opacity-40"
              >
                <X className="w-4 h-4" strokeWidth={1.7} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                required
                placeholder="Descripción"
                value={editDescripcion}
                onChange={(e) => setEditDescripcion(e.target.value)}
                className="sm:col-span-2 p-3 bg-white border border-slate-200/80 rounded-2xl text-sm shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
              />
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="Monto (S/)"
                value={editMonto}
                onChange={(e) => setEditMonto(e.target.value)}
                className="p-3 bg-white border border-slate-200/80 rounded-2xl text-sm shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
              />
            </div>

            <div className="space-y-1.5">
              <span className="block text-[11px] font-semibold text-slate-500 px-1">
                Categoría
              </span>
              <div className="flex flex-wrap gap-2">
                {CATEGORIAS_GASTO.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setEditCategoria(cat)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition ${
                      editCategoria === cat
                        ? "payno-btn-primary"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-[11px] font-semibold text-slate-500 px-1">
                Origen del dinero
              </span>
              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                {METODOS_PAGO.map((m) => {
                  const activo = editMetodoPago === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setEditMetodoPago(m.id)}
                      className={`px-3 py-2 rounded-full border inline-flex items-center gap-1.5 shrink-0 text-xs transition active:scale-95 ${
                        activo
                          ? "bg-[#1c273a] text-white border-[#1c273a] font-semibold shadow-2xs"
                          : "bg-white text-slate-600 border-slate-200/80 hover:bg-slate-50 font-medium"
                      }`}
                    >
                      <IconoMetodoPago metodo={m.id} className="w-5 h-5" />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="submit"
                disabled={guardandoEdicion}
                className="payno-btn-primary flex-1 py-3 rounded-full font-semibold text-sm active:scale-[0.98] transition disabled:opacity-50"
              >
                {guardandoEdicion ? "Guardando..." : "Guardar Cambios"}
              </button>
              <button
                type="button"
                disabled={guardandoEdicion}
                onClick={cancelarEdicion}
                className="px-5 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-sm rounded-full transition disabled:opacity-40"
              >
                Cancelar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Historial estilo Recent Transactions */}
      <div className="payno-card rounded-[26px] divide-y divide-slate-200/50 overflow-hidden">
        {gastos.map((g) => {
          const origen = (g.metodo_pago || "efectivo") as MetodoPago;
          return (
            <div
              key={g.id}
              className="p-4 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-full bg-red-50 text-red-500 flex items-center justify-center shrink-0">
                  <Receipt className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="font-semibold text-sm text-[#1c273a] truncate">
                    {g.descripcion}
                  </p>
                  <p className="text-xs text-slate-400">
                    {g.categoria} · {obtenerEtiquetaMetodo(origen)} ·{" "}
                    {new Date(g.created_at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="font-semibold text-slate-700">
                  -S/ {Number(g.monto).toFixed(2)}
                </span>

                {esAdmin && (
                  <>
                    <button
                      type="button"
                      onClick={() => iniciarEdicion(g)}
                      className="w-8 h-8 rounded-full bg-white/90 hover:bg-slate-100 border border-slate-200/80 text-[#2f4364] flex items-center justify-center transition active:scale-95"
                      title="Editar gasto"
                    >
                      <Pencil className="w-3.5 h-3.5" strokeWidth={1.6} />
                    </button>
                    <button
                      type="button"
                      disabled={eliminandoId === g.id}
                      onClick={() => eliminarGasto(g)}
                      className="w-8 h-8 rounded-full bg-white/90 hover:bg-rose-50 border border-rose-200/80 text-rose-600 flex items-center justify-center transition active:scale-95 disabled:opacity-40"
                      title="Eliminar gasto"
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
        {gastos.length === 0 && (
          <p className="p-8 text-center text-slate-400 text-sm">
            No hay gastos registrados en este turno.
          </p>
        )}
      </div>
    </div>
  );
}