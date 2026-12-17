import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { cerrarSesion, getUsuarioActual } from "../lib/auth";
import {
  subirArchivoIconoCategoria,
  archivoAIncustradoDataUri,
  VisualIconoCategoria,
  type ModoIconoCategoria,
} from "../lib/iconoCategoriaMedia";
import { toast } from "sonner";
import Swal from "sweetalert2";
import "sweetalert2/dist/sweetalert2.min.css";
import {
  FolderPlus,
  LogOut,
  Upload,
  Code2,
  Trash2,
  X,
  Pencil,
  Check,
} from "lucide-react";

interface CategoriaItem {
  id: string;
  nombre: string;
  imagen_url?: string | null;
  icono?: string | null;
  activa?: boolean;
}

const CATS_CACHE_KEY = "pos_categorias_cache";
const CAT_IMAGENES_CACHE_KEY = "pos_categorias_imagenes_cache";
const PRODS_CACHE_KEY = "pos_productos_cache";

const SWAL_CAT_CUSTOM_CLASS = {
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

function esGeneral(nombreCat: string): boolean {
  return nombreCat.trim().toLowerCase() === "general";
}

function validarValorImagen(valor: string): string | null {
  const limpio = valor.trim();
  if (!limpio) return null;
  const esSvg = limpio.startsWith("<svg") && limpio.includes("</svg>");
  const esDataUri = limpio.startsWith("data:image/");
  const esUrl =
    limpio.startsWith("http://") ||
    limpio.startsWith("https://") ||
    limpio.startsWith("/");

  if (!esSvg && !esDataUri && !esUrl) {
    throw new Error(
      "Ingresa un <svg>...</svg> válido, un data:image/... o una URL de imagen.",
    );
  }
  return limpio;
}

export default function CategoriasView() {
  const usuario = getUsuarioActual();

  const [categorias, setCategorias] = useState<CategoriaItem[]>([
    {
      id: "general",
      nombre: "General",
      imagen_url: null,
      icono: "Package",
      activa: true,
    },
  ]);

  // Estado creación
  const [nombre, setNombre] = useState("");
  const [modoIcono, setModoIcono] = useState<ModoIconoCategoria>("archivo");
  const [archivoIcono, setArchivoIcono] = useState<File | null>(null);
  const [previewArchivo, setPreviewArchivo] = useState<string | null>(null);
  const [codigoIncrustado, setCodigoIncrustado] = useState("");
  const [guardando, setGuardando] = useState(false);

  // Estado edición
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [nombreEdit, setNombreEdit] = useState("");
  const [modoIconoEdit, setModoIconoEdit] =
    useState<ModoIconoCategoria>("archivo");
  const [archivoIconoEdit, setArchivoIconoEdit] = useState<File | null>(null);
  const [previewArchivoEdit, setPreviewArchivoEdit] = useState<string | null>(
    null,
  );
  const [codigoIncrustadoEdit, setCodigoIncrustadoEdit] = useState("");
  const [quitarImagenEdit, setQuitarImagenEdit] = useState(false);
  const [guardandoEdit, setGuardandoEdit] = useState(false);
  const [eliminandoId, setEliminandoId] = useState<string | null>(null);

  function sincronizarCachesCategorias(lista: CategoriaItem[]) {
    try {
      sessionStorage.setItem(
        CATS_CACHE_KEY,
        JSON.stringify(lista.map((item) => item.nombre)),
      );
      const mapaImgs: Record<string, string> = {};
      for (const item of lista) {
        const key = item.nombre.trim().toLowerCase();
        const img = (item.imagen_url ?? "").trim();
        if (key && img) mapaImgs[key] = img;
      }
      sessionStorage.setItem(
        CAT_IMAGENES_CACHE_KEY,
        JSON.stringify(mapaImgs),
      );
      sessionStorage.removeItem(PRODS_CACHE_KEY);
    } catch {}
  }

  async function cargarCategorias() {
    try {
      const { data, error } = await supabase
        .from("categorias")
        .select("id, nombre, imagen_url, icono, activa")
        .eq("activa", true)
        .order("nombre");

      if (!error && Array.isArray(data) && data.length > 0) {
        const tieneGeneral = data.some((c) => esGeneral(c.nombre));
        const lista: CategoriaItem[] = tieneGeneral
          ? data
          : [
              {
                id: "general",
                nombre: "General",
                imagen_url: null,
                icono: "Package",
                activa: true,
              },
              ...data,
            ];

        setCategorias(lista);
        sincronizarCachesCategorias(lista);
      }
    } catch (err) {
      console.error("Error al cargar categorías:", err);
    }
  }

  useEffect(() => {
    cargarCategorias();
  }, []);

  useEffect(() => {
    return () => {
      if (previewArchivo) URL.revokeObjectURL(previewArchivo);
    };
  }, [previewArchivo]);

  useEffect(() => {
    return () => {
      if (previewArchivoEdit) URL.revokeObjectURL(previewArchivoEdit);
    };
  }, [previewArchivoEdit]);

  function validarArchivoPngOSvg(file: File): boolean {
    const tipo = file.type.toLowerCase();
    const nombreLower = file.name.toLowerCase();
    return (
      tipo === "image/png" ||
      tipo === "image/svg+xml" ||
      nombreLower.endsWith(".png") ||
      nombreLower.endsWith(".svg")
    );
  }

  function manejarCambioArchivo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    if (previewArchivo) {
      URL.revokeObjectURL(previewArchivo);
      setPreviewArchivo(null);
    }

    if (!file) {
      setArchivoIcono(null);
      return;
    }

    if (!validarArchivoPngOSvg(file)) {
      toast.warning("Selecciona un archivo en formato PNG o SVG.");
      e.target.value = "";
      setArchivoIcono(null);
      return;
    }

    setArchivoIcono(file);
    setPreviewArchivo(URL.createObjectURL(file));
  }

  function manejarCambioArchivoEdit(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    if (previewArchivoEdit) {
      URL.revokeObjectURL(previewArchivoEdit);
      setPreviewArchivoEdit(null);
    }

    if (!file) {
      setArchivoIconoEdit(null);
      return;
    }

    if (!validarArchivoPngOSvg(file)) {
      toast.warning("Selecciona un archivo en formato PNG o SVG.");
      e.target.value = "";
      setArchivoIconoEdit(null);
      return;
    }

    setQuitarImagenEdit(false);
    setArchivoIconoEdit(file);
    setPreviewArchivoEdit(URL.createObjectURL(file));
  }

  function limpiarFormulario() {
    setNombre("");
    setArchivoIcono(null);
    if (previewArchivo) {
      URL.revokeObjectURL(previewArchivo);
      setPreviewArchivo(null);
    }
    setCodigoIncrustado("");
  }

  function iniciarEdicion(cat: CategoriaItem) {
    setEditandoId(cat.id);
    setNombreEdit(cat.nombre);
    setQuitarImagenEdit(false);
    setArchivoIconoEdit(null);
    if (previewArchivoEdit) {
      URL.revokeObjectURL(previewArchivoEdit);
      setPreviewArchivoEdit(null);
    }

    const actualImg = (cat.imagen_url ?? "").trim();
    if (
      actualImg &&
      !actualImg.startsWith("http://") &&
      !actualImg.startsWith("https://")
    ) {
      setModoIconoEdit("incrustado");
      setCodigoIncrustadoEdit(actualImg);
    } else {
      setModoIconoEdit("archivo");
      setCodigoIncrustadoEdit("");
    }
  }

  function cancelarEdicion() {
    setEditandoId(null);
    setNombreEdit("");
    setArchivoIconoEdit(null);
    if (previewArchivoEdit) {
      URL.revokeObjectURL(previewArchivoEdit);
      setPreviewArchivoEdit(null);
    }
    setCodigoIncrustadoEdit("");
    setQuitarImagenEdit(false);
  }

  async function resolverImagenCreacion(): Promise<string | null> {
    if (modoIcono === "archivo") {
      if (!archivoIcono) return null;
      return await subirArchivoIconoCategoria(archivoIcono);
    }
    return validarValorImagen(codigoIncrustado);
  }

  async function resolverImagenEdicion(
    imagenActual?: string | null,
  ): Promise<string | null> {
    if (quitarImagenEdit) return null;

    if (modoIconoEdit === "archivo") {
      if (archivoIconoEdit) {
        return await subirArchivoIconoCategoria(archivoIconoEdit);
      }
      return imagenActual ?? null;
    }

    const incrustado = codigoIncrustadoEdit.trim();
    if (!incrustado) {
      return imagenActual ?? null;
    }
    return validarValorImagen(incrustado);
  }

  async function crearCategoria(e: React.FormEvent) {
    e.preventDefault();
    const limpio = nombre.trim();
    if (!limpio || guardando) return;

    setGuardando(true);
    try {
      const imagenFinal = await resolverImagenCreacion();

      const { data, error } = await supabase
        .from("categorias")
        .insert({
          nombre: limpio,
          imagen_url: imagenFinal,
          icono: esGeneral(limpio) ? "Package" : "Tag",
          activa: true,
        })
        .select("id, nombre, imagen_url, icono, activa")
        .single();

      if (error) throw error;

      if (data) {
        const actualizadas = [
          ...categorias.filter((c) => c.id !== data.id),
          data,
        ].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

        setCategorias(actualizadas);
        sincronizarCachesCategorias(actualizadas);
      }

      limpiarFormulario();
      toast.success(`Categoría "${limpio}" guardada.`);
    } catch (err: unknown) {
      console.error(err);
      const mensaje =
        err instanceof Error
          ? err.message
          : "No se pudo crear la categoría. Revisa si ya existe o tu conexión.";
      toast.error(mensaje);
    } finally {
      setGuardando(false);
    }
  }

  async function guardarEdicionCategoria(
    e: React.FormEvent,
    catOriginal: CategoriaItem,
  ) {
    e.preventDefault();
    if (guardandoEdit) return;

    const nuevoNombre = esGeneral(catOriginal.nombre)
      ? "General"
      : nombreEdit.trim();

    if (!nuevoNombre) {
      toast.warning("El nombre de la categoría no puede estar vacío.");
      return;
    }

    setGuardandoEdit(true);
    try {
      const imagenFinal = await resolverImagenEdicion(catOriginal.imagen_url);

      if (String(catOriginal.id) === "general") {
        const { data, error } = await supabase
          .from("categorias")
          .upsert(
            {
              nombre: "General",
              imagen_url: imagenFinal,
              icono: "Package",
              activa: true,
            },
            { onConflict: "nombre" },
          )
          .select("id, nombre, imagen_url, icono, activa")
          .single();

        if (error) throw error;

        const actualizadas = categorias
          .map((c) => (c.id === catOriginal.id ? (data ?? { ...c, imagen_url: imagenFinal }) : c))
          .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

        setCategorias(actualizadas);
        sincronizarCachesCategorias(actualizadas);
      } else {
        const { data, error } = await supabase
          .from("categorias")
          .update({
            nombre: nuevoNombre,
            imagen_url: imagenFinal,
          })
          .eq("id", catOriginal.id)
          .select("id, nombre, imagen_url, icono, activa")
          .single();

        if (error) throw error;

        if (catOriginal.nombre !== nuevoNombre) {
          await supabase
            .from("productos")
            .update({ categoria: nuevoNombre })
            .eq("categoria", catOriginal.nombre);
        }

        const filaActualizada: CategoriaItem = data ?? {
          ...catOriginal,
          nombre: nuevoNombre,
          imagen_url: imagenFinal,
        };

        const actualizadas = categorias
          .map((c) => (c.id === catOriginal.id ? filaActualizada : c))
          .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

        setCategorias(actualizadas);
        sincronizarCachesCategorias(actualizadas);
      }

      cancelarEdicion();
      toast.success(`Categoría "${nuevoNombre}" actualizada.`);
    } catch (err: unknown) {
      console.error(err);
      toast.error(
        err instanceof Error
          ? err.message
          : "No se pudo actualizar la categoría.",
      );
    } finally {
      setGuardandoEdit(false);
    }
  }

  async function eliminarCategoria(cat: CategoriaItem) {
    if (eliminandoId) return;
    if (esGeneral(cat.nombre)) {
      toast.info('La categoría "General" es base y no se puede eliminar.');
      return;
    }

    const res = await Swal.fire({
      title: `¿Eliminar "${cat.nombre}"?`,
      text: "Los productos asignados a esta categoría pasarán a General.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Sí, eliminar",
      cancelButtonText: "Cancelar",
      reverseButtons: true,
      buttonsStyling: false,
      customClass: SWAL_CAT_CUSTOM_CLASS,
    });

    if (!res.isConfirmed) return;

    setEliminandoId(cat.id);
    try {
      await supabase
        .from("productos")
        .update({ categoria: "General" })
        .eq("categoria", cat.nombre);

      if (String(cat.id) !== "general") {
        const { error } = await supabase
          .from("categorias")
          .delete()
          .eq("id", cat.id);

        if (error) {
          const { error: errUpdate } = await supabase
            .from("categorias")
            .update({ activa: false })
            .eq("id", cat.id);
          if (errUpdate) throw errUpdate;
        }
      }

      if (editandoId === cat.id) {
        cancelarEdicion();
      }

      const actualizadas = categorias.filter((c) => c.id !== cat.id);
      setCategorias(actualizadas);
      sincronizarCachesCategorias(actualizadas);
      toast.success(`Categoría "${cat.nombre}" eliminada.`);
    } catch (err: unknown) {
      console.error(err);
      toast.error(
        err instanceof Error
          ? err.message
          : "No se pudo eliminar la categoría.",
      );
    } finally {
      setEliminandoId(null);
    }
  }

  async function convertirArchivoAIncustradoRapido(
    e: React.ChangeEvent<HTMLInputElement>,
    destino: "crear" | "editar",
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUri = await archivoAIncustradoDataUri(file);
      if (destino === "crear") {
        setCodigoIncrustado(dataUri);
      } else {
        setQuitarImagenEdit(false);
        setCodigoIncrustadoEdit(dataUri);
      }
      toast.success("Archivo convertido a formato incrustado.");
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "No se pudo convertir el archivo.",
      );
    } finally {
      e.target.value = "";
    }
  }

  const vistaPreviaCreacion =
    modoIcono === "archivo" ? previewArchivo : codigoIncrustado.trim() || null;

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      {/* Encabezado */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs text-slate-500">Catálogo</p>
          <h1 className="text-xl font-bold text-[#1c273a]">Categorías</h1>
        </div>

        <div className="flex items-center gap-2">
          <a
            href="/almacen"
            className="payno-card px-3.5 py-1.5 rounded-full text-xs font-semibold text-[#2f4364] hover:bg-white transition"
          >
            Ir a Almacén
          </a>
          <button
            type="button"
            onClick={cerrarSesion}
            className="payno-card w-9 h-9 rounded-full flex items-center justify-center text-slate-500 hover:text-red-600 transition"
            title="Bloquear POS"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.6} />
          </button>
        </div>
      </div>

      {/* Formulario de creación */}
      <form
        onSubmit={crearCategoria}
        className="payno-card rounded-[28px] p-5 space-y-4 bg-white/85 backdrop-blur-xl border border-white/95 shadow-sm"
      >
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-[#1c273a]">
            Nueva categoría
          </label>
          <input
            type="text"
            required
            placeholder="Ej. Bebidas, Snacks, Limpieza..."
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            className="w-full px-4 py-3 bg-white border border-slate-200/80 rounded-2xl text-sm text-[#1c273a] focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
          />
        </div>

        <div className="space-y-2">
          <span className="block text-xs font-semibold text-[#1c273a]">
            Ícono o imagen de referencia
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setModoIcono("archivo")}
              className={`py-2.5 px-3 rounded-2xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition ${
                modoIcono === "archivo"
                  ? "bg-[#1c273a] text-white border-[#1c273a] shadow-2xs"
                  : "bg-white text-slate-600 border-slate-200/80 hover:bg-slate-50"
              }`}
            >
              <Upload className="w-3.5 h-3.5" strokeWidth={1.7} />
              <span>Subir PNG / SVG</span>
            </button>

            <button
              type="button"
              onClick={() => setModoIcono("incrustado")}
              className={`py-2.5 px-3 rounded-2xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition ${
                modoIcono === "incrustado"
                  ? "bg-[#1c273a] text-white border-[#1c273a] shadow-2xs"
                  : "bg-white text-slate-600 border-slate-200/80 hover:bg-slate-50"
              }`}
            >
              <Code2 className="w-3.5 h-3.5" strokeWidth={1.7} />
              <span>Ícono incrustado</span>
            </button>
          </div>
        </div>

        {modoIcono === "archivo" ? (
          <div className="space-y-2">
            <label className="flex flex-col items-center justify-center gap-1.5 p-4 rounded-2xl border border-dashed border-slate-300 bg-white/80 hover:bg-white cursor-pointer transition text-center">
              <Upload className="w-5 h-5 text-[#2f4364]" strokeWidth={1.6} />
              <span className="text-xs font-semibold text-[#1c273a]">
                {archivoIcono
                  ? archivoIcono.name
                  : "Seleccionar archivo PNG o SVG"}
              </span>
              <span className="text-[11px] text-slate-400">
                Se sube al bucket de categorías en Supabase
              </span>
              <input
                type="file"
                accept=".png,.svg,image/png,image/svg+xml"
                onChange={manejarCambioArchivo}
                className="hidden"
              />
            </label>

            {archivoIcono && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setArchivoIcono(null);
                    if (previewArchivo) {
                      URL.revokeObjectURL(previewArchivo);
                      setPreviewArchivo(null);
                    }
                  }}
                  className="text-[11px] font-semibold text-rose-600 inline-flex items-center gap-1 hover:underline"
                >
                  <X className="w-3 h-3" />
                  Quitar archivo
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <textarea
              rows={3}
              placeholder='Pega aquí <svg viewBox="0 0 24 24">...</svg> o un data:image/png;base64,... / data:image/svg+xml...'
              value={codigoIncrustado}
              onChange={(e) => setCodigoIncrustado(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-white border border-slate-200/80 rounded-2xl text-xs font-mono text-[#1c273a] focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
            />
            <div className="flex items-center justify-between gap-2">
              <label className="px-3 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer transition">
                Convertir PNG/SVG a incrustado
                <input
                  type="file"
                  accept=".png,.svg,image/png,image/svg+xml"
                  onChange={(e) => convertirArchivoAIncustradoRapido(e, "crear")}
                  className="hidden"
                />
              </label>

              {codigoIncrustado && (
                <button
                  type="button"
                  onClick={() => setCodigoIncrustado("")}
                  className="text-[11px] font-semibold text-rose-600 inline-flex items-center gap-1 hover:underline"
                >
                  <Trash2 className="w-3 h-3" />
                  Limpiar
                </button>
              )}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50/90 border border-slate-200/70 px-4 py-2.5">
          <span className="text-xs font-medium text-slate-500">
            Vista previa del ícono:
          </span>
          <div className="w-9 h-9 rounded-xl bg-white border border-slate-200/80 flex items-center justify-center shadow-2xs">
            <VisualIconoCategoria
              categoria={nombre || "General"}
              imagenUrl={vistaPreviaCreacion}
              className="w-5 h-5"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={guardando}
          className="payno-btn-primary w-full py-3 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition disabled:opacity-40"
        >
          <FolderPlus className="w-4 h-4" strokeWidth={1.7} />
          <span>{guardando ? "Guardando..." : "Guardar Categoría"}</span>
        </button>

        <p className="text-[11px] text-slate-400">
          Rol activo:{" "}
          <strong className="text-slate-600">{usuario?.rol ?? "usuario"}</strong>{" "}
          · Los productos nuevos se asignan a <strong>General</strong> por
          defecto.
        </p>
      </form>

      {/* Listado con edición y eliminación */}
      <div className="payno-card rounded-[28px] p-5 space-y-3 bg-white/85 backdrop-blur-xl border border-white/95 shadow-sm">
        <h2 className="text-sm font-bold text-[#1c273a]">
          Categorías registradas ({categorias.length})
        </h2>

        <div className="divide-y divide-slate-200/50">
          {categorias.map((cat) => {
            const estaEditando = editandoId === cat.id;
            const esCatGeneral = esGeneral(cat.nombre);
            const previewEdicion = quitarImagenEdit
              ? null
              : modoIconoEdit === "archivo"
                ? previewArchivoEdit ?? cat.imagen_url ?? null
                : codigoIncrustadoEdit.trim() || cat.imagen_url || null;

            return (
              <div key={cat.id} className="py-3 space-y-3">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-white border border-slate-200/70 flex items-center justify-center shrink-0 shadow-2xs">
                      <VisualIconoCategoria
                        categoria={estaEditando ? nombreEdit || cat.nombre : cat.nombre}
                        imagenUrl={estaEditando ? previewEdicion : cat.imagen_url}
                        className="w-5 h-5"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-[#1c273a] truncate">
                        {cat.nombre}
                      </p>
                      <span className="text-[10px] text-slate-400">
                        {cat.imagen_url
                          ? cat.imagen_url.startsWith("http")
                            ? "Archivo PNG/SVG"
                            : "Ícono incrustado"
                          : "Ícono base"}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        estaEditando ? cancelarEdicion() : iniciarEdicion(cat)
                      }
                      className="w-8 h-8 rounded-full bg-white hover:bg-slate-100 border border-slate-200/80 text-[#2f4364] flex items-center justify-center transition active:scale-95"
                      title={estaEditando ? "Cancelar edición" : "Editar categoría"}
                    >
                      {estaEditando ? (
                        <X className="w-4 h-4" strokeWidth={1.7} />
                      ) : (
                        <Pencil className="w-3.5 h-3.5" strokeWidth={1.7} />
                      )}
                    </button>

                    {!esCatGeneral && (
                      <button
                        type="button"
                        disabled={eliminandoId === cat.id}
                        onClick={() => eliminarCategoria(cat)}
                        className="w-8 h-8 rounded-full bg-white hover:bg-rose-50 border border-slate-200/80 text-slate-500 hover:text-rose-600 flex items-center justify-center transition active:scale-95 disabled:opacity-40"
                        title="Eliminar categoría"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.7} />
                      </button>
                    )}
                  </div>
                </div>

                {estaEditando && (
                  <form
                    onSubmit={(e) => guardarEdicionCategoria(e, cat)}
                    className="rounded-2xl bg-slate-50/95 border border-slate-200/80 p-3.5 space-y-3"
                  >
                    {!esCatGeneral && (
                      <div className="space-y-1">
                        <label className="block text-[11px] font-semibold text-[#1c273a]">
                          Nombre de la categoría
                        </label>
                        <input
                          type="text"
                          required
                          value={nombreEdit}
                          onChange={(e) => setNombreEdit(e.target.value)}
                          className="w-full px-3.5 py-2 bg-white border border-slate-200/80 rounded-xl text-xs text-[#1c273a] focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
                        />
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setModoIconoEdit("archivo")}
                        className={`py-2 px-2.5 rounded-xl border text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition ${
                          modoIconoEdit === "archivo"
                            ? "bg-[#1c273a] text-white border-[#1c273a]"
                            : "bg-white text-slate-600 border-slate-200/80"
                        }`}
                      >
                        <Upload className="w-3 h-3" strokeWidth={1.7} />
                        <span>Subir PNG / SVG</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setModoIconoEdit("incrustado")}
                        className={`py-2 px-2.5 rounded-xl border text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition ${
                          modoIconoEdit === "incrustado"
                            ? "bg-[#1c273a] text-white border-[#1c273a]"
                            : "bg-white text-slate-600 border-slate-200/80"
                        }`}
                      >
                        <Code2 className="w-3 h-3" strokeWidth={1.7} />
                        <span>Incrustado</span>
                      </button>
                    </div>

                    {modoIconoEdit === "archivo" ? (
                      <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-dashed border-slate-300 bg-white cursor-pointer text-[11px]">
                        <span className="font-medium text-[#1c273a] truncate">
                          {archivoIconoEdit
                            ? archivoIconoEdit.name
                            : "Cambiar archivo PNG o SVG"}
                        </span>
                        <span className="text-[#2f4364] font-semibold shrink-0">
                          Elegir
                        </span>
                        <input
                          type="file"
                          accept=".png,.svg,image/png,image/svg+xml"
                          onChange={manejarCambioArchivoEdit}
                          className="hidden"
                        />
                      </label>
                    ) : (
                      <div className="space-y-1.5">
                        <textarea
                          rows={2}
                          placeholder="<svg>...</svg> o data:image/..."
                          value={codigoIncrustadoEdit}
                          onChange={(e) => {
                            setQuitarImagenEdit(false);
                            setCodigoIncrustadoEdit(e.target.value);
                          }}
                          className="w-full px-3 py-2 bg-white border border-slate-200/80 rounded-xl text-[11px] font-mono text-[#1c273a] focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
                        />
                        <label className="inline-block px-2.5 py-1 rounded-full bg-slate-200/80 hover:bg-slate-200 text-slate-700 text-[10px] font-semibold cursor-pointer">
                          Convertir PNG/SVG a incrustado
                          <input
                            type="file"
                            accept=".png,.svg,image/png,image/svg+xml"
                            onChange={(e) =>
                              convertirArchivoAIncustradoRapido(e, "editar")
                            }
                            className="hidden"
                          />
                        </label>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1">
                      {(cat.imagen_url || previewEdicion) && (
                        <button
                          type="button"
                          onClick={() => {
                            setQuitarImagenEdit(true);
                            setArchivoIconoEdit(null);
                            if (previewArchivoEdit) {
                              URL.revokeObjectURL(previewArchivoEdit);
                              setPreviewArchivoEdit(null);
                            }
                            setCodigoIncrustadoEdit("");
                          }}
                          className="text-[11px] font-semibold text-rose-600 hover:underline"
                        >
                          Quitar imagen/ícono
                        </button>
                      )}

                      <div className="flex items-center gap-2 ml-auto">
                        <button
                          type="button"
                          onClick={cancelarEdicion}
                          className="px-3 py-1.5 rounded-full bg-white border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          disabled={guardandoEdit}
                          className="payno-btn-primary px-3.5 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-40"
                        >
                          <Check className="w-3.5 h-3.5" strokeWidth={1.8} />
                          <span>{guardandoEdit ? "Guardando..." : "Guardar"}</span>
                        </button>
                      </div>
                    </div>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}