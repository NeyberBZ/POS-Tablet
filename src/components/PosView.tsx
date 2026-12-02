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
  AlertCircle,
  ShoppingCart,
  Plus,
  Minus,
  Search,
  CheckCircle2,
  Image as ImageIcon,
  Trash2,
  LogOut,
  WifiOff,
  Receipt,
} from "lucide-react";

export interface ProductoVenta {
  id: string;
  sku?: string | null;
  nombre: string;
  precio_venta: number;
  stock_actual: number;
  imagen_url?: string | null;
}

interface CartItem extends ProductoVenta {
  cantidad: number;
}

export type MetodoPago =
  | "efectivo"
  | "yape"
  | "plin"
  | "tarjeta"
  | "dale"
  | "sip"
  | "otros";

const METODOS_PAGO: { id: MetodoPago; label: string }[] = [
  { id: "efectivo", label: "Efectivo" },
  { id: "yape", label: "Yape" },
  { id: "plin", label: "Plin" },
  { id: "tarjeta", label: "Tarjeta" },
  { id: "dale", label: "Dale" },
  { id: "sip", label: "SIP" },
  { id: "otros", label: "Otros" },
];

const PRODS_CACHE_KEY = "pos_productos_cache";
const TOP_IDS_CACHE_KEY = "pos_top_vendidos_ids";

function coincideBusqueda(prod: ProductoVenta, termino: string): boolean {
  const q = termino.trim().toLowerCase();
  if (!q) return true;

  const porNombre = prod.nombre.toLowerCase().includes(q);
  const skuTexto = (prod.sku ?? "").trim().toLowerCase();
  const porSku = skuTexto.length > 0 && skuTexto.includes(q);

  return porNombre || porSku;
}

function abreviaturaMetodo(label: string): string {
  const palabras = label.trim().split(/\s+/).filter(Boolean);
  if (palabras.length >= 2) {
    return (palabras[0][0] + palabras[1][0]).toUpperCase();
  }
  return (palabras[0]?.slice(0, 2) ?? "").toUpperCase();
}

export async function consultarProductosOffline(
  terminoBusqueda = "",
): Promise<ProductoVenta[]> {
  let lista: ProductoVenta[] = [];

  const localDb = await leerDatoLocal<ProductoVenta[]>(PRODS_CACHE_KEY);
  if (Array.isArray(localDb) && localDb.length > 0) {
    lista = localDb;
  } else {
    try {
      const raw = sessionStorage.getItem(PRODS_CACHE_KEY);
      if (raw) lista = JSON.parse(raw);
    } catch {
      lista = [];
    }
  }

  return lista.filter((p) => coincideBusqueda(p, terminoBusqueda));
}

export default function PosView() {
  const [productos, setProductos] = useState<ProductoVenta[]>(() => {
    try {
      const raw = sessionStorage.getItem(PRODS_CACHE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [topIds, setTopIds] = useState<string[]>(() => {
    try {
      const raw = sessionStorage.getItem(TOP_IDS_CACHE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [cart, setCart] = useState<CartItem[]>([]);
  const [busqueda, setBusqueda] = useState("");
  const [metodoPago, setMetodoPago] = useState<MetodoPago>("efectivo");
  const [procesando, setProcesando] = useState(false);
  const [modoOffline, setModoOffline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );

  const [sesion, setSesion] = useState<SesionCaja | null>(() => getCajaCache());
  const [cargandoCaja, setCargandoCaja] = useState<boolean>(
    () => !getCajaCache(),
  );

  async function persistirProductos(lista: ProductoVenta[]) {
    setProductos(lista);
    try {
      sessionStorage.setItem(PRODS_CACHE_KEY, JSON.stringify(lista));
    } catch {}
    await guardarDatoLocal(PRODS_CACHE_KEY, lista);
  }

  async function persistirTopIds(ids: string[]) {
    setTopIds(ids);
    try {
      sessionStorage.setItem(TOP_IDS_CACHE_KEY, JSON.stringify(ids));
    } catch {}
    await guardarDatoLocal(TOP_IDS_CACHE_KEY, ids);
  }

  // Sincroniza stock en carrito si otro cajero redujo el stock disponible
  function ajustarCarritoConStock(listaActualizada: ProductoVenta[]) {
    const mapaStock = new Map(
      listaActualizada.map((p) => [p.id, Number(p.stock_actual)]),
    );

    setCart(
      (prev) =>
        prev
          .map((item) => {
            const stockDisp = mapaStock.get(item.id);
            if (stockDisp === undefined) return item;
            if (stockDisp <= 0) return null;
            return {
              ...item,
              stock_actual: stockDisp,
              cantidad: Math.min(item.cantidad, stockDisp),
            };
          })
          .filter(Boolean) as CartItem[],
    );
  }

  async function sincronizarPos() {
    const online = typeof navigator === "undefined" ? true : navigator.onLine;
    setModoOffline(!online);

    try {
      if (!online) throw new Error("OFFLINE");

      await sincronizarColaOffline();

      const { data, error } = await supabase.rpc("obtener_datos_pos");
      if (error || !data) throw error || new Error("RPC_ERROR");

      setSesion(data.caja);
      setCajaCache(data.caja);
      if (data.caja) {
        await guardarDatoLocal("pos_sesion_cache", data.caja);
      }

      if (data.productos) {
        await persistirProductos(data.productos);
        ajustarCarritoConStock(data.productos);
      }

      if (Array.isArray(data.top_vendidos_ids)) {
        await persistirTopIds(data.top_vendidos_ids);
      }

      setModoOffline(false);
    } catch {
      setModoOffline(true);
      const localProds = await consultarProductosOffline(busqueda);
      if (localProds.length > 0) {
        setProductos(localProds);
      }
      const localTop = await leerDatoLocal<string[]>(TOP_IDS_CACHE_KEY);
      if (Array.isArray(localTop)) {
        setTopIds(localTop);
      }
      const localCaja = await leerDatoLocal<SesionCaja>("pos_sesion_cache");
      if (localCaja) {
        setSesion(localCaja);
        setCajaCache(localCaja);
      }
    } finally {
      setCargandoCaja(false);
    }
  }

  useEffect(() => {
    sincronizarPos();

    const onOnline = () => sincronizarPos();
    const onOffline = () => setModoOffline(true);

    window.addEventListener("pos:sync-offline", onOnline);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    // Suscripción Realtime a cambios de stock en productos
    const canalStock = supabase
      .channel("pos-stock-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "productos" },
        async (payload) => {
          const nuevo = payload.new as Partial<ProductoVenta> & {
            activo?: boolean;
          };
          const viejo = payload.old as { id?: string };

          setProductos((prev) => {
            let siguiente = [...prev];

            if (payload.eventType === "DELETE" && viejo?.id) {
              siguiente = siguiente.filter((p) => p.id !== viejo.id);
            } else if (nuevo?.id) {
              if (nuevo.activo === false) {
                siguiente = siguiente.filter((p) => p.id !== nuevo.id);
              } else {
                const existe = siguiente.some((p) => p.id === nuevo.id);
                if (existe) {
                  siguiente = siguiente.map((p) =>
                    p.id === nuevo.id
                      ? {
                          ...p,
                          sku: nuevo.sku !== undefined ? nuevo.sku : p.sku,
                          nombre: nuevo.nombre ?? p.nombre,
                          precio_venta:
                            nuevo.precio_venta !== undefined
                              ? Number(nuevo.precio_venta)
                              : p.precio_venta,
                          stock_actual:
                            nuevo.stock_actual !== undefined
                              ? Number(nuevo.stock_actual)
                              : p.stock_actual,
                          imagen_url:
                            nuevo.imagen_url !== undefined
                              ? nuevo.imagen_url
                              : p.imagen_url,
                        }
                      : p,
                  );
                } else if (
                  nuevo.nombre &&
                  nuevo.precio_venta !== undefined &&
                  nuevo.stock_actual !== undefined
                ) {
                  siguiente.push({
                    id: nuevo.id,
                    sku: nuevo.sku ?? null,
                    nombre: nuevo.nombre,
                    precio_venta: Number(nuevo.precio_venta),
                    stock_actual: Number(nuevo.stock_actual),
                    imagen_url: nuevo.imagen_url ?? null,
                  });
                }
              }
            }

            try {
              sessionStorage.setItem(
                PRODS_CACHE_KEY,
                JSON.stringify(siguiente),
              );
            } catch {}
            guardarDatoLocal(PRODS_CACHE_KEY, siguiente);
            ajustarCarritoConStock(siguiente);
            return siguiente;
          });
        },
      )
      .subscribe();

    return () => {
      window.removeEventListener("pos:sync-offline", onOnline);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      supabase.removeChannel(canalStock);
    };
  }, []);

  async function manejarBusqueda(valor: string) {
    setBusqueda(valor);
    if (modoOffline) {
      const locales = await consultarProductosOffline(valor);
      setProductos(locales);
    }
  }

  const agregarAlCarrito = (prod: ProductoVenta) => {
    const stockDisp = Number(prod.stock_actual);
    if (stockDisp <= 0) {
      toast.warning(`"${prod.nombre}" está sin stock disponible.`);
      return;
    }

    const enCarritoActual =
      cart.find((item) => item.id === prod.id)?.cantidad ?? 0;
    if (enCarritoActual >= stockDisp) {
      toast.info(
        `Solo hay ${stockDisp} unidad(es) disponibles de "${prod.nombre}".`,
      );
      return;
    }

    setCart((prev) => {
      const existe = prev.find((item) => item.id === prod.id);
      if (existe) {
        return prev.map((item) =>
          item.id === prod.id
            ? {
                ...item,
                stock_actual: stockDisp,
                cantidad: Math.min(item.cantidad + 1, stockDisp),
              }
            : item,
        );
      }
      return [...prev, { ...prod, stock_actual: stockDisp, cantidad: 1 }];
    });
  };

  const cambiarCantidad = (id: string, delta: number) => {
    const prodActual = productos.find((p) => p.id === id);

    setCart((prev) =>
      prev
        .map((item) => {
          if (item.id !== id) return item;
          const limiteStock = prodActual
            ? Number(prodActual.stock_actual)
            : Number(item.stock_actual);

          if (delta > 0 && item.cantidad >= limiteStock) {
            toast.info(
              `Stock máximo alcanzado (${limiteStock}) para "${item.nombre}".`,
            );
            return { ...item, stock_actual: limiteStock };
          }

          return {
            ...item,
            stock_actual: limiteStock,
            cantidad: Math.min(item.cantidad + delta, limiteStock),
          };
        })
        .filter((item) => item.cantidad > 0),
    );
  };

  async function vaciarTicket() {
    if (cart.length === 0) return;
    const res = await Swal.fire({
      title: "¿Vaciar ticket actual?",
      text: "Se quitarán todos los productos agregados.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Sí, vaciar",
      cancelButtonText: "Cancelar",
      confirmButtonColor: "#2f4364",
    });
    if (res.isConfirmed) {
      setCart([]);
      toast.success("Ticket vaciado.");
    }
  }

  const total = cart.reduce(
    (acc, item) => acc + Number(item.precio_venta) * item.cantidad,
    0,
  );
  const totalItems = cart.reduce((acc, item) => acc + item.cantidad, 0);

  const finalizarVenta = async () => {
    if (!sesion?.id) {
      toast.warning("Debes abrir caja antes de registrar ventas.");
      return;
    }
    if (cart.length === 0 || procesando) return;

    // Validar stock antes de confirmar
    for (const item of cart) {
      const prodRef = productos.find((p) => p.id === item.id);
      const disp = prodRef
        ? Number(prodRef.stock_actual)
        : Number(item.stock_actual);
      if (disp <= 0 || item.cantidad > disp) {
        toast.error(
          `Stock insuficiente para "${item.nombre}". Disponible: ${Math.max(0, disp)}.`,
        );
        return;
      }
    }

    const etiquetaMetodo =
      METODOS_PAGO.find((m) => m.id === metodoPago)?.label.toUpperCase() ??
      metodoPago.replace("_", "/").toUpperCase();

    const confirmacion = await Swal.fire({
      title: "¿Confirmar cobro?",
      html: `<p style="font-size:14px;color:#334155">Método: <b>${etiquetaMetodo}</b> · ${totalItems} ítem(s)</p><p style="font-size:22px;font-weight:700;color:#1c273a;margin-top:6px">S/ ${total.toFixed(2)}</p>`,
      icon: "question",
      showCancelButton: true,
      confirmButtonText: "Cobrar",
      cancelButtonText: "Cancelar",
      confirmButtonColor: "#2f4364",
    });

    if (!confirmacion.isConfirmed) return;

    setProcesando(true);
    const usuarioActual = getUsuarioActual();

    const detallesPayload = cart.map((item) => ({
      producto_id: item.id,
      nombre: item.nombre,
      cantidad: item.cantidad,
      precio_unitario: Number(item.precio_venta),
    }));

    const descontarStockLocal = async () => {
      const baseLocal = await consultarProductosOffline();
      const origen = baseLocal.length > 0 ? baseLocal : productos;

      const actualizados = origen.map((p) => {
        const vendido = cart.find((c) => c.id === p.id);
        if (!vendido) return p;
        return {
          ...p,
          stock_actual: Math.max(0, Number(p.stock_actual) - vendido.cantidad),
        };
      });

      await persistirProductos(actualizados);

      if (busqueda.trim()) {
        const filtradosLocales = await consultarProductosOffline(busqueda);
        setProductos(filtradosLocales);
      }
    };

    try {
      if (!navigator.onLine) throw new Error("OFFLINE");

      const { data: venta, error: errVenta } = await supabase
        .from("ventas")
        .insert({
          sesion_caja_id: sesion.id,
          usuario_id: usuarioActual?.id ?? null,
          total,
          metodo_pago: metodoPago,
        })
        .select("id")
        .single();

      if (errVenta || !venta) throw errVenta || new Error("VENTA_ERROR");

      await Promise.all([
        supabase.from("detalle_ventas").insert(
          detallesPayload.map(({ nombre: _n, ...d }) => ({
            ...d,
            venta_id: venta.id,
          })),
        ),
        ...detallesPayload.map((d) =>
          supabase.rpc("descontar_stock", {
            p_id: d.producto_id,
            p_cantidad: d.cantidad,
          }),
        ),
      ]);

      sessionStorage.removeItem("caja_resumen_cache");
      sessionStorage.removeItem("stock_productos_cache");

      setCart([]);
      await sincronizarPos();
      toast.success(`Venta registrada por S/ ${total.toFixed(2)}`);
    } catch {
      await encolarOperacionOffline({
        tipo: "INSERT_VENTA",
        payload: {
          sesion_caja_id: sesion.id,
          usuario_id: usuarioActual?.id ?? null,
          total,
          metodo_pago: metodoPago,
          detalles: detallesPayload,
          created_at: new Date().toISOString(),
        },
      });

      await descontarStockLocal();
      sessionStorage.removeItem("caja_resumen_cache");
      sessionStorage.removeItem("stock_productos_cache");

      setModoOffline(true);
      setCart([]);
      toast.warning(
        "Sin conexión: venta guardada localmente y pendiente de sincronizar.",
      );
    } finally {
      setProcesando(false);
    }
  };

  const q = busqueda.trim();

  const productosTop9 = (() => {
    if (productos.length === 0) return [];
    const mapa = new Map(productos.map((p) => [p.id, p]));
    const ordenados: ProductoVenta[] = [];

    for (const id of topIds) {
      const prod = mapa.get(id);
      if (prod && ordenados.length < 6) {
        ordenados.push(prod);
        mapa.delete(id);
      }
    }

    for (const prod of productos) {
      if (ordenados.length >= 6) break;
      if (mapa.has(prod.id)) {
        ordenados.push(prod);
      }
    }

    return ordenados;
  })();

  const filtrados = !q
    ? productosTop9
    : productos.filter((p) => coincideBusqueda(p, q));

  return (
    <div className="space-y-5">
      {/* Header estilo Payno */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs text-slate-500">Punto de Venta</p>
          <h1 className="text-xl font-bold text-[#1c273a]">Nueva Venta</h1>
        </div>

        <div className="flex items-center gap-2">
          {modoOffline && (
            <span className="payno-card px-3 py-1.5 rounded-full text-xs font-semibold text-amber-700 flex items-center gap-1.5">
              <WifiOff className="w-3.5 h-3.5" strokeWidth={1.5} />
              Offline
            </span>
          )}

          <a
            href="/gastos"
            className="payno-card px-3.5 py-1.5 rounded-full text-xs font-semibold text-[#2f4364] flex items-center gap-1.5 active:scale-95 transition"
            title="Registrar gasto"
          >
            <Receipt className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>Gastos</span>
          </a>

          {!cargandoCaja && (
            <a
              href="/caja"
              data-admin-only="true"
              className={`payno-card px-3.5 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 ${
                sesion ? "text-emerald-700" : "text-amber-700"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  sesion ? "bg-emerald-500" : "bg-amber-500 animate-pulse"
                }`}
              />
              {sesion ? "Caja Abierta" : "Abrir Caja"}
            </a>
          )}

          <button
            onClick={cerrarSesion}
            className="payno-card w-9 h-9 rounded-full flex items-center justify-center text-slate-500 hover:text-red-600 active:scale-95 transition shrink-0"
            title="Bloquear POS"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {!cargandoCaja && !sesion && (
        <div className="payno-card rounded-[22px] p-3.5 border-amber-200/80 bg-amber-50/70 text-amber-800 text-xs font-medium flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            La caja está cerrada. Ábrela para continuar.
          </span>
          <a
            href="/caja"
            data-admin-only="true"
            className="px-3 py-1.5 rounded-full bg-amber-600 text-white font-semibold shrink-0"
          >
            Ir a Caja
          </a>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
        {/* Catálogo Táctil */}
        <div className="lg:col-span-2 space-y-4 min-w-0">
          <div className="relative">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2"
              strokeWidth={1.5}
            />
            <input
              type="text"
              placeholder="Buscar producto o SKU..."
              value={busqueda}
              onChange={(e) => manejarBusqueda(e.target.value)}
              className="w-full pl-11 pr-4 py-3.5 rounded-full bg-white/85 border border-white shadow-sm text-sm text-[#1c273a] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-4 gap-3.5 min-w-0">
            {filtrados.map((prod) => {
              const sinStock = Number(prod.stock_actual) <= 0;
              const enCarrito =
                cart.find((c) => c.id === prod.id)?.cantidad ?? 0;
              const stockRestante = Math.max(
                0,
                Number(prod.stock_actual) - enCarrito,
              );

              return (
                <button
                  key={prod.id}
                  disabled={sinStock}
                  onClick={() => agregarAlCarrito(prod)}
                  className={`payno-card rounded-[24px] p-2 text-left flex flex-col justify-between gap-2.5 transition relative min-w-0 overflow-hidden ${
                    sinStock
                      ? "opacity-55 cursor-not-allowed"
                      : "active:scale-[0.97]"
                  }`}
                >
                  {enCarrito > 0 && (
                    <span className="payno-btn-primary absolute top-2 right-2 w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center z-10">
                      {enCarrito}
                    </span>
                  )}

                  {prod.imagen_url ? (
                    <img
                      src={prod.imagen_url}
                      alt={prod.nombre}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-16 object-cover rounded-[18px] bg-slate-100"
                    />
                  ) : (
                    <div className="w-full h-16 rounded-[18px] bg-slate-100/80 flex items-center justify-center text-slate-400">
                      <ImageIcon
                        className="w-6 h-6 opacity-60"
                        strokeWidth={1.5}
                      />
                    </div>
                  )}

                  <div className="space-y-1 px-0.5 min-w-0 overflow-hidden">
                    {prod.sku && (
                      <span className="block text-[10px] font-medium text-slate-400 tracking-wide truncate">
                        {prod.sku}
                      </span>
                    )}
                    <span
                      style={{
                        display: "-webkit-box",
                        WebkitLineClamp: 1,
                        WebkitBoxOrient: "vertical",
                        overflow: "hidden",
                      }}
                      className="text-xs font-semibold text-[#1c273a] leading-tight"
                    >
                      {prod.nombre}
                    </span>
                    <div className="flex justify-between items-center pt-0.5">
                      <span className="text-sm font-bold text-[#2f4364]">
                        S/ {Number(prod.precio_venta).toFixed(2)}
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                          sinStock
                            ? "bg-red-100 text-red-700"
                            : stockRestante <= 5
                              ? "bg-amber-100/90 text-amber-700"
                              : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        {sinStock ? "Agotado" : stockRestante}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}

            {filtrados.length === 0 && (
              <div className="col-span-full payno-card rounded-[24px] p-8 text-center text-slate-400 text-sm">
                {q
                  ? "No se encontraron productos."
                  : "No hay productos disponibles para mostrar."}
              </div>
            )}
          </div>
        </div>

        {/* Ticket Actual (Panel Glass Flotante) */}
        <div className="payno-card rounded-[28px] p-5 flex flex-col gap-4 sticky top-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200/60">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-full bg-[#2f4364]/10 text-[#2f4364] flex items-center justify-center">
                <ShoppingCart className="w-4 h-4" strokeWidth={1.5} />
              </div>
              <div>
                <h2 className="font-bold text-sm text-[#1c273a]">
                  Ticket Actual
                </h2>
                <p className="text-[11px] text-slate-400">
                  {totalItems} ítem(s)
                </p>
              </div>
            </div>
            {cart.length > 0 && (
              <button
                onClick={vaciarTicket}
                className="p-2 rounded-full text-slate-400 hover:text-red-500 hover:bg-red-50 transition"
                title="Vaciar ticket"
              >
                <Trash2 className="w-4 h-4" strokeWidth={1.5} />
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-200/50 max-h-64 overflow-y-auto pr-1">
            {cart.length === 0 ? (
              <p className="text-slate-400 text-center py-8 text-xs">
                Toca un producto para agregarlo al ticket
              </p>
            ) : (
              cart.map((item) => (
                <div
                  key={item.id}
                  className="py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-xs text-[#1c273a] truncate">
                      {item.nombre}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      S/{" "}
                      {(Number(item.precio_venta) * item.cantidad).toFixed(2)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 bg-white/80 rounded-full p-1 border border-slate-200/60">
                    <button
                      onClick={() => cambiarCantidad(item.id, -1)}
                      className="w-6 h-6 rounded-full flex items-center justify-center text-slate-600 hover:bg-slate-100 active:scale-90 transition"
                    >
                      <Minus className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                    <span className="w-5 text-center font-bold text-xs text-[#1c273a]">
                      {item.cantidad}
                    </span>
                    <button
                      onClick={() => cambiarCantidad(item.id, 1)}
                      className="w-6 h-6 rounded-full flex items-center justify-center text-slate-600 hover:bg-slate-100 active:scale-90 transition"
                    >
                      <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Método de pago en pills (solo visible con productos en el ticket) */}
          {cart.length > 0 && (
            <div className="space-y-3 pt-2 border-t border-slate-200/60">
              <div className="grid grid-cols-7 sm:grid-cols-7 gap-1.5 bg-slate-200/50 p-1.5 rounded-2xl">
                {METODOS_PAGO.map((m) => (
                  <button
                    type="button"
                    key={m.id}
                    title={m.label}
                    onClick={() => setMetodoPago(m.id)}
                    className={`py-2 px-2 text-[11px] font-semibold rounded-full transition truncate ${
                      metodoPago === m.id
                        ? "bg-white text-[#1c273a] shadow-sm"
                        : "text-slate-500 hover:text-slate-700"
                    }`}
                  >
                    {abreviaturaMetodo(m.label)}
                  </button>
                ))}
              </div>

              <div className="flex justify-between items-baseline px-1 pt-1">
                <span className="text-xs font-medium text-slate-500">
                  Total a cobrar
                </span>
                <span className="text-3xl font-light tracking-tight text-[#1c273a]">
                  S/ {total.toFixed(2)}
                </span>
              </div>

              <button
                disabled={cart.length === 0 || procesando || !sesion?.id}
                onClick={finalizarVenta}
                className="payno-btn-primary w-full py-3.5 rounded-full font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-40"
              >
                <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />
                {procesando ? "Procesando..." : "Cobrar Venta"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
