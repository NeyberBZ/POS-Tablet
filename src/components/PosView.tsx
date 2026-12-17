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
  METODOS_PAGO,
  IconoMetodoPago,
  obtenerEtiquetaMetodo,
  type MetodoPago,
} from "../lib/metodosPago";
import {
  CLAVE_EDITAR_TOTAL,
  CLAVE_MOSTRAR_PRECIO,
  leerEditarTotalCache,
  guardarEditarTotalCache,
  obtenerEstadoEditarTotal,
  leerMostrarPrecioCache,
  guardarMostrarPrecioCache,
  obtenerEstadoMostrarPrecio,
} from "../lib/configPos";
import { useInstalarPwa } from "../lib/useInstalarPwa";
import { VisualIconoCategoria } from "../lib/iconoCategoriaMedia";
import { toast } from "sonner";
import Swal from "sweetalert2";
import "sweetalert2/dist/sweetalert2.min.css";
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
  ReceiptText,
  ShieldCheck,
  ShieldAlert,
  Download,
} from "lucide-react";

export type { MetodoPago };

export interface ProductoVenta {
  id: string;
  sku?: string | null;
  nombre: string;
  categoria?: string | null;
  precio_venta: number;
  stock_actual: number;
  imagen_url?: string | null;
}

interface CartItem extends ProductoVenta {
  cantidad: number;
}

const PRODS_CACHE_KEY = "pos_productos_cache";
const TOP_IDS_CACHE_KEY = "pos_top_vendidos_ids";
const CATS_CACHE_KEY = "pos_categorias_cache";
const CAT_IMAGENES_CACHE_KEY = "pos_categorias_imagenes_cache";
const CART_CACHE_KEY = "pos_carrito_cache";

const SWAL_PAYNO_CUSTOM_CLASS = {
  container: "z-[9999]",
  popup:
    "rounded-[28px] bg-white/95 backdrop-blur-md border border-white shadow-xl p-6 max-w-sm w-full text-[#1c273a]",
  title: "text-base font-bold text-[#1c273a] p-0",
  htmlContainer: "m-0 mt-2 p-0 text-xs text-slate-600",
  actions: "flex items-center justify-end gap-2 mt-5 w-full",
  confirmButton:
    "px-4 py-2.5 rounded-full bg-[#2f4364] hover:bg-[#23334e] text-white text-xs font-semibold transition active:scale-95 cursor-pointer",
  cancelButton:
    "px-4 py-2.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition active:scale-95 cursor-pointer",
};

function resolverVendedorId(): string | null {
  const actual = getUsuarioActual();
  if (actual?.id && String(actual.id).trim().length > 0) {
    return String(actual.id).trim();
  }

  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem("pos_usuario_activo");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.id && String(parsed.id).trim().length > 0) {
          return String(parsed.id).trim();
        }
      }
    } catch {}
  }

  return null;
}

function normalizarCategoria(cat?: string | null): string {
  const limpio = (cat ?? "").trim();
  return limpio.length > 0 ? limpio : "General";
}

function coincideBusqueda(prod: ProductoVenta, termino: string): boolean {
  const q = termino.trim().toLowerCase();
  if (!q) return true;

  const porNombre = prod.nombre.toLowerCase().includes(q);
  const skuTexto = (prod.sku ?? "").trim().toLowerCase();
  const porSku = skuTexto.length > 0 && skuTexto.includes(q);
  const catTexto = normalizarCategoria(prod.categoria).toLowerCase();
  const porCat = catTexto.includes(q);

  return porNombre || porSku || porCat;
}

function coincideCategoria(prod: ProductoVenta, filtro: string): boolean {
  if (!filtro || filtro === "Todas") return true;
  return (
    normalizarCategoria(prod.categoria).toLowerCase() ===
    filtro.trim().toLowerCase()
  );
}

function parsearMontoDecimal(valor: string): number {
  const limpio = valor
    .replace(",", ".")
    .replace(/[^0-9.]/g, "")
    .trim();
  const num = parseFloat(limpio);
  return Number.isNaN(num) ? NaN : num;
}

export async function consultarProductosOffline(
  terminoBusqueda = "",
  filtroCategoria = "Todas",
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

  return lista.filter(
    (p) =>
      coincideCategoria(p, filtroCategoria) &&
      coincideBusqueda(p, terminoBusqueda),
  );
}

export default function PosView() {
  const { puedeInstalar, instalando, instalarApp } = useInstalarPwa();

  const [productos, setProductos] = useState<ProductoVenta[]>(() => {
    try {
      const raw = sessionStorage.getItem(PRODS_CACHE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [categorias, setCategorias] = useState<string[]>(() => {
    try {
      const raw = sessionStorage.getItem(CATS_CACHE_KEY);
      return raw ? JSON.parse(raw) : ["General"];
    } catch {
      return ["General"];
    }
  });

  const [imagenesCategoria, setImagenesCategoria] = useState<
    Record<string, string>
  >(() => {
    try {
      const raw = sessionStorage.getItem(CAT_IMAGENES_CACHE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const [filtroCategoria, setFiltroCategoria] = useState<string>("Todas");

  const [topIds, setTopIds] = useState<string[]>(() => {
    try {
      const raw = sessionStorage.getItem(TOP_IDS_CACHE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const raw = sessionStorage.getItem(CART_CACHE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [expandirTicket, setExpandirTicket] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [metodoPago, setMetodoPago] = useState<MetodoPago>("efectivo");

  const [permitirEditarTotal, setPermitirEditarTotal] = useState<boolean>(() =>
    leerEditarTotalCache(),
  );
  const [montoTotalEditadoInput, setMontoTotalEditadoInput] = useState("");
  const [mostrarPrecioProducto, setMostrarPrecioProducto] = useState<boolean>(
    () => leerMostrarPrecioCache(),
  );

  const [procesando, setProcesando] = useState(false);
  const [modoOffline, setModoOffline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );

  const [sesion, setSesion] = useState<SesionCaja | null>(() => getCajaCache());
  const [cargandoCaja, setCargandoCaja] = useState<boolean>(
    () => !getCajaCache(),
  );

  const subtotal = cart.reduce(
    (acc, item) => acc + Number(item.precio_venta) * item.cantidad,
    0,
  );
  const totalItems = cart.reduce((acc, item) => acc + item.cantidad, 0);

  const montoEditadoNum = parsearMontoDecimal(montoTotalEditadoInput);
  const tieneMontoEditado =
    permitirEditarTotal &&
    montoTotalEditadoInput.trim() !== "" &&
    !Number.isNaN(montoEditadoNum) &&
    montoEditadoNum >= 0 &&
    Math.abs(montoEditadoNum - subtotal) >= 0.005;

  const totalFinal =
    permitirEditarTotal &&
    montoTotalEditadoInput.trim() !== "" &&
    !Number.isNaN(montoEditadoNum) &&
    montoEditadoNum >= 0
      ? Number(montoEditadoNum.toFixed(2))
      : subtotal;

  useEffect(() => {
    if (!permitirEditarTotal) {
      setMontoTotalEditadoInput("");
    }
  }, [permitirEditarTotal]);

  async function persistirCarrito(items: CartItem[]) {
    try {
      if (items.length > 0) {
        sessionStorage.setItem(CART_CACHE_KEY, JSON.stringify(items));
      } else {
        sessionStorage.removeItem(CART_CACHE_KEY);
      }
    } catch {}
    await guardarDatoLocal(CART_CACHE_KEY, items);
  }

  useEffect(() => {
    persistirCarrito(cart);
  }, [cart]);

  async function persistirImagenesCategoria(mapa: Record<string, string>) {
    setImagenesCategoria(mapa);
    try {
      sessionStorage.setItem(CAT_IMAGENES_CACHE_KEY, JSON.stringify(mapa));
    } catch {}
    await guardarDatoLocal(CAT_IMAGENES_CACHE_KEY, mapa);
  }

  async function persistirCategorias(
    listaCats: string[],
    listaProds: ProductoVenta[],
  ) {
    const mapaMinusculas = new Map<string, string>();
    mapaMinusculas.set("general", "General");

    for (const c of listaCats) {
      const limpio = (c ?? "").trim();
      if (limpio && !mapaMinusculas.has(limpio.toLowerCase())) {
        mapaMinusculas.set(limpio.toLowerCase(), limpio);
      }
    }

    for (const p of listaProds) {
      const catProd = normalizarCategoria(p.categoria);
      if (!mapaMinusculas.has(catProd.toLowerCase())) {
        mapaMinusculas.set(catProd.toLowerCase(), catProd);
      }
    }

    const ordenadas = Array.from(mapaMinusculas.values()).sort((a, b) => {
      if (a === "General") return -1;
      if (b === "General") return 1;
      return a.localeCompare(b, "es", { sensitivity: "base" });
    });

    setCategorias(ordenadas);
    try {
      sessionStorage.setItem(CATS_CACHE_KEY, JSON.stringify(ordenadas));
    } catch {}
    await guardarDatoLocal(CATS_CACHE_KEY, ordenadas);
  }

  async function persistirProductos(lista: ProductoVenta[]) {
    setProductos(lista);
    try {
      sessionStorage.setItem(PRODS_CACHE_KEY, JSON.stringify(lista));
    } catch {}
    await guardarDatoLocal(PRODS_CACHE_KEY, lista);
    await persistirCategorias(categorias, lista);
  }

  async function persistirTopIds(ids: string[]) {
    setTopIds(ids);
    try {
      sessionStorage.setItem(TOP_IDS_CACHE_KEY, JSON.stringify(ids));
    } catch {}
    await guardarDatoLocal(TOP_IDS_CACHE_KEY, ids);
  }

  function ajustarCarritoConStock(listaActualizada: ProductoVenta[]) {
    const mapaStock = new Map(
      listaActualizada.map((p) => [p.id, Number(p.stock_actual)]),
    );

    setCart((prev) => {
      const siguiente = prev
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
        .filter(Boolean) as CartItem[];

      if (siguiente.length === 0) {
        setExpandirTicket(false);
        setMontoTotalEditadoInput("");
      }
      return siguiente;
    });
  }

  async function sincronizarPos() {
    const online = typeof navigator === "undefined" ? true : navigator.onLine;
    setModoOffline(!online);

    try {
      const localCart = await leerDatoLocal<CartItem[]>(CART_CACHE_KEY);
      if (Array.isArray(localCart) && localCart.length > 0) {
        setCart((actual) => (actual.length > 0 ? actual : localCart));
      }

      if (!online) throw new Error("OFFLINE");

      await sincronizarColaOffline();

      const [
        { data, error },
        flagEditarTotal,
        flagMostrarPrecio,
        { data: catsData },
        { data: catsProductos },
      ] = await Promise.all([
        supabase.rpc("obtener_datos_pos"),
        obtenerEstadoEditarTotal(),
        obtenerEstadoMostrarPrecio(),
        supabase
          .from("categorias")
          .select("nombre, imagen_url")
          .order("nombre"),
        supabase.from("productos").select("id, categoria"),
      ]);

      setPermitirEditarTotal(flagEditarTotal);
      if (!flagEditarTotal) {
        setMontoTotalEditadoInput("");
      }
      setMostrarPrecioProducto(flagMostrarPrecio);

      if (error || !data) throw error || new Error("RPC_ERROR");

      setSesion(data.caja);
      setCajaCache(data.caja);
      if (data.caja) {
        await guardarDatoLocal("pos_sesion_cache", data.caja);
      }

      const listaBase: ProductoVenta[] = Array.isArray(data.productos)
        ? data.productos
        : [];

      const mapaCategorias = new Map<string, string>();
      if (Array.isArray(catsProductos)) {
        for (const row of catsProductos as Array<{
          id: string;
          categoria?: string | null;
        }>) {
          mapaCategorias.set(row.id, normalizarCategoria(row.categoria));
        }
      }

      const listaProds: ProductoVenta[] = listaBase.map((prod) => ({
        ...prod,
        categoria:
          mapaCategorias.get(prod.id) ?? normalizarCategoria(prod.categoria),
      }));

      const filasCats = Array.isArray(catsData)
        ? (catsData as Array<{
            nombre?: string | null;
            imagen_url?: string | null;
          }>)
        : [];

      const nombresCats = filasCats.map((row) => row.nombre ?? "");
      const nuevoMapaImagenes: Record<string, string> = {};

      for (const row of filasCats) {
        const nombreCat = (row.nombre ?? "").trim().toLowerCase();
        const imgCat = (row.imagen_url ?? "").trim();
        if (nombreCat && imgCat) {
          nuevoMapaImagenes[nombreCat] = imgCat;
        }
      }

      await persistirImagenesCategoria(nuevoMapaImagenes);

      if (listaProds.length > 0) {
        setProductos(listaProds);
        try {
          sessionStorage.setItem(PRODS_CACHE_KEY, JSON.stringify(listaProds));
        } catch {}
        await guardarDatoLocal(PRODS_CACHE_KEY, listaProds);
        ajustarCarritoConStock(listaProds);
      }

      await persistirCategorias(nombresCats, listaProds);

      if (Array.isArray(data.top_vendidos_ids)) {
        await persistirTopIds(data.top_vendidos_ids);
      }

      setModoOffline(false);
    } catch (err) {
      console.error("Error al sincronizar POS:", err);
      const sinRed = typeof navigator !== "undefined" && !navigator.onLine;
      if (sinRed) setModoOffline(true);

      setPermitirEditarTotal(leerEditarTotalCache());
      setMostrarPrecioProducto(leerMostrarPrecioCache());

      const localProds = await consultarProductosOffline(
        busqueda,
        filtroCategoria,
      );
      if (localProds.length > 0) {
        setProductos(localProds);
      }
      const localCats = await leerDatoLocal<string[]>(CATS_CACHE_KEY);
      if (Array.isArray(localCats) && localCats.length > 0) {
        setCategorias(localCats);
      }
      const localImgs = await leerDatoLocal<Record<string, string>>(
        CAT_IMAGENES_CACHE_KEY,
      );
      if (localImgs && typeof localImgs === "object") {
        setImagenesCategoria(localImgs);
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
    const onConfigChange = (e: Event) => {
      const activo = Boolean(
        (e as CustomEvent<{ activo?: boolean }>).detail?.activo,
      );
      setPermitirEditarTotal(activo);
      if (!activo) {
        setMontoTotalEditadoInput("");
      }
    };
    const onMostrarPrecioChange = (e: Event) => {
      const mostrar = Boolean(
        (e as CustomEvent<{ mostrar?: boolean }>).detail?.mostrar,
      );
      setMostrarPrecioProducto(mostrar);
    };

    window.addEventListener("pos:sync-offline", onOnline);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("pos:config-editar-total", onConfigChange);
    window.addEventListener("pos:config-mostrar-precio", onMostrarPrecioChange);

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
                          categoria:
                            nuevo.categoria !== undefined
                              ? normalizarCategoria(nuevo.categoria)
                              : normalizarCategoria(p.categoria),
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
                    categoria: normalizarCategoria(nuevo.categoria),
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
            persistirCategorias(categorias, siguiente);
            ajustarCarritoConStock(siguiente);
            return siguiente;
          });
        },
      )
      .subscribe();

    const canalConfig = supabase
      .channel("pos-config-realtime")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "configuracion_pos",
          filter: `clave=eq.${CLAVE_EDITAR_TOTAL}`,
        },
        (payload) => {
          const nuevo = payload.new as { valor_bool?: boolean };
          if (typeof nuevo?.valor_bool === "boolean") {
            guardarEditarTotalCache(nuevo.valor_bool);
          }
        },
      )
      .subscribe();

    const canalPrecio = supabase
      .channel("pos-precio-realtime")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "configuracion_pos",
          filter: `clave=eq.${CLAVE_MOSTRAR_PRECIO}`,
        },
        (payload) => {
          const nuevo = payload.new as { valor_bool?: boolean };
          if (typeof nuevo?.valor_bool === "boolean") {
            guardarMostrarPrecioCache(nuevo.valor_bool);
          }
        },
      )
      .subscribe();

    return () => {
      window.removeEventListener("pos:sync-offline", onOnline);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("pos:config-editar-total", onConfigChange);
      window.removeEventListener(
        "pos:config-mostrar-precio",
        onMostrarPrecioChange,
      );
      supabase.removeChannel(canalStock);
      supabase.removeChannel(canalConfig);
      supabase.removeChannel(canalPrecio);
    };
  }, []);

  async function manejarBusqueda(valor: string) {
    setBusqueda(valor);
    if (modoOffline) {
      const locales = await consultarProductosOffline(valor, filtroCategoria);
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

    setCart((prev) => {
      const siguiente = prev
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
        .filter((item) => item.cantidad > 0);

      if (siguiente.length === 0) {
        setExpandirTicket(false);
        setMontoTotalEditadoInput("");
      }
      return siguiente;
    });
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
      reverseButtons: true,
      buttonsStyling: false,
      customClass: SWAL_PAYNO_CUSTOM_CLASS,
    });
    if (res.isConfirmed) {
      setCart([]);
      await persistirCarrito([]);
      setExpandirTicket(false);
      setMontoTotalEditadoInput("");
      toast.success("Ticket vaciado.");
    }
  }

  const finalizarVenta = async () => {
    if (!sesion?.id) {
      toast.warning("Debes abrir caja antes de registrar ventas.");
      return;
    }
    if (cart.length === 0 || procesando) return;

    if (
      permitirEditarTotal &&
      montoTotalEditadoInput.trim() !== "" &&
      (Number.isNaN(montoEditadoNum) || montoEditadoNum < 0)
    ) {
      toast.warning("Ingresa un monto total válido para cobrar.");
      return;
    }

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

    const etiquetaMetodo = obtenerEtiquetaMetodo(metodoPago).toUpperCase();

    setProcesando(true);
    const vendedorActualId = resolverVendedorId();
    const totalCobrado = totalFinal;
    const itemsCobrados = totalItems;
    const metodoCobrado = etiquetaMetodo;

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

      if (busqueda.trim() || filtroCategoria !== "Todas") {
        const filtradosLocales = await consultarProductosOffline(
          busqueda,
          filtroCategoria,
        );
        setProductos(filtradosLocales);
      }
    };

    try {
      if (!navigator.onLine) throw new Error("OFFLINE");

      const { data: venta, error: errVenta } = await supabase
        .from("ventas")
        .insert({
          sesion_caja_id: sesion.id,
          usuario_id: vendedorActualId,
          descuento: 0,
          total: totalCobrado,
          metodo_pago: metodoPago,
        })
        .select("id")
        .single();

      if (errVenta || !venta) {
        throw errVenta || new Error("VENTA_ERROR");
      }

      const [resDetalle, ...resStock] = await Promise.all([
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

      if (resDetalle.error) throw resDetalle.error;
      const errRpc = resStock.find((r) => r.error)?.error;
      if (errRpc) throw errRpc;

      sessionStorage.removeItem("caja_resumen_cache");
      sessionStorage.removeItem("stock_productos_cache");

      setCart([]);
      await persistirCarrito([]);
      setExpandirTicket(false);
      setMontoTotalEditadoInput("");
      setModoOffline(false);
      await sincronizarPos();

      const textoTotalEditado = tieneMontoEditado ? " · Total editado" : "";

      toast.success(
        `Venta registrada · ${itemsCobrados} ítem(s) · ${metodoCobrado}${textoTotalEditado}: S/ ${totalCobrado.toFixed(2)}`,
      );

      await Swal.fire({
        title: "Venta registrada",
        html: `<p class="text-xs text-slate-600">Método: <strong class="text-[#1c273a]">${metodoCobrado}</strong> · ${itemsCobrados} ítem(s)${
          tieneMontoEditado
            ? `<br/><span class="text-[#2f4364] font-medium">Monto total editado manualmente</span>`
            : ""
        }</p><p class="text-2xl font-bold text-emerald-600 mt-2">S/ ${totalCobrado.toFixed(2)}</p>`,
        icon: "success",
        timer: 1300,
        showConfirmButton: false,
        buttonsStyling: false,
        customClass: SWAL_PAYNO_CUSTOM_CLASS,
      });
    } catch (err) {
      console.error("Error al registrar venta:", err);
      const sinRed = typeof navigator !== "undefined" && !navigator.onLine;

      await encolarOperacionOffline({
        tipo: "INSERT_VENTA",
        payload: {
          sesion_caja_id: sesion.id,
          usuario_id: vendedorActualId,
          descuento: 0,
          total: totalCobrado,
          metodo_pago: metodoPago,
          detalles: detallesPayload,
          created_at: new Date().toISOString(),
        },
      });

      await descontarStockLocal();
      sessionStorage.removeItem("caja_resumen_cache");
      sessionStorage.removeItem("stock_productos_cache");

      setCart([]);
      await persistirCarrito([]);
      setExpandirTicket(false);
      setMontoTotalEditadoInput("");

      if (sinRed) {
        setModoOffline(true);
        toast.warning(
          `Venta guardada sin conexión (S/ ${totalCobrado.toFixed(2)}) · ${itemsCobrados} ítem(s). Se sincronizará al reconectar.`,
        );
      } else {
        const detalleErr =
          (err as { message?: string })?.message || "Revisa la consola";
        toast.error(
          `Error al guardar en Supabase (${detalleErr}). Se guardó en cola local para reintentar.`,
        );
      }
    } finally {
      setProcesando(false);
    }
  };

  const q = busqueda.trim();
  const hayFiltroActivo = Boolean(q) || filtroCategoria !== "Todas";

  const opcionesCategoria = (() => {
    const mapa = new Map<string, string>();
    mapa.set("general", "General");
    for (const c of categorias) {
      const limpio = (c ?? "").trim();
      if (limpio && !mapa.has(limpio.toLowerCase())) {
        mapa.set(limpio.toLowerCase(), limpio);
      }
    }
    for (const p of productos) {
      const catProd = normalizarCategoria(p.categoria);
      if (!mapa.has(catProd.toLowerCase())) {
        mapa.set(catProd.toLowerCase(), catProd);
      }
    }
    const ordenadas = Array.from(mapa.values()).sort((a, b) => {
      if (a === "General") return -1;
      if (b === "General") return 1;
      return a.localeCompare(b, "es", { sensitivity: "base" });
    });
    return ["Todas", ...ordenadas];
  })();

  const productosTop6 = (() => {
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

  const filtrados = !hayFiltroActivo
    ? productosTop6
    : productos.filter(
        (p) => coincideCategoria(p, filtroCategoria) && coincideBusqueda(p, q),
      );

  return (
    <div className={`space-y-5 ${cart.length > 0 ? "pb-24" : ""}`}>
      {/* Header limpio con chips tipo cápsula */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-medium text-slate-500">Punto de Venta</p>
          <h1 className="text-xl font-bold tracking-tight text-[#1c273a]">
            Nueva Venta
          </h1>
        </div>

        <div className="flex items-center gap-2">
          {puedeInstalar && (
            <button
              type="button"
              disabled={instalando}
              onClick={async () => {
                const resultado = await instalarApp();
                if (resultado === "accepted") {
                  toast.success("Instalando aplicación POS...");
                }
              }}
              className="px-3.5 py-1.5 rounded-full bg-[#1c273a] hover:bg-[#2f4364] text-white text-xs font-semibold inline-flex items-center gap-1.5 active:scale-95 transition shadow-2xs disabled:opacity-50"
              title="Instalar aplicación"
            >
              <Download className="w-3.5 h-3.5" strokeWidth={1.7} />
              <span>{instalando ? "Instalando..." : "Instalar App"}</span>
            </button>
          )}

          {modoOffline && (
            <span className="px-3 py-1.5 rounded-full bg-amber-50/90 border border-amber-200/80 text-xs font-semibold text-amber-700 flex items-center gap-1.5 shadow-2xs">
              <WifiOff className="w-3.5 h-3.5" strokeWidth={1.6} />
              Offline
            </span>
          )}

          <a
            href="/ventas"
            className="px-3.5 py-1.5 rounded-full bg-white/80 hover:bg-white border border-white text-xs font-semibold text-[#2f4364] flex items-center gap-1.5 active:scale-95 transition shadow-2xs"
            title="Ver ventas"
          >
            <ReceiptText className="w-5 h-5" strokeWidth={1.6} />
          </a>

          <a
            href="/gastos"
            className="px-3.5 py-1.5 rounded-full bg-white/80 hover:bg-white border border-white text-xs font-semibold text-[#2f4364] flex items-center gap-1.5 active:scale-95 transition shadow-2xs"
            title="Registrar gasto"
          >
            <Receipt className="w-5 h-5" strokeWidth={1.6} />
          </a>

          {!cargandoCaja && (
            <a
              href="/caja"
              title={sesion ? "Caja Abierta" : "Abrir Caja"}
              aria-label={sesion ? "Caja Abierta" : "Abrir Caja"}
              className={`px-3.5 py-1.5 rounded-full bg-white/85 border border-white text-xs font-semibold flex items-center gap-1.5 shadow-2xs ${
                sesion ? "text-emerald-700" : "text-amber-700"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  sesion ? "bg-emerald-500" : "bg-amber-500 animate-pulse"
                }`}
              />
              {sesion ? (
                <ShieldCheck className="w-5 h-5" strokeWidth={1.6} />
              ) : (
                <ShieldAlert className="w-5 h-5" strokeWidth={1.6} />
              )}
            </a>
          )}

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

      {!cargandoCaja && !sesion && (
        <div className="rounded-2xl p-3.5 border border-amber-200/80 bg-amber-50/85 backdrop-blur-md text-amber-800 text-xs font-medium flex items-center justify-between gap-3 shadow-2xs">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.6} />
            La caja está cerrada. Ábrela para continuar.
          </span>
          <a
            href="/caja"
            data-admin-only="true"
            className="px-3.5 py-1.5 rounded-full bg-[#1c273a] text-white font-semibold shrink-0"
          >
            Ir a Caja
          </a>
        </div>
      )}

      {/* Catálogo Táctil */}
      <div className="space-y-3.5 min-w-0">
        <div className="relative">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2"
            strokeWidth={1.6}
          />
          <input
            type="text"
            placeholder="Buscar producto o SKU..."
            value={busqueda}
            onChange={(e) => manejarBusqueda(e.target.value)}
            className="w-full pl-11 pr-4 py-3.5 rounded-full bg-white/85 backdrop-blur-md border border-white shadow-xs text-sm text-[#1c273a] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
          />
        </div>

        {/* Filtro por categoría con imagen_url o ícono de respaldo */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {opcionesCategoria.map((cat) => {
            const activa =
              filtroCategoria.toLowerCase() === cat.toLowerCase();
            const imgCat =
              imagenesCategoria[cat.trim().toLowerCase()] ?? null;

            return (
              <button
                key={cat}
                type="button"
                onClick={() => setFiltroCategoria(cat)}
                className={`min-w-19 px-3 py-2.5 rounded-3xl text-xs font-semibold shrink-0 transition active:scale-95 border inline-flex flex-col items-center justify-center gap-1 text-center ${
                  activa
                    ? "bg-[#1c273a] text-white border-[#1c273a] shadow-2xs"
                    : "bg-white/80 hover:bg-white text-slate-600 hover:text-[#1c273a] border-white"
                }`}
              >
                <VisualIconoCategoria
                  categoria={cat}
                  imagenUrl={imgCat}
                  className="w-5 h-5 shrink-0"
                />
                <span className="leading-tight truncate max-w-22">{cat}</span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-3.5 min-w-0">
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
                type="button"
                disabled={sinStock}
                onClick={() => agregarAlCarrito(prod)}
                className={`rounded-3xl p-2.5 bg-white/80 hover:bg-white/95 backdrop-blur-md border border-white/90 shadow-xs text-left flex flex-row items-center justify-between gap-3 transition relative min-w-0 overflow-hidden ${
                  sinStock
                    ? "opacity-55 cursor-not-allowed"
                    : "active:scale-[0.97]"
                }`}
              >
                {enCarrito > 0 && (
                  <span className="absolute top-2 left-2 w-5 h-5 rounded-full bg-[#1c273a] text-white text-[10px] font-bold flex items-center justify-center z-10 shadow-xs">
                    {enCarrito}
                  </span>
                )}

                {prod.imagen_url ? (
                  <img
                    src={prod.imagen_url}
                    alt={prod.nombre}
                    loading="lazy"
                    decoding="async"
                    className="w-12 h-12 object-cover rounded-2xl bg-slate-100 shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-2xl bg-slate-100/80 flex items-center justify-center text-slate-400 shrink-0">
                    <ImageIcon
                      className="w-5 h-5 opacity-60"
                      strokeWidth={1.5}
                    />
                  </div>
                )}

                <div className="flex-1 min-w-0">
                  <span
                    style={{
                      display: "-webkit-box",
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden",
                    }}
                    className="text-base font-semibold text-[#1c273a] leading-snug"
                  >
                    {prod.nombre}
                  </span>
                  <div className="flex items-center gap-2 mt-0.5 min-w-0">
                    <span className="text-[10px] font-medium text-[#2f4364] bg-indigo-50/90 px-2 py-0.5 rounded-full shrink-0">
                      {normalizarCategoria(prod.categoria)}
                    </span>
                    {prod.sku && (
                      <span className="text-[10px] font-medium text-slate-400 tracking-wide truncate">
                        {prod.sku}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-col items-end justify-center gap-1 shrink-0 text-right">
                  {mostrarPrecioProducto ? (
                    <span className="text-base font-bold text-[#1c273a] whitespace-nowrap">
                      S/ {Number(prod.precio_venta).toFixed(2)}
                    </span>
                  ) : (
                    <span className="text-[11px] font-medium text-slate-400 whitespace-nowrap">
                      Oculto
                    </span>
                  )}
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${
                      sinStock
                        ? "bg-rose-50 text-rose-700"
                        : stockRestante <= 5
                          ? "bg-amber-50 text-amber-700"
                          : "bg-slate-100/90 text-slate-600 "
                    }`}
                  >
                    {sinStock ? "Agotado" : stockRestante}
                  </span>
                </div>
              </button>
            );
          })}

          {filtrados.length === 0 && (
            <div className="col-span-full rounded-[28px] bg-white/75 backdrop-blur-md border border-white p-8 text-center text-slate-400 text-sm">
              {q || filtroCategoria !== "Todas"
                ? "No se encontraron productos para el filtro seleccionado."
                : "No hay productos disponibles para mostrar."}
            </div>
          )}
        </div>
      </div>

      {/* Ticket compacto por defecto; despliega productos, métodos de pago y total editable al tocarlo */}
      {cart.length > 0 && (
        <div className="fixed bottom-3 left-3 right-3 sm:left-auto sm:right-5 sm:bottom-5 sm:w-108 z-40 rounded-[28px] bg-white/95 backdrop-blur-xl border border-white shadow-xl p-3.5 space-y-3">
          {/* Cabecera compacta: siempre visible */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => setExpandirTicket((prev) => !prev)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setExpandirTicket((prev) => !prev);
              }
            }}
            className="flex items-center justify-between gap-2.5 cursor-pointer select-none"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-white border border-slate-200/70 text-[#2f4364] flex items-center justify-center shadow-2xs shrink-0">
                <ShoppingCart className="w-4 h-4" strokeWidth={1.6} />
              </div>
              <div className="min-w-0">
                <h2 className="font-bold text-xl text-[#1c273a] truncate">
                  Ticket Actual
                </h2>
                <p className="text-xs font-medium text-slate-500 truncate">
                  {totalItems} ítem(s) · {obtenerEtiquetaMetodo(metodoPago)} · S/{" "}
                  {totalFinal.toFixed(2)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {expandirTicket && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    vaciarTicket();
                  }}
                  className="w-8 h-8 rounded-full bg-white text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center transition border border-slate-200/60"
                  title="Vaciar ticket"
                >
                  <Trash2 className="w-4 h-4" strokeWidth={1.6} />
                </button>
              )}

              <button
                type="button"
                disabled={procesando || !sesion?.id}
                onClick={(e) => {
                  e.stopPropagation();
                  finalizarVenta();
                }}
                className="payno-btn-primary px-4 py-2 rounded-full font-semibold text-xs inline-flex items-center gap-1.5 active:scale-95 transition disabled:opacity-40"
              >
                <CheckCircle2 className="w-4 h-4" strokeWidth={1.6} />
                <span>{procesando ? "Cobrando..." : "Cobrar"}</span>
              </button>
            </div>
          </div>

          {/* Todo lo desplegable: productos + métodos de pago + total editable */}
          {expandirTicket && (
            <div className="space-y-3 border-t border-slate-200/60 pt-2">
              <div className="divide-y divide-slate-200/50 max-h-36 overflow-y-auto pr-1">
                {cart.map((item) => (
                  <div
                    key={item.id}
                    className="py-1.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-base text-[#1c273a] truncate">
                        {item.nombre}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        S/ {(Number(item.precio_venta) * item.cantidad).toFixed(2)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 bg-white rounded-full p-1 border border-slate-200/70 shadow-2xs shrink-0">
                      <button
                        type="button"
                        onClick={() => cambiarCantidad(item.id, -1)}
                        className="w-6 h-6 rounded-full flex items-center justify-center text-slate-600 hover:bg-slate-100 active:scale-90 transition"
                      >
                        <Minus className="w-3.5 h-3.5" strokeWidth={1.6} />
                      </button>
                      <span className="w-5 text-center font-bold text-xs text-[#1c273a]">
                        {item.cantidad}
                      </span>
                      <button
                        type="button"
                        onClick={() => cambiarCantidad(item.id, 1)}
                        className="w-6 h-6 rounded-full flex items-center justify-center text-slate-600 hover:bg-slate-100 active:scale-90 transition"
                      >
                        <Plus className="w-3.5 h-3.5" strokeWidth={1.6} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar pt-1 border-t border-slate-200/50">
                {METODOS_PAGO.map((m) => {
                  const activo = metodoPago === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMetodoPago(m.id)}
                      className={`px-2.5 py-2.5 rounded-full border flex items-center gap-1.5 shrink-0 text-xs transition ${
                        activo
                          ? "bg-[#1c273a] text-white border-[#1c273a] font-semibold shadow-2xs"
                          : "bg-white text-slate-600 border-slate-200/80 hover:bg-slate-50 font-medium"
                      }`}
                    >
                      <IconoMetodoPago metodo={m.id} className="w-8 h-8" />
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200/60">
                <div className="min-w-0">
                  <span className="block text-[11px] font-medium text-slate-500">
                    Total a cobrar
                  </span>
                  {tieneMontoEditado && (
                    <span className="text-[10px] text-slate-400 line-through">
                      Subtotal: S/ {subtotal.toFixed(2)}
                    </span>
                  )}
                </div>

                {permitirEditarTotal ? (
                  <div className="flex items-baseline gap-1 rounded-2xl bg-white px-3 py-1.5 border border-[#3B5277]/40 focus-within:ring-2 focus-within:ring-[#3B5277]/30 w-36">
                    <span className="text-xs font-semibold text-slate-400">
                      S/
                    </span>
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label="Monto total editable"
                      placeholder={subtotal.toFixed(2)}
                      value={montoTotalEditadoInput}
                      onChange={(e) => {
                        const val = e.target.value.replace(/[^0-9.,]/g, "");
                        setMontoTotalEditadoInput(val);
                      }}
                      onBlur={() => {
                        const parsed = parsearMontoDecimal(
                          montoTotalEditadoInput,
                        );
                        if (!Number.isNaN(parsed) && parsed >= 0) {
                          setMontoTotalEditadoInput(parsed.toFixed(2));
                        }
                      }}
                      className="w-full bg-transparent text-lg font-bold text-right text-[#1c273a] focus:outline-none"
                    />
                  </div>
                ) : (
                  <span className="text-2xl font-bold tracking-tight text-[#1c273a]">
                    S/ {totalFinal.toFixed(2)}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}