import { supabase } from "./supabase";

async function comprimirImagen(file: File, maxWidth = 600): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.src = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxWidth / img.width);
      const canvas = document.createElement("canvas");
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      const ctx = canvas.getContext("2d");
      ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) =>
          blob ? resolve(blob) : reject(new Error("Error al comprimir")),
        "image/webp",
        0.78,
      );
    };
    img.onerror = reject;
  });
}

export async function subirFotoProducto(file: File): Promise<string> {
  const blob = await comprimirImagen(file);
  const nombreArchivo = `${crypto.randomUUID()}.webp`;

  const { error } = await supabase.storage
    .from("productos")
    .upload(nombreArchivo, blob, { contentType: "image/webp", upsert: false });

  if (error) throw error;

  const { data } = supabase.storage
    .from("productos")
    .getPublicUrl(nombreArchivo);
  return data.publicUrl;
}
