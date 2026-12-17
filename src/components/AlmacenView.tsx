import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { subirFotoProducto } from "../lib/upload";
import { cerrarSesion } from "../lib/auth";
import { guardarDatoLocal, leerDatoLocal } from "../lib/offlineDb";
import { VisualIconoCategoria } from "../lib/iconoCategoriaMedia";
import { toast } from "sonner";
import Swal from "sweetalert2";
import "sweetalert2/dist/sweetalert2.min.css";
import {
  Camera,
  PackagePlus,
  ArrowDownCircle,
  Plus,
  Image as ImageIcon,
  LogOut,
  Tag,
  Pencil,
  Trash2,
  X,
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
  imagen_url?: string | null;
}

const ALMACEN_CACHE_KEY = "almacen_productos_cache";
const ALMACEN_CAT_IMGS_CACHE_KEY = "almacen_categorias_imagenes_cache";
const POS_CACHE_KEY = "pos_productos_cache";
const POS_CATS_CACHE_KEY = "pos_categorias_cache";
const POS_CAT_IMGS_CACHE_KEY = "pos_categorias_imagenes_cache";
const STOCK_CACHE_KEY = "stock_productos_cache";

const SWAL_ALMACEN_CUSTOM_CLASS = {
  container: "z-[9999]",
  popup:
    "rounded-[28px] bg-white/95 backdrop-blur-md border border-white shadow-xl p-6 max-w-sm w-full text-[#1c273a]",
  title: "text-base font-bold text-[#1c273a] p-0",
  htmlContainer: "m-0 mt-2 p-0 text-xs text-slate-600",
  actions: "flex items-center justify-end gap-2 mt-5 w-full",
  confirmButton:
    "px-4 py-2.5 rounded-full bg-red-600 hover:bg-red-700 text-white text-xs font-semibold transition active:scale-95 cursor-pointer",
  cancelButton:
    "px-4 py-2.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition active:scale-95 cursor-pointer",
};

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
    { id: "general", nombre: "General", imagen_url: null },
  ]);

  const [imagenesCategoria, setImagenesCategoria] = useState<
    Record<string, string>
  >(() => {
    try {
      const raw =
        sessionStorage.getItem(ALMACEN_CAT_IMGS_CACHE_KEY) ||
        sessionStorage.getItem(POS_CAT_IMGS_CACHE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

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

  // Estado editar producto (modal)
  const [prodEditando, setProdEditando] = useState<Producto | null>(null);
  const [editSku, setEditSku] = useState("");
  const [editNombre, setEditNombre] = useState("");
  const [editCategoria, setEditCategoria] = useState("General");
  const [editPrecioVenta, setEditPrecioVenta] = useState("");
  const [editCosto, setEditCosto] = useState("");
  const [editStockMinimo, setEditStockMinimo] = useState("5");
  const [editArchivoFoto, setEditArchivoFoto] = useState<File | null>(null);
  const [editPreviewUrl, setEditPreviewUrl] = useState<string | null>(null);
  const [guardandoEdicion, setGuardandoEdicion] = useState(false);
  const [eliminandoId, setEliminandoId] = useState<string | null>(null);

  // Estado entrada rápida (modal)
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

  useEffect(() => {
    return () => {
      if (editPreviewUrl) URL.revokeObjectURL(editPreviewUrl);
    };
  }, [editPreviewUrl]);

  useEffect(() => {
    if (!prodEditando && !prodEntrada) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (prodEditando && !guardandoEdicion) {
          cancelarEdicion();
        }
        if (prodEntrada && !guardandoEntrada) {
          cerrarModalEntrada();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [prodEditando, prodEntrada, guardandoEdicion, guardandoEntrada]);

  function actualizarPreviewNuevo(file: File | null) {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setArchivoFoto(file);
    setPreviewUrl(file ? URL.createObjectURL(file) : null);
  }

  function actualizarPreviewEdicion(file: File | null) {
    if (editPreviewUrl) URL.revokeObjectURL(editPreviewUrl);
    setEditArchivoFoto(file);
    setEditPreviewUrl(file ? URL.createObjectURL(file) : null);
  }

  async function persistirLista(lista: Producto[]) {
    setProductos(lista);
    try {
      sessionStorage.setItem(ALMACEN_CACHE_KEY, JSON.stringify(lista));
      sessionStorage.removeItem(POS_CACHE_KEY);
      sessionStorage.removeItem(POS_CATS_CACHE_KEY);
      sessionStorage.removeItem(STOCK_CACHE_KEY);
    } catch {}
    await guardarDatoLocal(POS_CACHE_KEY, lista);
  }

  async function cargarCategorias() {
    try {
      const { data, error } = await supabase
        .from("categorias")
        .select("id, nombre, imagen_url")
        .eq("activa", true)
        .order("nombre");

      if (error || !Array.isArray(data) || data.length === 0) {
        const localImgs = await leerDatoLocal<Record<string, string>>(
          POS_CAT_IMGS_CACHE_KEY,
        );
        if (localImgs && typeof localImgs === "object") {
          setImagenesCategoria(localImgs);
        }
        return;
      }

      const tieneGeneral = data.some(
        (c) => c.nombre.trim().toLowerCase() === "general",
      );
      const lista: Categoria[] = tieneGeneral
        ? data
        : [{ id: "general", nombre: "General", imagen_url: null }, ...data];

      setCategorias(lista);

      const mapaImgs: Record<string, string> = {};
      for (const item of lista) {
        const key = item.nombre.trim().toLowerCase();
        const img = (item.imagen_url ?? "").trim();
        if (key && img) {
          mapaImgs[key] = img;
        }
      }

      setImagenesCategoria(mapaImgs);
      try {
        sessionStorage.setItem(
          ALMACEN_CAT_IMGS_CACHE_KEY,
          JSON.stringify(mapaImgs),
        );
        sessionStorage.setItem(
          POS_CAT_IMGS_CACHE_KEY,
          JSON.stringify(mapaImgs),
        );
      } catch {}
      await guardarDatoLocal(POS_CAT_IMGS_CACHE_KEY, mapaImgs);
    } catch {
      const localImgs = await leerDatoLocal<Record<string, string>>(
        POS_CAT_IMGS_CACHE_KEY,
      );
      if (localImgs && typeof localImgs === "object") {
        setImagenesCategoria(localImgs);
      }
    }
  }

  async function cargarProductos() {
    const { data, error } = await supabase
      .from("productos")
      .select(
        "id, sku, nombre, categoria, precio_venta, costo, stock_actual, stock_minimo, imagen_url",
      )
      .eq("activo", true)
      .order("nombre");

    if (!error && data) {
      setProductos(data);
      try {
        sessionStorage.setItem(ALMACEN_CACHE_KEY, JSON.stringify(data));
      } catch {}
    }
  }

  function limpiarFormulario() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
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

  function iniciarEdicion(prod: Producto) {
    if (editPreviewUrl) URL.revokeObjectURL(editPreviewUrl);
    setProdEntrada(null);
    setMostrarForm(false);
    setProdEditando(prod);
    setEditSku(prod.sku ?? "");
    setEditNombre(prod.nombre);
    setEditCategoria(prod.categoria || "General");
    setEditPrecioVenta(String(prod.precio_venta ?? ""));
    setEditCosto(String(prod.costo ?? "0"));
    setEditStockMinimo(String(prod.stock_minimo ?? "5"));
    setEditArchivoFoto(null);
    setEditPreviewUrl(null);
  }

  function cancelarEdicion() {
    if (editPreviewUrl) URL.revokeObjectURL(editPreviewUrl);
    setProdEditando(null);
    setEditArchivoFoto(null);
    setEditPreviewUrl(null);
  }

  function abrirModalEntrada(prod: Producto) {
    cancelarEdicion();
    setMostrarForm(false);
    setProdEntrada(prod);
    setCantEntrada("");
    setMotivo("Compra de mercadería");
  }

  function cerrarModalEntrada() {
    setProdEntrada(null);
    setCantEntrada("");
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
        await persistirLista(actualizados);
      } else {
        await cargarProductos();
      }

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

  async function actualizarProducto(e: React.FormEvent) {
    e.preventDefault();
    if (
      !prodEditando ||
      !editNombre.trim() ||
      !editPrecioVenta ||
      guardandoEdicion
    ) {
      return;
    }

    setGuardandoEdicion(true);
    try {
      let imagenFinal = prodEditando.imagen_url ?? null;
      if (editArchivoFoto) {
        imagenFinal = await subirFotoProducto(editArchivoFoto);
      }

      const skuLimpio = editSku.trim() || null;
      const categoriaFinal = editCategoria.trim() || "General";
      const precioNum = parseFloat(editPrecioVenta);
      const costoNum = parseFloat(editCosto) || 0;
      const minimoNum = parseInt(editStockMinimo, 10) || 5;

      const { error } = await supabase
        .from("productos")
        .update({
          sku: skuLimpio,
          nombre: editNombre.trim(),
          categoria: categoriaFinal,
          precio_venta: precioNum,
          costo: costoNum,
          stock_minimo: minimoNum,
          imagen_url: imagenFinal,
        })
        .eq("id", prodEditando.id);

      if (error) throw error;

      const actualizados = productos
        .map((p) =>
          p.id === prodEditando.id
            ? {
                ...p,
                sku: skuLimpio,
                nombre: editNombre.trim(),
                categoria: categoriaFinal,
                precio_venta: precioNum,
                costo: costoNum,
                stock_minimo: minimoNum,
                imagen_url: imagenFinal,
              }
            : p,
        )
        .sort((a, b) => a.nombre.localeCompare(b.nombre));

      await persistirLista(actualizados);
      cancelarEdicion();
      toast.success("Producto actualizado.");
    } catch (err) {
      console.error(err);
      toast.error("No se pudo actualizar el producto.");
    } finally {
      setGuardandoEdicion(false);
    }
  }

  async function eliminarProducto(prod: Producto) {
    if (eliminandoId) return;

    const res = await Swal.fire({
      title: "¿Eliminar producto?",
      html: `<p class="text-xs text-slate-600 leading-relaxed">Se quitará <strong class="text-[#1c273a]">${prod.nombre}</strong> del catálogo activo.</p>`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Sí, eliminar",
      cancelButtonText: "Cancelar",
      reverseButtons: true,
      buttonsStyling: false,
      customClass: SWAL_ALMACEN_CUSTOM_CLASS,
    });

    if (!res.isConfirmed) return;

    setEliminandoId(prod.id);
    try {
      const { error } = await supabase
        .from("productos")
        .update({ activo: false })
        .eq("id", prod.id);

      if (error) throw error;

      const actualizados = productos.filter((p) => p.id !== prod.id);
      await persistirLista(actualizados);
      if (prodEditando?.id === prod.id) cancelarEdicion();
      if (prodEntrada?.id === prod.id) cerrarModalEntrada();
      toast.success("Producto eliminado.");
    } catch (err) {
      console.error(err);
      toast.error("No se pudo eliminar el producto.");
    } finally {
      setEliminandoId(null);
    }
  }

  async function registrarEntrada(e: React.FormEvent) {
    e.preventDefault();
    if (!prodEntrada || guardandoEntrada) return;

    const cantidad = parseInt(cantEntrada, 10);
    if (isNaN(cantidad) || cantidad <= 0) {
      toast.warning("Ingresa una cantidad válida mayor a 0.");
      return;
    }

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

      await persistirLista(actualizados);
      cerrarModalEntrada();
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
            onClick={() => {
              cancelarEdicion();
              cerrarModalEntrada();
              setMostrarForm(!mostrarForm);
            }}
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

      {/* Filtro horizontal por categoría: ícono arriba y nombre abajo */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {opcionesFiltro.map((catNombre) => {
          const activa =
            filtroCategoria.trim().toLowerCase() ===
            catNombre.trim().toLowerCase();
          const imgCat =
            imagenesCategoria[catNombre.trim().toLowerCase()] ?? null;

          return (
            <button
              key={catNombre}
              type="button"
              onClick={() => setFiltroCategoria(catNombre)}
              className={`min-w-[4.75rem] px-3 py-2.5 rounded-3xl text-xs font-semibold shrink-0 transition active:scale-95 border inline-flex flex-col items-center justify-center gap-1 text-center ${
                activa
                  ? "bg-[#1c273a] text-white border-[#1c273a] shadow-2xs"
                  : "bg-white/80 hover:bg-white text-slate-600 hover:text-[#1c273a] border-white"
              }`}
            >
              <VisualIconoCategoria
                categoria={catNombre}
                imagenUrl={imgCat}
                className="w-5 h-5 shrink-0"
              />
              <span className="leading-tight truncate max-w-[5.5rem]">
                {catNombre}
              </span>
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
                  const file = e.target.files?.[0] ?? null;
                  actualizarPreviewNuevo(file);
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

      {/* Modal Editar Producto */}
      {prodEditando && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => {
            if (!guardandoEdicion) cancelarEdicion();
          }}
        >
          <form
            onSubmit={actualizarProducto}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-4xl bg-white/95 backdrop-blur-xl border border-white shadow-xl p-5 sm:p-6 space-y-4 my-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold text-[#2f4364]">
                  Editar producto
                </p>
                <h2 className="font-bold text-base text-[#1c273a] flex items-center gap-2">
                  <Pencil
                    className="w-4 h-4 text-[#2f4364]"
                    strokeWidth={1.6}
                  />
                  <span className="truncate">{prodEditando.nombre}</span>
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="SKU / Código"
                value={editSku}
                onChange={(e) => setEditSku(e.target.value)}
                className="p-3 bg-white border border-slate-200/80 rounded-2xl text-sm shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
              />
              <input
                type="text"
                placeholder="Nombre del producto *"
                required
                value={editNombre}
                onChange={(e) => setEditNombre(e.target.value)}
                className="p-3 bg-white border border-slate-200/80 rounded-2xl text-sm shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
              />
              <select
                aria-label="Categoría"
                value={editCategoria}
                onChange={(e) => setEditCategoria(e.target.value)}
                className="p-3 bg-white border border-slate-200/80 rounded-2xl text-sm font-medium text-[#1c273a] shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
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
                value={editPrecioVenta}
                onChange={(e) => setEditPrecioVenta(e.target.value)}
                className="p-3 bg-white border border-slate-200/80 rounded-2xl text-sm shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
              />
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="Costo unitario (S/)"
                value={editCosto}
                onChange={(e) => setEditCosto(e.target.value)}
                className="p-3 bg-white border border-slate-200/80 rounded-2xl text-sm shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
              />
              <input
                type="number"
                min="0"
                placeholder="Stock mínimo (alerta)"
                value={editStockMinimo}
                onChange={(e) => setEditStockMinimo(e.target.value)}
                className="p-3 bg-white border border-slate-200/80 rounded-2xl text-sm shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
              />
            </div>

            <div className="flex items-center gap-3 pt-1">
              <label className="cursor-pointer px-4 py-2.5 bg-slate-100/90 hover:bg-slate-200/80 rounded-full text-xs font-semibold text-[#1c273a] transition">
                <span className="inline-flex items-center gap-2">
                  <Camera
                    className="w-4 h-4 text-[#2f4364]"
                    strokeWidth={1.5}
                  />
                  Cambiar Foto
                </span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    actualizarPreviewEdicion(file);
                  }}
                />
              </label>
              {(editPreviewUrl || prodEditando.imagen_url) && (
                <img
                  src={editPreviewUrl || prodEditando.imagen_url || ""}
                  alt="Vista previa"
                  className="w-12 h-12 rounded-2xl object-cover border border-slate-200 shadow-2xs"
                />
              )}
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="submit"
                disabled={guardandoEdicion}
                className="payno-btn-primary flex-1 py-3 rounded-full font-semibold text-sm active:scale-[0.98] transition disabled:opacity-50"
              >
                {guardandoEdicion ? "Actualizando..." : "Guardar Cambios"}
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

      {/* Modal Entrada de Mercadería */}
      {prodEntrada && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => {
            if (!guardandoEntrada) cerrarModalEntrada();
          }}
        >
          <form
            onSubmit={registrarEntrada}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-4xl bg-white/95 backdrop-blur-xl border border-white shadow-xl p-5 sm:p-6 space-y-4 my-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold text-[#2f4364]">
                  Ingreso de mercadería
                </p>
                <h3 className="font-bold text-base text-[#1c273a] truncate">
                  {prodEntrada.nombre}
                </h3>
              </div>
              <button
                type="button"
                disabled={guardandoEntrada}
                onClick={cerrarModalEntrada}
                aria-label="Cerrar modal de ingreso"
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition shrink-0 disabled:opacity-40"
              >
                <X className="w-4 h-4" strokeWidth={1.7} />
              </button>
            </div>

            <div className="px-3.5 py-2 rounded-2xl bg-slate-50 border border-slate-200/70 flex items-center justify-between text-xs">
              <span className="text-slate-500 font-medium">Stock actual</span>
              <span className="font-bold text-sm text-[#1c273a]">
                {prodEntrada.stock_actual}
              </span>
            </div>

            <div className="space-y-3">
              <input
                type="number"
                min="1"
                required
                placeholder="Cantidad que ingresa *"
                value={cantEntrada}
                onChange={(e) => setCantEntrada(e.target.value)}
                className="w-full p-3 bg-white border border-slate-200/80 rounded-2xl text-sm font-semibold text-[#1c273a] shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
              />
              <input
                type="text"
                placeholder="Motivo (ej. Compra proveedor)"
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                className="w-full p-3 bg-white border border-slate-200/80 rounded-2xl text-sm shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="submit"
                disabled={guardandoEntrada}
                className="payno-btn-primary flex-1 py-3 rounded-full font-semibold text-sm active:scale-[0.98] transition disabled:opacity-50"
              >
                {guardandoEntrada ? "Sumando..." : "Sumar Stock"}
              </button>
              <button
                type="button"
                disabled={guardandoEntrada}
                onClick={cerrarModalEntrada}
                className="px-5 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-sm rounded-full transition disabled:opacity-40"
              >
                Cancelar
              </button>
            </div>
          </form>
        </div>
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

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <div className="text-right mr-0.5">
                <span className="block text-[10px] text-slate-400 uppercase font-medium">
                  Stock
                </span>
                <span className="font-bold text-base text-[#1c273a]">
                  {prod.stock_actual}
                </span>
              </div>
              <button
                type="button"
                onClick={() => abrirModalEntrada(prod)}
                className="w-9 h-9 rounded-full bg-white/90 border border-slate-200/70 text-[#2f4364] flex items-center justify-center active:scale-95 transition shadow-sm"
                title="Ingresar mercadería"
              >
                <ArrowDownCircle className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => iniciarEdicion(prod)}
                className="w-9 h-9 rounded-full bg-white/90 border border-slate-200/70 text-slate-600 hover:text-[#1c273a] flex items-center justify-center active:scale-95 transition shadow-sm"
                title="Editar producto"
              >
                <Pencil className="w-4 h-4" strokeWidth={1.6} />
              </button>
              <button
                type="button"
                disabled={eliminandoId === prod.id}
                onClick={() => eliminarProducto(prod)}
                className="w-9 h-9 rounded-full bg-white/90 border border-rose-200/80 text-rose-600 hover:bg-rose-50 flex items-center justify-center active:scale-95 transition shadow-sm disabled:opacity-40"
                title="Eliminar producto"
              >
                <Trash2 className="w-4 h-4" strokeWidth={1.6} />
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