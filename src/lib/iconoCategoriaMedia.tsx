import { supabase } from "./supabase";
import { IconoCategoria } from "./iconosCategoria";

export type ModoIconoCategoria = "archivo" | "incrustado";

function esSvgCrudo(valor: string): boolean {
  const limpio = valor.trim();
  return limpio.startsWith("<svg") && limpio.includes("</svg>");
}

function esDataUriImagen(valor: string): boolean {
  return valor.trim().startsWith("data:image/");
}

function esUrlImagen(valor: string): boolean {
  const limpio = valor.trim();
  return (
    limpio.startsWith("http://") ||
    limpio.startsWith("https://") ||
    limpio.startsWith("/")
  );
}

/**
 * Sube un archivo PNG o SVG a Supabase Storage y devuelve su URL pública.
 */
export async function subirArchivoIconoCategoria(file: File): Promise<string> {
  const tipo = file.type.toLowerCase();
  const nombreLower = file.name.toLowerCase();
  const esSvg = tipo === "image/svg+xml" || nombreLower.endsWith(".svg");
  const esPng = tipo === "image/png" || nombreLower.endsWith(".png");

  if (!esSvg && !esPng) {
    throw new Error("Solo se permiten archivos en formato PNG o SVG.");
  }

  const extension = esSvg ? "svg" : "png";
  const contentType = esSvg ? "image/svg+xml" : "image/png";
  const ruta = `${crypto.randomUUID()}.${extension}`;

  const { error } = await supabase.storage
    .from("categorias")
    .upload(ruta, file, {
      contentType,
      upsert: false,
    });

  if (error) throw error;

  const { data } = supabase.storage.from("categorias").getPublicUrl(ruta);
  return data.publicUrl;
}

/**
 * Convierte un archivo PNG o SVG a data URI para guardarlo incrustado en la base de datos.
 */
export async function archivoAIncustradoDataUri(file: File): Promise<string> {
  const tipo = file.type.toLowerCase();
  const nombreLower = file.name.toLowerCase();
  const esSvg = tipo === "image/svg+xml" || nombreLower.endsWith(".svg");
  const esPng = tipo === "image/png" || nombreLower.endsWith(".png");

  if (!esSvg && !esPng) {
    throw new Error("Solo se permiten archivos PNG o SVG para incrustar.");
  }

  if (esSvg) {
    const textoSvg = await file.text();
    const limpio = textoSvg.trim();
    if (!limpio.startsWith("<svg")) {
      throw new Error("El archivo SVG no contiene una etiqueta <svg> válida.");
    }
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(limpio)}`;
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("No se pudo leer el archivo PNG."));
      }
    };
    reader.onerror = () => reject(new Error("Error al leer el archivo PNG."));
    reader.readAsDataURL(file);
  });
}

/**
 * Renderiza la imagen o ícono de referencia de una categoría.
 * Soporta: URL, data:image/png, data:image/svg+xml, <svg>...</svg> incrustado o ícono Lucide de respaldo.
 */
export function VisualIconoCategoria({
  categoria,
  imagenUrl,
  className = "w-5 h-5",
}: {
  categoria: string;
  imagenUrl?: string | null;
  className?: string;
}) {
  const valor = (imagenUrl ?? "").trim();

  if (valor && (esUrlImagen(valor) || esDataUriImagen(valor))) {
    return (
      <img
        src={valor}
        alt={categoria}
        className={`${className} object-contain shrink-0 rounded-md`}
      />
    );
  }

  if (valor && esSvgCrudo(valor)) {
    const dataUriSvg = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(valor)}`;
    return (
      <img
        src={dataUriSvg}
        alt={categoria}
        className={`${className} object-contain shrink-0 rounded-md`}
      />
    );
  }

  return <IconoCategoria categoria={categoria} className={className} />;
}