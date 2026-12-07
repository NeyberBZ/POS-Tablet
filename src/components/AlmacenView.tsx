import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { subirFotoProducto } from "../lib/upload";
import { cerrarSesion } from "../lib/auth";
import {
  guardarDatoLocal,
  leerDatoLocal,
  encolarOperacionOffline,
} from "../lib/offlineDb";
import { sincronizarColaOffline } from "../lib/syncOffline";
import { toast } from "sonner";
import Swal from "sweetalert2";
import {
  Camera,
  PackagePlus,
  ArrowDownCircle,
  Plus,
  Image as ImageIcon,
  LogOut,
  Pencil,
  Trash2,
  WifiOff,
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
  activo?: boolean;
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

  const [modoOffline, setModoOffline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );
  const [eliminandoId, setEliminandoId] = useState<string | null>(null);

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

  // Estado modificar producto
  const [prodEditar, setProdEditar] = useState<Producto | null>(null);
  const [editSku, setEditSku] = useState("");
  const [editNombre, setEditNombre] = useState("");
  const [editCategoria, setEditCategoria] = useState("General");
  const [editPrecioVenta, setEditPrecioVenta] = useState("");
  const [editCosto, setEditCosto] = useState("");
  const [editStockMinimo, setEditStockMinimo] = useState("5");
  const [editArchivoFoto, setEditArchivoFoto] = useState<File | null>(null);
  const [editPreviewUrl, setEditPreviewUrl] = useState<string | null>(null);
  const [guardandoEdicion, setGuardandoEdicion] = useState(false);

  // Estado entrada rápida
  const [prodEntrada, setProdEntrada] = useState<Producto | null>(null);
  const [cantEntrada, setCantEntrada] = useState("");
  const [motivo, setMotivo] = useState("Compra de mercadería");
  const [guardandoEntrada, setGuardandoEntrada] = useState(false);

  async function persistirCatalogoLocal(lista: Producto[]) {
    const ordenada = [...lista].sort((a, b) =>
      a.nombre.localeCompare(b.nombre),
    );
    setProductos(ordenada);
    try {
      sessionStorage.setItem(ALMACEN_CACHE_KEY, JSON.stringify(ordenada));
    } catch {}
    await guardarDatoLocal(ALMACEN_CACHE_KEY, ordenada);
  }

  function invalidarCachesOtrasVistas() {
    sessionStorage.removeItem(POS_CACHE_KEY);
    sessionStorage.removeItem(STOCK_CACHE_KEY);
  }

  async function cargarProductos() {
    const online = typeof navigator === "undefined" ? true : navigator.onLine;
    setModoOffline(!online);

    try {
      if (!online) throw new Error("OFFLINE");

      await sincronizarColaOffline();

      const { data, error } = await supabase
        .from("productos")
        .select(
          "id, sku, nombre, categoria, precio_venta, costo, stock_actual, stock_minimo, imagen_url",
        )
        .eq("activo", true)
        .order("nombre");

      if (error || !Array.isArray(data)) throw error || new Error("LOAD_ERR");

      await persistirCatalogoLocal(data);
      setModoOffline(false);
    } catch {
      setModoOffline(true);
      const localDb = await leerDatoLocal<Producto[]>(ALMACEN_CACHE_KEY);
      if (Array.isArray(localDb) && localDb.length > 0) {
        setProductos(localDb);
      }
    }
  }

  useEffect(() => {
    cargarProductos();

    const onOnline = () => cargarProductos();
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

  function iniciarEdicion(prod: Producto) {
    setMostrarForm(false);
    setProdEntrada(null);
    setProdEditar(prod);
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
    setProdEditar(null);
    setEditArchivoFoto(null);
    setEditPreviewUrl(null);
  }

  async function crearProducto(e: React.FormEvent) {
    e.preventDefault();
    if (!nombre.trim() || !precioVenta || subiendo) return;

    setSubiendo(true);
    const skuLimpio = sku.trim() || null;
    const nombreLimpio = nombre.trim();
    const categoriaLimpia = categoria.trim() || "General";
    const precioNum = parseFloat(precioVenta);
    const costoNum = parseFloat(costo) || 0;
    const stockNum = parseInt(stockInicial, 10) || 0;
    const minimoNum = parseInt(stockMinimo, 10) || 5;

    try {
      if (!navigator.onLine) throw new Error("OFFLINE");

      let imagenUrl: string | null = null;
      if (archivoFoto) {
        imagenUrl = await subirFotoProducto(archivoFoto);
      }

      const { data: nuevo, error } = await supabase
        .from("productos")
        .insert({
          sku: skuLimpio,
          nombre: nombreLimpio,
          categoria: categoriaLimpia,
          precio_venta: precioNum,
          costo: costoNum,
          stock_actual: stockNum,
          stock_minimo: minimoNum,
          imagen_url: imagenUrl,
        })
        .select(
          "id, sku, nombre, categoria, precio_venta, costo, stock_actual, stock_minimo, imagen_url",
        )
        .single();

      if (error || !nuevo) throw error || new Error("INSERT_ERR");

      await persistirCatalogoLocal([...productos, nuevo]);
      invalidarCachesOtrasVistas();
      setModoOffline(false);
      limpiarFormulario();
      toast.success("Producto registrado.");
    } catch (err) {
      console.error(err);
      const productoOffline: Producto = {
        id: `offline-prod-${Date.now()}`,
        sku: skuLimpio,
        nombre: nombreLimpio,
        categoria: categoriaLimpia,
        precio_venta: precioNum,
        costo: costoNum,
        stock_actual: stockNum,
        stock_minimo: minimoNum,
        imagen_url: null,
      };

      await encolarOperacionOffline({
        tipo: "AJUSTE_STOCK",
        payload: {
          p_producto_id: productoOffline.id,
          p_nuevo_stock: stockNum,
          p_diferencia: stockNum,
          p_motivo: "Alta offline de producto",
        },
      });

      await persistirCatalogoLocal([...productos, productoOffline]);
      invalidarCachesOtrasVistas();
      setModoOffline(true);
      limpiarFormulario();
      toast.warning("Sin conexión: producto guardado localmente.");
    } finally {
      setSubiendo(false);
    }
  }

  async function guardarEdicion(e: React.FormEvent) {
    e.preventDefault();
    if (
      !prodEditar ||
      !editNombre.trim() ||
      !editPrecioVenta ||
      guardandoEdicion
    )
      return;

    setGuardandoEdicion(true);
    const skuLimpio = editSku.trim() || null;
    const nombreLimpio = editNombre.trim();
    const categoriaLimpia = editCategoria.trim() || "General";
    const precioNum = parseFloat(editPrecioVenta);
    const costoNum = parseFloat(editCosto) || 0;
    const minimoNum = parseInt(editStockMinimo, 10) || 0;

    try {
      if (!navigator.onLine) throw new Error("OFFLINE");

      let imagenUrl = prodEditar.imagen_url ?? null;
      if (editArchivoFoto) {
        imagenUrl = await subirFotoProducto(editArchivoFoto);
      }

      const { data: actualizado, error } = await supabase
        .from("productos")
        .update({
          sku: skuLimpio,
          nombre: nombreLimpio,
          categoria: categoriaLimpia,
          precio_venta: precioNum,
          costo: costoNum,
          stock_minimo: minimoNum,
          imagen_url: imagenUrl,
        })
        .eq("id", prodEditar.id)
        .select(
          "id, sku, nombre, categoria, precio_venta, costo, stock_actual, stock_minimo, imagen_url",
        )
        .single();

      if (error) throw error;

      const filaFinal: Producto = actualizado ?? {
        ...prodEditar,
        sku: skuLimpio,
        nombre: nombreLimpio,
        categoria: categoriaLimpia,
        precio_venta: precioNum,
        costo: costoNum,
        stock_minimo: minimoNum,
        imagen_url: imagenUrl,
      };

      await persistirCatalogoLocal(
        productos.map((p) => (p.id === prodEditar.id ? filaFinal : p)),
      );
      invalidarCachesOtrasVistas();
      setModoOffline(false);
      cancelarEdicion();
      toast.success("Producto actualizado.");
    } catch (err) {
      console.error(err);
      const imagenActual = prodEditar.imagen_url ?? null;
      const filaOffline: Producto = {
        ...prodEditar,
        sku: skuLimpio,
        nombre: nombreLimpio,
        categoria: categoriaLimpia,
        precio_venta: precioNum,
        costo: costoNum,
        stock_minimo: minimoNum,
        imagen_url: imagenActual,
      };

      if (!prodEditar.id.startsWith("offline-")) {
        await encolarOperacionOffline({
          tipo: "UPDATE_PRODUCTO",
          payload: {
            id: prodEditar.id,
            sku: skuLimpio,
            nombre: nombreLimpio,
            categoria: categoriaLimpia,
            precio_venta: precioNum,
            costo: costoNum,
            stock_minimo: minimoNum,
            imagen_url: imagenActual,
          },
        });
      }

      await persistirCatalogoLocal(
        productos.map((p) => (p.id === prodEditar.id ? filaOffline : p)),
      );
      invalidarCachesOtrasVistas();
      setModoOffline(true);
      cancelarEdicion();
      toast.warning(
        "Sin conexión: cambios guardados localmente para sincronizar.",
      );
    } finally {
      setGuardandoEdicion(false);
    }
  }

  async function eliminarProducto(prod: Producto) {
    if (eliminandoId) return;

    const res = await Swal.fire({
      title: "¿Eliminar producto?",
      html: `<p style="font-size:13px;color:#334155">Se quitará <b>${prod.nombre}</b> del catálogo activo.</p>`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Sí, eliminar",
      cancelButtonText: "Cancelar",
      confirmButtonColor: "#dc2626",
    });

    if (!res.isConfirmed) return;

    setEliminandoId(prod.id);
    try {
      if (!navigator.onLine) throw new Error("OFFLINE");

      const { error } = await supabase
        .from("productos")
        .update({ activo: false })
        .eq("id", prod.id);

      if (error) throw error;

      if (prodEditar?.id === prod.id) cancelarEdicion();
      if (prodEntrada?.id === prod.id) setProdEntrada(null);

      await persistirCatalogoLocal(productos.filter((p) => p.id !== prod.id));
      invalidarCachesOtrasVistas();
      setModoOffline(false);
      toast.success("Producto eliminado.");
    } catch (err) {
      console.error(err);
      if (!prod.id.startsWith("offline-")) {
        await encolarOperacionOffline({
          tipo: "DELETE_PRODUCTO",
          payload: { id: prod.id },
        });
      }

      if (prodEditar?.id === prod.id) cancelarEdicion();
      if (prodEntrada?.id === prod.id) setProdEntrada(null);

      await persistirCatalogoLocal(productos.filter((p) => p.id !== prod.id));
      invalidarCachesOtrasVistas();
      setModoOffline(true);
      toast.warning("Sin conexión: eliminación encolada para sincronizar.");
    } finally {
      setEliminandoId(null);
    }
  }

  async function registrarEntrada(e: React.FormEvent) {
    e.preventDefault();
    if (!prodEntrada || !cantEntrada || guardandoEntrada) return;
    const cantidad = parseInt(cantEntrada, 10);
    if (isNaN(cantidad) || cantidad <= 0) return;

    setGuardandoEntrada(true);
    const motivoLimpio = motivo.trim() || "Compra de mercadería";

    try {
      if (!navigator.onLine) throw new Error("OFFLINE");

      const { data: nuevoStock, error } = await supabase.rpc(
        "registrar_entrada_almacen",
        {
          p_producto_id: prodEntrada.id,
          p_cantidad: cantidad,
          p_motivo: motivoLimpio,
        },
      );

      if (error) throw error;

      await persistirCatalogoLocal(
        productos.map((p) =>
          p.id === prodEntrada.id
            ? {
                ...p,
                stock_actual:
                  typeof nuevoStock === "number"
                    ? nuevoStock
                    : p.stock_actual + cantidad,
              }
            : p,
        ),
      );
      invalidarCachesOtrasVistas();
      setModoOffline(false);
      setProdEntrada(null);
      setCantEntrada("");
      toast.success("Stock actualizado.");
    } catch (err) {
      console.error(err);
      const stockCalculado = Number(prodEntrada.stock_actual) + cantidad;

      await encolarOperacionOffline({
        tipo: "AJUSTE_STOCK",
        payload: {
          p_producto_id: prodEntrada.id,
          p_nuevo_stock: stockCalculado,
          p_diferencia: cantidad,
          p_motivo: motivoLimpio,
        },
      });

      await persistirCatalogoLocal(
        productos.map((p) =>
          p.id === prodEntrada.id ? { ...p, stock_actual: stockCalculado } : p,
        ),
      );
      invalidarCachesOtrasVistas();
      setModoOffline(true);
      setProdEntrada(null);
      setCantEntrada("");
      toast.warning("Sin conexión: ingreso de stock guardado localmente.");
    } finally {
      setGuardandoEntrada(false);
    }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {/* Header estilo Payno */}
      <div className="flex justify-between items-center gap-2">
        <div>
          <p className="text-xs text-slate-500">Catálogo</p>
          <h1 className="text-xl font-bold text-[#1c273a]">Almacén</h1>
        </div>

        <div className="flex items-center gap-2">
          {modoOffline && (
            <span className="payno-card px-3 py-1.5 rounded-full text-xs font-semibold text-amber-700 flex items-center gap-1.5">
              <WifiOff className="w-3.5 h-3.5" strokeWidth={1.5} />
              Offline
            </span>
          )}

          <button
            onClick={() => {
              cancelarEdicion();
              setProdEntrada(null);
              setMostrarForm(!mostrarForm);
            }}
            className="payno-btn-primary px-4 py-2.5 rounded-full font-semibold text-xs flex items-center gap-1.5 active:scale-95 transition"
          >
            <Plus className="w-4 h-4" />
            Nuevo Producto
          </button>

          <button
            onClick={cerrarSesion}
            className="payno-card w-9 h-9 rounded-full flex items-center justify-center text-slate-500 hover:text-red-600 active:scale-95 transition shrink-0"
            title="Bloquear POS"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>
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
            <input
              type="text"
              placeholder="Categoría (ej. Bebidas)"
              value={categoria}
              onChange={(e) => setCategoria(e.target.value)}
              className="p-3 bg-white/85 border border-white rounded-2xl text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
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

      {/* Panel Modificar Producto */}
      {prodEditar && (
        <form
          onSubmit={guardarEdicion}
          className="payno-card rounded-[28px] p-5 border-[#2f4364]/20 bg-amber-50/40 space-y-4"
        >
          <div className="flex justify-between items-center">
            <h2 className="font-bold text-sm text-[#1c273a] flex items-center gap-2">
              <Pencil className="w-4 h-4 text-[#2f4364]" />
              Modificar: {prodEditar.nombre}
            </h2>
            <span className="px-2.5 py-1 rounded-full bg-white/80 text-[11px] font-semibold text-[#2f4364]">
              Stock actual: {prodEditar.stock_actual}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              placeholder="SKU / Código (ej. BEB-001)"
              value={editSku}
              onChange={(e) => setEditSku(e.target.value)}
              className="p-3 bg-white/85 border border-white rounded-2xl text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
            <input
              type="text"
              placeholder="Nombre del producto *"
              required
              value={editNombre}
              onChange={(e) => setEditNombre(e.target.value)}
              className="p-3 bg-white/85 border border-white rounded-2xl text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
            <input
              type="text"
              placeholder="Categoría (ej. Bebidas)"
              value={editCategoria}
              onChange={(e) => setEditCategoria(e.target.value)}
              className="p-3 bg-white/85 border border-white rounded-2xl text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
            <input
              type="number"
              step="0.01"
              min="0"
              placeholder="Precio de Venta (S/) *"
              required
              value={editPrecioVenta}
              onChange={(e) => setEditPrecioVenta(e.target.value)}
              className="p-3 bg-white/85 border border-white rounded-2xl text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
            <input
              type="number"
              step="0.01"
              min="0"
              placeholder="Costo unitario (S/)"
              value={editCosto}
              onChange={(e) => setEditCosto(e.target.value)}
              className="p-3 bg-white/85 border border-white rounded-2xl text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
            <input
              type="number"
              min="0"
              placeholder="Stock mínimo (alerta)"
              value={editStockMinimo}
              onChange={(e) => setEditStockMinimo(e.target.value)}
              className="p-3 bg-white/85 border border-white rounded-2xl text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
          </div>

          <div className="flex items-center gap-3 pt-1">
            <label className="cursor-pointer px-4 py-2.5 bg-white/90 hover:bg-white border border-slate-200/70 rounded-full text-xs font-semibold text-[#1c273a] shadow-sm transition">
              <span className="inline-flex items-center gap-2">
                <Camera className="w-4 h-4 text-[#2f4364]" strokeWidth={1.5} />
                Cambiar Foto
              </span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setEditArchivoFoto(file);
                    setEditPreviewUrl(URL.createObjectURL(file));
                  }
                }}
              />
            </label>
            {(editPreviewUrl || prodEditar.imagen_url) && (
              <img
                src={editPreviewUrl || prodEditar.imagen_url || ""}
                alt="Vista previa"
                className="w-12 h-12 rounded-2xl object-cover border border-white shadow-sm"
              />
            )}
          </div>

          <div className="flex gap-2 pt-1">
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

      {/* Lista de Productos estilo Recent Transactions */}
      <div className="payno-card rounded-[26px] divide-y divide-slate-200/50 overflow-hidden">
        {productos.map((prod) => (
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
                <div className="flex items-center gap-2">
                  <p className="font-semibold text-sm text-[#1c273a] truncate">
                    {prod.nombre}
                  </p>
                  {prod.sku && (
                    <span className="px-2 py-0.5 rounded-full bg-white/80 border border-slate-200/70 text-[10px] font-semibold text-slate-500 shrink-0">
                      {prod.sku}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {prod.categoria} ·{" "}
                  <strong className="text-[#2f4364]">
                    S/ {Number(prod.precio_venta).toFixed(2)}
                  </strong>{" "}
                  · Costo: S/ {Number(prod.costo).toFixed(2)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="text-right mr-1">
                <span className="block text-[10px] text-slate-400 uppercase font-medium">
                  Stock
                </span>
                <span className="font-bold text-base text-[#1c273a]">
                  {prod.stock_actual}
                </span>
              </div>
              <button
                onClick={() => iniciarEdicion(prod)}
                className="w-10 h-10 rounded-full bg-white/90 border border-slate-200/70 text-[#2f4364] flex items-center justify-center active:scale-95 transition shadow-sm"
                title="Modificar producto"
              >
                <Pencil className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  cancelarEdicion();
                  setProdEntrada(prod);
                }}
                className="w-10 h-10 rounded-full bg-white/90 border border-slate-200/70 text-[#2f4364] flex items-center justify-center active:scale-95 transition shadow-sm"
                title="Ingresar mercadería"
              >
                <ArrowDownCircle className="w-5 h-5" />
              </button>
              <button
                disabled={eliminandoId === prod.id}
                onClick={() => eliminarProducto(prod)}
                className="w-10 h-10 rounded-full bg-white/90 border border-red-200/70 text-red-600 hover:bg-red-50 flex items-center justify-center active:scale-95 transition shadow-sm disabled:opacity-40"
                title="Eliminar producto"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
        {productos.length === 0 && (
          <p className="p-8 text-center text-slate-400 text-sm">
            No hay productos registrados.
          </p>
        )}
      </div>
    </div>
  );
}
