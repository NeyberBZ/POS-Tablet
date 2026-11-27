import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { cerrarSesion } from "../lib/auth";
import {
  guardarDatoLocal,
  leerDatoLocal,
  encolarOperacionOffline,
} from "../lib/offlineDb";
import { sincronizarColaOffline } from "../lib/syncOffline";
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Search,
  LogOut,
  WifiOff,
} from "lucide-react";

interface Producto {
  id: string;
  sku?: string | null;
  nombre: string;
  stock_actual: number;
  stock_minimo: number;
}

const STOCK_CACHE_KEY = "stock_productos_cache";
const POS_CACHE_KEY = "pos_productos_cache";
const ALMACEN_CACHE_KEY = "almacen_productos_cache";

function coincideBusqueda(prod: Producto, termino: string): boolean {
  const q = termino.trim().toLowerCase();
  if (!q) return true;
  return (
    prod.nombre.toLowerCase().includes(q) ||
    Boolean(prod.sku && prod.sku.toLowerCase().includes(q))
  );
}

export default function StockView() {
  const [productos, setProductos] = useState<Producto[]>(() => {
    try {
      const raw = sessionStorage.getItem(STOCK_CACHE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [filtro, setFiltro] = useState<"todos" | "bajo">("todos");
  const [busqueda, setBusqueda] = useState("");
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [nuevoStock, setNuevoStock] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [modoOffline, setModoOffline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );

  async function persistirStock(lista: Producto[]) {
    setProductos(lista);
    try {
      sessionStorage.setItem(STOCK_CACHE_KEY, JSON.stringify(lista));
    } catch {}
    await guardarDatoLocal(STOCK_CACHE_KEY, lista);
  }

  async function cargarStock() {
    const online = typeof navigator === "undefined" ? true : navigator.onLine;
    setModoOffline(!online);

    try {
      if (!online) throw new Error("OFFLINE");

      await sincronizarColaOffline();

      const { data, error } = await supabase
        .from("productos")
        .select("id, sku, nombre, stock_actual, stock_minimo")
        .eq("activo", true)
        .order("stock_actual", { ascending: true });

      if (error || !data) throw error || new Error("QUERY_ERROR");

      await persistirStock(data);
      setModoOffline(false);
    } catch {
      setModoOffline(true);
      const localDb = await leerDatoLocal<Producto[]>(STOCK_CACHE_KEY);
      if (Array.isArray(localDb) && localDb.length > 0) {
        setProductos(localDb);
      } else {
        const localPos = await leerDatoLocal<Producto[]>(POS_CACHE_KEY);
        if (Array.isArray(localPos) && localPos.length > 0) {
          setProductos(
            [...localPos].sort((a, b) => a.stock_actual - b.stock_actual),
          );
        }
      }
    }
  }

  useEffect(() => {
    cargarStock();

    const onOnline = () => cargarStock();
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

  async function guardarAjuste(prod: Producto) {
    if (guardando) return;
    const valor = parseInt(nuevoStock, 10);
    if (isNaN(valor) || valor < 0) return;

    const diferencia = valor - prod.stock_actual;
    if (diferencia === 0) {
      setEditandoId(null);
      return;
    }

    setGuardando(true);
    try {
      if (!navigator.onLine) throw new Error("OFFLINE");

      const { error } = await supabase.rpc("ajustar_stock_manual", {
        p_producto_id: prod.id,
        p_nuevo_stock: valor,
        p_diferencia: diferencia,
      });

      if (error) throw error;

      const actualizados = productos
        .map((p) => (p.id === prod.id ? { ...p, stock_actual: valor } : p))
        .sort((a, b) => a.stock_actual - b.stock_actual);

      await persistirStock(actualizados);
      sessionStorage.removeItem(POS_CACHE_KEY);
      sessionStorage.removeItem(ALMACEN_CACHE_KEY);

      setEditandoId(null);
      setNuevoStock("");
      setModoOffline(false);
    } catch {
      await encolarOperacionOffline({
        tipo: "AJUSTE_STOCK",
        payload: {
          p_producto_id: prod.id,
          p_nuevo_stock: valor,
          p_diferencia: diferencia,
          p_motivo: "Ajuste manual de stock",
        },
      });

      const actualizados = productos
        .map((p) => (p.id === prod.id ? { ...p, stock_actual: valor } : p))
        .sort((a, b) => a.stock_actual - b.stock_actual);

      await persistirStock(actualizados);
      sessionStorage.removeItem(POS_CACHE_KEY);
      sessionStorage.removeItem(ALMACEN_CACHE_KEY);

      setModoOffline(true);
      setEditandoId(null);
      setNuevoStock("");
      alert(
        "Sin conexión: ajuste de stock guardado localmente y pendiente de sincronizar.",
      );
    } finally {
      setGuardando(false);
    }
  }

  const bajos = productos.filter((p) => p.stock_actual <= p.stock_minimo);
  const base = filtro === "bajo" ? bajos : productos;
  const lista = base.filter((p) => coincideBusqueda(p, busqueda));

  return (
    <div className="space-y-5">
      {/* Header estilo Payno */}
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <p className="text-xs text-slate-500">Inventario</p>
          <h1 className="text-xl font-bold text-[#1c273a]">Control de Stock</h1>
        </div>

        <div className="flex items-center gap-2">
          {modoOffline && (
            <span className="payno-card px-3 py-1.5 rounded-full text-xs font-semibold text-amber-700 flex items-center gap-1.5">
              <WifiOff className="w-3.5 h-3.5" strokeWidth={1.5} />
              Offline
            </span>
          )}

          <div className="flex bg-slate-200/60 p-1 rounded-full text-xs font-semibold">
            <button
              onClick={() => setFiltro("todos")}
              className={`px-3.5 py-1.5 rounded-full transition ${
                filtro === "todos"
                  ? "bg-white shadow-sm text-[#1c273a]"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              Todos ({productos.length})
            </button>
            <button
              onClick={() => setFiltro("bajo")}
              className={`px-3.5 py-1.5 rounded-full transition flex items-center gap-1.5 ${
                filtro === "bajo"
                  ? "bg-red-500 text-white shadow-sm"
                  : "text-red-600"
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" strokeWidth={1.5} />
              Bajo ({bajos.length})
            </button>
          </div>

          <button
            onClick={cerrarSesion}
            className="payno-card w-9 h-9 rounded-full flex items-center justify-center text-slate-500 hover:text-red-600 active:scale-95 transition shrink-0"
            title="Bloquear POS"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {/* Buscador cápsula */}
      <div className="relative">
        <Search
          className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2"
          strokeWidth={1.5}
        />
        <input
          type="text"
          placeholder="Buscar producto o SKU en inventario..."
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          className="w-full pl-11 pr-4 py-3.5 rounded-full bg-white/85 border border-white shadow-sm text-sm text-[#1c273a] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
        />
      </div>

      {lista.length === 0 ? (
        <div className="payno-card rounded-[24px] p-8 text-center text-slate-400 text-sm">
          {filtro === "bajo"
            ? "¡Todo bien! No hay productos con stock bajo."
            : "No se encontraron productos."}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {lista.map((prod) => {
            const esBajo = prod.stock_actual <= prod.stock_minimo;
            const estaEditando = editandoId === prod.id;

            return (
              <div
                key={prod.id}
                className={`payno-card rounded-[24px] p-4 flex flex-col justify-between gap-3 ${
                  esBajo ? "ring-1 ring-red-200/80 bg-red-50/40" : ""
                }`}
              >
                <div className="flex justify-between items-start gap-2">
                  <div>
                    {prod.sku && (
                      <span className="inline-block px-2 py-0.5 mb-1 rounded-full bg-white/80 border border-slate-200/70 text-[10px] font-semibold text-slate-500">
                        {prod.sku}
                      </span>
                    )}
                    <h3 className="font-bold text-sm text-[#1c273a]">
                      {prod.nombre}
                    </h3>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Mínimo requerido: {prod.stock_minimo}
                    </p>
                  </div>
                  {esBajo ? (
                    <span className="px-2.5 py-0.5 bg-red-100 text-red-700 text-[11px] font-semibold rounded-full shrink-0">
                      Reponer
                    </span>
                  ) : (
                    <CheckCircle2
                      className="w-5 h-5 text-emerald-500 shrink-0"
                      strokeWidth={1.5}
                    />
                  )}
                </div>

                {estaEditando ? (
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min="0"
                      value={nuevoStock}
                      onChange={(e) => setNuevoStock(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") guardarAjuste(prod);
                        if (e.key === "Escape") setEditandoId(null);
                      }}
                      className="w-full p-2 bg-white border border-slate-200 rounded-full text-center font-bold text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
                      autoFocus
                    />
                    <button
                      disabled={guardando}
                      onClick={() => guardarAjuste(prod)}
                      className="payno-btn-primary px-4 py-2 rounded-full text-xs font-semibold disabled:opacity-50"
                    >
                      {guardando ? "..." : "OK"}
                    </button>
                    <button
                      disabled={guardando}
                      onClick={() => setEditandoId(null)}
                      className="px-3.5 py-2 bg-white/90 text-slate-600 text-xs font-semibold rounded-full border border-slate-200/70"
                    >
                      X
                    </button>
                  </div>
                ) : (
                  <div className="flex justify-between items-end pt-2 border-t border-slate-200/50">
                    <div>
                      <span className="text-[10px] text-slate-400 uppercase font-medium block">
                        Disponible
                      </span>
                      <span
                        className={`text-3xl font-light tracking-tight ${
                          esBajo ? "text-red-600" : "text-[#1c273a]"
                        }`}
                      >
                        {prod.stock_actual}
                      </span>
                    </div>
                    <button
                      onClick={() => {
                        setEditandoId(prod.id);
                        setNuevoStock(String(prod.stock_actual));
                      }}
                      className="px-3.5 py-2 bg-white/90 hover:bg-white border border-slate-200/70 text-[#2f4364] text-xs font-semibold rounded-full flex items-center gap-1.5 active:scale-95 transition shadow-sm"
                    >
                      <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Ajustar
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
