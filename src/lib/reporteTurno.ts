export type FormatoReporteImagen = "webp" | "jpeg";

export interface DatosReporteTurno {
  titulo?: string;
  usuarioNombre?: string | null;
  usuarioRol?: string | null;
  sesionId?: string | null;
  fechaApertura?: string | null;
  fechaCierre?: string | null;
  montoInicial: number;
  ventasEfectivo: number;
  ventasDigitales: number;
  totalVentas: number;
  gastos: number;
  esperadoEfectivo: number;
  montoReal?: number | null;
  diferencia?: number | null;
  desgloseMetodos?: Array<{ etiqueta: string; monto: number }>;
}

function formatearFechaHora(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("es-PE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function dibujarRectRedondeado(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function generarBlobReporteTurno(
  datos: DatosReporteTurno,
  formato: FormatoReporteImagen = "webp",
  calidad = 0.92,
): Promise<{
  blob: Blob;
  mimeType: string;
  extension: string;
  nombreArchivo: string;
}> {
  const ancho = 720;
  const metodos = datos.desgloseMetodos ?? [];
  const altoBase = 560;
  const altoExtra = metodos.length * 34;
  const alto = altoBase + altoExtra;

  const canvas = document.createElement("canvas");
  canvas.width = ancho;
  canvas.height = alto;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("No se pudo inicializar el contexto del canvas.");
  }

  // Fondo general
  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(0, 0, ancho, alto);

  // Tarjeta principal
  dibujarRectRedondeado(ctx, 28, 28, ancho - 56, alto - 56, 28);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#e2e8f0";
  ctx.stroke();

  // Encabezado
  ctx.fillStyle = "#1c273a";
  ctx.font = "bold 26px system-ui, -apple-system, sans-serif";
  ctx.fillText(datos.titulo || "REPORTE DE TURNO", 56, 76);

  ctx.fillStyle = "#64748b";
  ctx.font = "500 15px system-ui, -apple-system, sans-serif";
  const nombreUsuario = datos.usuarioNombre || "Usuario";
  const rolTexto = datos.usuarioRol ? ` (${datos.usuarioRol})` : "";
  ctx.fillText(`Usuario: ${nombreUsuario}${rolTexto}`, 56, 105);
  ctx.fillText(
    `Apertura: ${formatearFechaHora(datos.fechaApertura)}  ·  Generado: ${formatearFechaHora(new Date().toISOString())}`,
    56,
    130,
  );

  // Línea separadora
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(56, 150);
  ctx.lineTo(ancho - 56, 150);
  ctx.stroke();

  // Bloque destacado: Total Ventas y Efectivo Esperado
  dibujarRectRedondeado(ctx, 56, 170, (ancho - 128) / 2, 92, 18);
  ctx.fillStyle = "#f8fafc";
  ctx.fill();
  ctx.strokeStyle = "#e2e8f0";
  ctx.stroke();

  ctx.fillStyle = "#64748b";
  ctx.font = "600 13px system-ui, -apple-system, sans-serif";
  ctx.fillText("TOTAL VENTAS DEL TURNO", 74, 198);
  ctx.fillStyle = "#1c273a";
  ctx.font = "bold 26px system-ui, -apple-system, sans-serif";
  ctx.fillText(`S/ ${Number(datos.totalVentas || 0).toFixed(2)}`, 74, 236);

  const xDer = 56 + (ancho - 128) / 2 + 16;
  dibujarRectRedondeado(ctx, xDer, 170, (ancho - 128) / 2, 92, 18);
  ctx.fillStyle = "#eef2ff";
  ctx.fill();
  ctx.strokeStyle = "#c7d2fe";
  ctx.stroke();

  ctx.fillStyle = "#3730a3";
  ctx.font = "600 13px system-ui, -apple-system, sans-serif";
  ctx.fillText("EFECTIVO ESPERADO EN CAJA", xDer + 18, 198);
  ctx.fillStyle = "#1e1b4b";
  ctx.font = "bold 26px system-ui, -apple-system, sans-serif";
  ctx.fillText(
    `S/ ${Number(datos.esperadoEfectivo || 0).toFixed(2)}`,
    xDer + 18,
    236,
  );

  // Resumen numérico
  let yCursor = 296;
  const filasBase: Array<{ label: string; valor: string; color?: string }> = [
    {
      label: "Monto inicial (base)",
      valor: `S/ ${Number(datos.montoInicial || 0).toFixed(2)}`,
    },
    {
      label: "Ventas en efectivo",
      valor: `+S/ ${Number(datos.ventasEfectivo || 0).toFixed(2)}`,
      color: "#059669",
    },
    {
      label: "Pagos digitales / otros",
      valor: `+S/ ${Number(datos.ventasDigitales || 0).toFixed(2)}`,
      color: "#4f46e5",
    },
    {
      label: "Gastos registrados",
      valor: `-S/ ${Number(datos.gastos || 0).toFixed(2)}`,
      color: "#dc2626",
    },
  ];

  ctx.font = "500 15px system-ui, -apple-system, sans-serif";
  for (const fila of filasBase) {
    ctx.fillStyle = "#475569";
    ctx.fillText(fila.label, 56, yCursor);
    ctx.fillStyle = fila.color || "#1c273a";
    ctx.font = "bold 15px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(fila.valor, ancho - 56, yCursor);
    ctx.textAlign = "left";
    ctx.font = "500 15px system-ui, -apple-system, sans-serif";
    yCursor += 30;
  }

  // Desglose por método de pago si existe
  if (metodos.length > 0) {
    yCursor += 6;
    ctx.strokeStyle = "#e2e8f0";
    ctx.beginPath();
    ctx.moveTo(56, yCursor - 14);
    ctx.lineTo(ancho - 56, yCursor - 14);
    ctx.stroke();

    ctx.fillStyle = "#1c273a";
    ctx.font = "bold 14px system-ui, -apple-system, sans-serif";
    ctx.fillText("Desglose por método de pago", 56, yCursor + 4);
    yCursor += 28;

    for (const m of metodos) {
      ctx.fillStyle = "#64748b";
      ctx.font = "500 14px system-ui, -apple-system, sans-serif";
      ctx.fillText(m.etiqueta, 68, yCursor);

      ctx.fillStyle = "#1c273a";
      ctx.font = "600 14px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(
        `S/ ${Number(m.monto || 0).toFixed(2)}`,
        ancho - 56,
        yCursor,
      );
      ctx.textAlign = "left";
      yCursor += 34;
    }
  }

  // Arqueo / cierre si está disponible
  if (typeof datos.montoReal === "number" && !Number.isNaN(datos.montoReal)) {
    const dif = Number(datos.diferencia ?? 0);
    yCursor += 4;
    ctx.fillStyle = "#1c273a";
    ctx.font = "bold 14px system-ui, -apple-system, sans-serif";
    ctx.fillText(
      `Conteo físico: S/ ${datos.montoReal.toFixed(2)}  ·  Diferencia: ${dif > 0 ? "+" : ""}S/ ${dif.toFixed(2)}`,
      56,
      yCursor,
    );
  }

  const mimeType = formato === "jpeg" ? "image/jpeg" : "image/webp";
  const extension = formato === "jpeg" ? "jpg" : "webp";
  const fechaSlug = new Date().toISOString().slice(0, 10);
  const usuarioSlug = (datos.usuarioNombre || "usuario")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const nombreArchivo = `reporte-turno-${usuarioSlug || "turno"}-${fechaSlug}.${extension}`;

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error("No se pudo generar la imagen del reporte."));
      },
      mimeType,
      calidad,
    );
  });

  return { blob, mimeType, extension, nombreArchivo };
}

export async function compartirODescargarReporteTurno(
  datos: DatosReporteTurno,
  formato: FormatoReporteImagen = "webp",
): Promise<"compartido" | "descargado"> {
  const { blob, mimeType, nombreArchivo } = await generarBlobReporteTurno(
    datos,
    formato,
  );
  const archivo = new File([blob], nombreArchivo, { type: mimeType });

  if (
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [archivo] })
  ) {
    await navigator.share({
      title: datos.titulo || "Reporte de Turno",
      text: `Reporte de turno - ${datos.usuarioNombre || "Usuario"}`,
      files: [archivo],
    });
    return "compartido";
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombreArchivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return "descargado";
}
