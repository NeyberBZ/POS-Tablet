import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { subirFotoProducto } from "../lib/upload";
import { cerrarSesion } from "../lib/auth";
import { toast } from "sonner";
import {
  Camera,
  PackagePlus,
  ArrowDownCircle,
  Plus,
  Image as ImageIcon,
  LogOut,
  Tag,
} from "lucide-react";

interface Producto {
  id: string;
  sku?: string | null;
  nombre: string;
  categoria: string;
  precio_venta: number;
  costo: number;
  stock_actual: number;
  stock_minimo: number;
  imagen_url?: string | null;
}

interface Categoria {
  id: string;
  nombre: string;
}

const ALMACEN_CACHE_KEY = "almacen_productos_cache";
const POS_CACHE_KEY = "pos_productos_cache";
const STOCK_CACHE_KEY = "stock_productos_cache";

export default function AlmacenView() {
  const [productos, setProductos] = useState<Producto[]>(() => {
    try {
      const raw = sessionStorage.getItem(ALMACEN_CACHE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [categorias, setCategorias] = useState<Categoria[]>([
    { id: "general", nombre: "General" },
  ]);

  const [filtroCategoria, setFiltroCategoria] = useState<string>("Todas");
  const [mostrarForm, setMostrarForm] = useState(false);

  // Estado nuevo producto
  const [sku, setSku] = useState("");
  const [nombre, setNombre] = useState("");
  const [categoria, setCategoria] = useState("General");
  const [precioVenta, setPrecioVenta] = useState("");
  const [costo, setCosto] = useState("");
  const [stockInicial, setStockInicial] = useState("0");
  const [stockMinimo, setStockMinimo] = useState("5");
  const [archivoFoto, setArchivoFoto] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [subiendo, setSubiendo] = useState(false);

  // Estado entrada rápida
  const [prodEntrada, setProdEntrada] = useState<Producto | null>(null);
  const [cantEntrada, setCantEntrada] = useState("");
  const [motivo, setMotivo] = useState("Compra de mercadería");
  const [guardandoEntrada, setGuardandoEntrada] = useState(false);

  useEffect(() => {
    cargarProductos();
    cargarCategorias();
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  async function cargarCategorias() {
    try {
      const { data, error } = await supabase
        .from("categorias")
        .select("id, nombre")
        .eq("activa", true)
        .order("nombre");

      if (error || !Array.isArray(data) || data.length === 0) return;

      const tieneGeneral = data.some(
        (c) => c.nombre.trim().toLowerCase() === "general",
      );
      const lista = tieneGeneral
        ? data
        : [{ id: "general", nombre: "General" }, ...data];

      setCategorias(lista);
    } catch {
      // Mantiene "General" si falla la consulta
    }
  }

  async function cargarProductos() {
    const { data } = await supabase
      .from("productos")
      .select(
        "id, sku, nombre, categoria, precio_venta, costo, stock_actual, stock_minimo, imagen_url",
      )
      .eq("activo", true)
      .order("nombre");

    if (data) {
      setProductos(data);
      sessionStorage.setItem(ALMACEN_CACHE_KEY, JSON.stringify(data));
    }
  }

  function limpiarFormulario() {
    setSku("");
    setNombre("");
    setCategoria("General");
    setPrecioVenta("");
    setCosto("");
    setStockInicial("0");
    setStockMinimo("5");
    setArchivoFoto(null);
    setPreviewUrl(null);
    setMostrarForm(false);
  }

  async function crearProducto(e: React.FormEvent) {
    e.preventDefault();
    if (!nombre.trim() || !precioVenta || subiendo) return;

    setSubiendo(true);
    try {
      let imagenUrl: string | null = null;
      if (archivoFoto) {
        imagenUrl = await subirFotoProducto(archivoFoto);
      }

      const skuLimpio = sku.trim() || null;
      const categoriaFinal = categoria.trim() || "General";

      const { data: nuevo, error } = await supabase
        .from("productos")
        .insert({
          sku: skuLimpio,
          nombre: nombre.trim(),
          categoria: categoriaFinal,
          precio_venta: parseFloat(precioVenta),
          costo: parseFloat(costo) || 0,
          stock_actual: parseInt(stockInicial, 10) || 0,
          stock_minimo: parseInt(stockMinimo, 10) || 5,
          imagen_url: imagenUrl,
        })
        .select(
          "id, sku, nombre, categoria, precio_venta, costo, stock_actual, stock_minimo, imagen_url",
        )
        .single();

      if (error) throw error;

      if (nuevo) {
        const actualizados = [...productos, nuevo].sort((a, b) =>
          a.nombre.localeCompare(b.nombre),
        );
        setProductos(actualizados);
        sessionStorage.setItem(ALMACEN_CACHE_KEY, JSON.stringify(actualizados));
      }

      sessionStorage.removeItem(POS_CACHE_KEY);
      sessionStorage.removeItem(STOCK_CACHE_KEY);
      limpiarFormulario();
      toast.success(`Producto agregado en categoría "${categoriaFinal}".`);
    } catch (err) {
      console.error(err);
      toast.error(
        "Error al guardar el producto. Revisa tu conexión o permisos.",
      );
    } finally {
      setSubiendo(false);
    }
  }

  async function registrarEntrada(e: React.FormEvent) {
    e.preventDefault();
    if (!prodEntrada || !cantEntrada || guardandoEntrada) return;
    const cantidad = parseInt(cantEntrada, 10);
    if (isNaN(cantidad) || cantidad <= 0) return;

    setGuardandoEntrada(true);
    try {
      const { data: nuevoStock, error } = await supabase.rpc(
        "registrar_entrada_almacen",
        {
          p_producto_id: prodEntrada.id,
          p_cantidad: cantidad,
          p_motivo: motivo.trim() || "Compra de mercadería",
        },
      );

      if (error) throw error;

      const actualizados = productos.map((p) =>
        p.id === prodEntrada.id
          ? {
              ...p,
              stock_actual:
                typeof nuevoStock === "number"
                  ? nuevoStock
                  : p.stock_actual + cantidad,
            }
          : p,
      );

      setProductos(actualizados);
      sessionStorage.setItem(ALMACEN_CACHE_KEY, JSON.stringify(actualizados));
      sessionStorage.removeItem(POS_CACHE_KEY);
      sessionStorage.removeItem(STOCK_CACHE_KEY);

      setProdEntrada(null);
      setCantEntrada("");
      toast.success("Ingreso de mercadería registrado.");
    } catch (err) {
      console.error(err);
      toast.error("Error al registrar el ingreso de mercadería.");
    } finally {
      setGuardandoEntrada(false);
    }
  }

  const opcionesFiltro = (() => {
    const vistos = new Set<string>(["todas"]);
    const lista: string[] = ["Todas"];

    for (const cat of categorias) {
      const limpio = cat.nombre.trim();
      const clave = limpio.toLowerCase();
      if (limpio && !vistos.has(clave)) {
        vistos.add(clave);
        lista.push(limpio);
      }
    }

    for (const prod of productos) {
      const limpio = (prod.categoria || "General").trim();
      const clave = limpio.toLowerCase();
      if (limpio && !vistos.has(clave)) {
        vistos.add(clave);
        lista.push(limpio);
      }
    }

    return lista;
  })();

  const productosFiltrados =
    filtroCategoria === "Todas"
      ? productos
      : productos.filter(
          (p) =>
            (p.categoria || "General").trim().toLowerCase() ===
            filtroCategoria.trim().toLowerCase(),
        );

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {/* Header estilo Payno */}
      <div className="flex flex-wrap justify-between items-center gap-2">
        <div>
          <p className="text-xs text-slate-500">Catálogo</p>
          <h1 className="text-xl font-bold text-[#1c273a]">Almacén</h1>
        </div>

        <div className="flex items-center gap-2">
          <a
            href="/categorias"
            className="payno-card px-3.5 py-2.5 rounded-full font-semibold text-xs text-[#2f4364] flex items-center gap-1.5 hover:bg-white/90 active:scale-95 transition"
          >
            <Tag className="w-3.5 h-3.5" strokeWidth={1.6} />
            <span>Categorías</span>
          </a>

          <button
            type="button"
            onClick={() => setMostrarForm(!mostrarForm)}
            className="payno-btn-primary px-4 py-2.5 rounded-full font-semibold text-xs flex items-center gap-1.5 active:scale-95 transition"
          >
            <Plus className="w-4 h-4" />
            Nuevo Producto
          </button>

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

      {/* Filtro por categoría */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {opcionesFiltro.map((catNombre) => {
          const activa =
            filtroCategoria.trim().toLowerCase() ===
            catNombre.trim().toLowerCase();
          return (
            <button
              key={catNombre}
              type="button"
              onClick={() => setFiltroCategoria(catNombre)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition ${
                activa
                  ? "payno-btn-primary"
                  : "payno-card text-slate-600 hover:text-[#1c273a]"
              }`}
            >
              {catNombre}
            </button>
          );
        })}
      </div>

      {/* Formulario Nuevo Producto */}
      {mostrarForm && (
        <form
          onSubmit={crearProducto}
          className="payno-card rounded-[28px] p-5 space-y-4"
        >
          <h2 className="font-bold text-sm text-[#1c273a] flex items-center gap-2">
            <PackagePlus className="w-5 h-5 text-[#2f4364]" />
            Registrar Producto
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              placeholder="SKU / Código (ej. BEB-001)"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              className="p-3 bg-white/85 border border-white rounded-2xl text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
            <input
              type="text"
              placeholder="Nombre del producto *"
              required
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              className="p-3 bg-white/85 border border-white rounded-2xl text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
            <select
              aria-label="Categoría"
              value={categoria}
              onChange={(e) => setCategoria(e.target.value)}
              className="p-3 bg-white/85 border border-white rounded-2xl text-sm font-medium text-[#1c273a] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            >
              {categorias.map((cat) => (
                <option key={cat.id} value={cat.nombre}>
                  {cat.nombre}
                </option>
              ))}
            </select>
            <input
              type="number"
              step="0.01"
              min="0"
              placeholder="Precio de Venta (S/) *"
              required
              value={precioVenta}
              onChange={(e) => setPrecioVenta(e.target.value)}
              className="p-3 bg-white/85 border border-white rounded-2xl text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
            <input
              type="number"
              step="0.01"
              min="0"
              placeholder="Costo unitario (S/)"
              value={costo}
              onChange={(e) => setCosto(e.target.value)}
              className="p-3 bg-white/85 border border-white rounded-2xl text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
            <input
              type="number"
              min="0"
              placeholder="Stock inicial"
              value={stockInicial}
              onChange={(e) => setStockInicial(e.target.value)}
              className="p-3 bg-white/85 border border-white rounded-2xl text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
            <input
              type="number"
              min="0"
              placeholder="Stock mínimo (alerta)"
              value={stockMinimo}
              onChange={(e) => setStockMinimo(e.target.value)}
              className="p-3 bg-white/85 border border-white rounded-2xl text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
          </div>

          <div className="flex items-center gap-3 pt-1">
            <label className="cursor-pointer px-4 py-2.5 bg-white/90 hover:bg-white border border-slate-200/70 rounded-full text-xs font-semibold text-[#1c273a] shadow-sm transition">
              <span className="inline-flex items-center gap-2">
                <Camera className="w-4 h-4 text-[#2f4364]" strokeWidth={1.5} />
                Subir / Tomar Foto
              </span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setArchivoFoto(file);
                    setPreviewUrl(URL.createObjectURL(file));
                  }
                }}
              />
            </label>
            {previewUrl && (
              <img
                src={previewUrl}
                alt="Vista previa"
                className="w-12 h-12 rounded-2xl object-cover border border-white shadow-sm"
              />
            )}
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="submit"
              disabled={subiendo}
              className="payno-btn-primary flex-1 py-3 rounded-full font-semibold text-sm active:scale-[0.98] transition disabled:opacity-50"
            >
              {subiendo ? "Guardando..." : "Guardar Producto"}
            </button>
            <button
              type="button"
              disabled={subiendo}
              onClick={limpiarFormulario}
              className="px-5 py-3 bg-white/80 text-slate-600 font-semibold text-sm rounded-full border border-slate-200/60"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}

      {/* Panel Entrada de Mercadería */}
      {prodEntrada && (
        <form
          onSubmit={registrarEntrada}
          className="payno-card rounded-[28px] p-5 border-[#2f4364]/20 bg-blue-50/50 space-y-3"
        >
          <div className="flex justify-between items-center">
            <h3 className="font-bold text-sm text-[#1c273a]">
              Ingreso: {prodEntrada.nombre}
            </h3>
            <span className="px-2.5 py-1 rounded-full bg-white/80 text-[11px] font-semibold text-[#2f4364]">
              Stock actual: {prodEntrada.stock_actual}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="number"
              min="1"
              required
              placeholder="Cantidad que ingresa"
              value={cantEntrada}
              onChange={(e) => setCantEntrada(e.target.value)}
              className="p-3 bg-white/90 border border-white rounded-2xl text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
            <input
              type="text"
              placeholder="Motivo (ej. Compra proveedor)"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              className="p-3 bg-white/90 border border-white rounded-2xl text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={guardandoEntrada}
              className="payno-btn-primary flex-1 py-2.5 rounded-full font-semibold text-sm disabled:opacity-50"
            >
              {guardandoEntrada ? "Sumando..." : "Sumar Stock"}
            </button>
            <button
              type="button"
              onClick={() => setProdEntrada(null)}
              className="px-5 py-2.5 bg-white/80 text-slate-600 font-semibold text-sm rounded-full border border-slate-200/60"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}

      {/* Lista de Productos */}
      <div className="payno-card rounded-[26px] divide-y divide-slate-200/50 overflow-hidden">
        {productosFiltrados.map((prod) => (
          <div
            key={prod.id}
            className="p-4 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              {prod.imagen_url ? (
                <img
                  src={prod.imagen_url}
                  alt={prod.nombre}
                  loading="lazy"
                  decoding="async"
                  className="w-12 h-12 rounded-2xl object-cover bg-slate-100 shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded-2xl bg-white/90 border border-slate-200/60 flex items-center justify-center text-slate-400 shrink-0">
                  <ImageIcon className="w-5 h-5" />
                </div>
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="font-semibold text-sm text-[#1c273a] truncate">
                    {prod.nombre}
                  </p>
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 text-[10px] font-semibold text-[#2f4364] shrink-0">
                    {prod.categoria || "General"}
                  </span>
                  {prod.sku && (
                    <span className="px-2 py-0.5 rounded-full bg-white/80 border border-slate-200/70 text-[10px] font-semibold text-slate-500 shrink-0">
                      {prod.sku}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  <strong className="text-[#2f4364]">
                    S/ {Number(prod.precio_venta).toFixed(2)}
                  </strong>{" "}
                  · Costo: S/ {Number(prod.costo).toFixed(2)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <div className="text-right">
                <span className="block text-[10px] text-slate-400 uppercase font-medium">
                  Stock
                </span>
                <span className="font-bold text-base text-[#1c273a]">
                  {prod.stock_actual}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setProdEntrada(prod)}
                className="w-10 h-10 rounded-full bg-white/90 border border-slate-200/70 text-[#2f4364] flex items-center justify-center active:scale-95 transition shadow-sm"
                title="Ingresar mercadería"
              >
                <ArrowDownCircle className="w-5 h-5" />
              </button>
            </div>
          </div>
        ))}
        {productosFiltrados.length === 0 && (
          <p className="p-8 text-center text-slate-400 text-sm">
            {filtroCategoria === "Todas"
              ? "No hay productos registrados."
              : `No hay productos en la categoría "${filtroCategoria}".`}
          </p>
        )}
      </div>
    </div>
  );
}
