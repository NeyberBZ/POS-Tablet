import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { cerrarSesion, getUsuarioActual } from "../lib/auth";
import { toast } from "sonner";
import { FolderPlus, Tag, LogOut } from "lucide-react";

interface CategoriaItem {
  id: string;
  nombre: string;
  activa?: boolean;
}

export default function CategoriasView() {
  const usuario = getUsuarioActual();
  const [categorias, setCategorias] = useState<CategoriaItem[]>([
    { id: "general", nombre: "General", activa: true },
  ]);
  const [nombre, setNombre] = useState("");
  const [guardando, setGuardando] = useState(false);

  async function cargarCategorias() {
    const { data, error } = await supabase
      .from("categorias")
      .select("id, nombre, activa")
      .eq("activa", true)
      .order("nombre");

    if (!error && Array.isArray(data) && data.length > 0) {
      setCategorias(data);
    }
  }

  useEffect(() => {
    cargarCategorias();
  }, []);

  async function crearCategoria(e: React.FormEvent) {
    e.preventDefault();
    const limpio = nombre.trim();
    if (!limpio || guardando) return;

    setGuardando(true);
    try {
      const { data, error } = await supabase
        .from("categorias")
        .insert({ nombre: limpio, activa: true })
        .select("id, nombre, activa")
        .single();

      if (error) throw error;

      if (data) {
        setCategorias((prev) =>
          [...prev.filter((c) => c.id !== data.id), data].sort((a, b) =>
            a.nombre.localeCompare(b.nombre),
          ),
        );
      }
      setNombre("");
      toast.success(`Categoría "${limpio}" creada.`);
    } catch (err) {
      console.error(err);
      toast.error(
        "No se pudo crear la categoría (revisa si ya existe o tu conexión).",
      );
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs text-slate-500">Catálogo</p>
          <h1 className="text-xl font-bold text-[#1c273a]">Categorías</h1>
        </div>

        <div className="flex items-center gap-2">
          <a
            href="/almacen"
            className="payno-card px-3.5 py-1.5 rounded-full text-xs font-semibold text-[#2f4364]"
          >
            Ir a Almacén
          </a>
          <button
            type="button"
            onClick={cerrarSesion}
            className="payno-card w-9 h-9 rounded-full flex items-center justify-center text-slate-500 hover:text-red-600 transition"
            title="Bloquear POS"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      <form
        onSubmit={crearCategoria}
        className="payno-card rounded-[28px] p-5 space-y-3"
      >
        <label className="block text-xs font-semibold text-[#1c273a]">
          Nueva categoría
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            required
            placeholder="Ej. Bebidas, Snacks, Limpieza..."
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            className="flex-1 px-4 py-3 bg-white/90 border border-white rounded-2xl text-sm text-[#1c273a] focus:outline-none focus:ring-2 focus:ring-[#3B5277]/30"
          />
          <button
            type="submit"
            disabled={guardando}
            className="payno-btn-primary px-5 py-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 active:scale-95 transition disabled:opacity-40"
          >
            <FolderPlus className="w-4 h-4" strokeWidth={1.5} />
            {guardando ? "Guardando..." : "Crear"}
          </button>
        </div>
        <p className="text-[11px] text-slate-500">
          Por ahora, los productos nuevos se asignan automáticamente a{" "}
          <strong>General</strong>. Rol activo: {usuario?.rol ?? "usuario"}.
        </p>
      </form>

      <div className="payno-card rounded-[28px] p-5 space-y-3">
        <h2 className="text-sm font-bold text-[#1c273a]">
          Categorías registradas ({categorias.length})
        </h2>
        <div className="divide-y divide-slate-200/50">
          {categorias.map((cat) => (
            <div
              key={cat.id}
              className="py-3 flex items-center justify-between text-xs"
            >
              <span className="inline-flex items-center gap-2 font-semibold text-[#1c273a]">
                <Tag className="w-3.5 h-3.5 text-[#2f4364]" strokeWidth={1.5} />
                {cat.nombre}
              </span>
              {cat.nombre.toLowerCase() === "general" && (
                <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-medium">
                  Por defecto en productos
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
