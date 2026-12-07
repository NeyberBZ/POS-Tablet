import { supabase } from "./supabase";
import { getUsuarioActual } from "./auth";
import {
  eliminarDeColaOffline,
  obtenerColaOffline,
  type AccionOffline,
} from "./offlineDb";

let sincronizando = false;

function resolverUsuarioId(payloadUsuarioId?: string | null): string | null {
  if (payloadUsuarioId && String(payloadUsuarioId).trim().length > 0) {
    return String(payloadUsuarioId).trim();
  }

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

async function ejecutarOperacion(op: AccionOffline): Promise<void> {
  if (op.tipo === "INSERT_GASTO") {
    const { error } = await supabase.from("gastos").insert({
      sesion_caja_id: op.payload.sesion_caja_id,
      descripcion: op.payload.descripcion,
      monto: op.payload.monto,
      categoria: op.payload.categoria,
    });
    if (error) throw error;
    return;
  }

  if (op.tipo === "AJUSTE_STOCK") {
    const { error } = await supabase.rpc("ajustar_stock_manual", {
      p_producto_id: op.payload.p_producto_id,
      p_nuevo_stock: op.payload.p_nuevo_stock,
      p_diferencia: op.payload.p_diferencia,
      p_motivo: op.payload.p_motivo,
    });
    if (error) throw error;
    return;
  }

  if (op.tipo === "INSERT_VENTA") {
    const usuarioId = resolverUsuarioId(op.payload.usuario_id);

    const { data: venta, error: errVenta } = await supabase
      .from("ventas")
      .insert({
        sesion_caja_id: op.payload.sesion_caja_id,
        usuario_id: usuarioId,
        descuento: Number(op.payload.descuento) || 0,
        total: op.payload.total,
        metodo_pago: op.payload.metodo_pago,
      })
      .select("id")
      .single();

    if (errVenta || !venta) throw errVenta;

    const detalles = op.payload.detalles.map((d) => ({
      venta_id: venta.id,
      producto_id: d.producto_id,
      cantidad: d.cantidad,
      precio_unitario: d.precio_unitario,
    }));

    const resultados = await Promise.all([
      supabase.from("detalle_ventas").insert(detalles),
      ...op.payload.detalles.map((d) =>
        supabase.rpc("descontar_stock", {
          p_id: d.producto_id,
          p_cantidad: d.cantidad,
        }),
      ),
    ]);

    const errorSecundario = resultados.find((r) => r.error)?.error;
    if (errorSecundario) throw errorSecundario;
  }

  if (op.tipo === "UPDATE_PRODUCTO") {
    const { error } = await supabase
      .from("productos")
      .update({
        sku: op.payload.sku,
        nombre: op.payload.nombre,
        categoria: op.payload.categoria,
        precio_venta: op.payload.precio_venta,
        costo: op.payload.costo,
        stock_minimo: op.payload.stock_minimo,
        imagen_url: op.payload.imagen_url,
      })
      .eq("id", op.payload.id);
    if (error) throw error;
    return;
  }

  if (op.tipo === "DELETE_PRODUCTO") {
    const { error } = await supabase
      .from("productos")
      .update({ activo: false })
      .eq("id", op.payload.id);
    if (error) throw error;
    return;
  }
}

export async function sincronizarColaOffline(): Promise<number> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return 0;
  if (sincronizando) return 0;

  sincronizando = true;
  let procesados = 0;

  try {
    const pendientes = await obtenerColaOffline();
    for (const op of pendientes) {
      if (!op.id) continue;
      try {
        await ejecutarOperacion(op);
        await eliminarDeColaOffline(op.id);
        procesados++;
      } catch {
        // Si sigue sin conexión o falla la red, detiene para reintentar luego
        break;
      }
    }

    if (procesados > 0) {
      sessionStorage.removeItem("pos_productos_cache");
      sessionStorage.removeItem("stock_productos_cache");
      sessionStorage.removeItem("almacen_productos_cache");
      sessionStorage.removeItem("caja_resumen_cache");
      sessionStorage.removeItem("gastos_turno_cache");
      sessionStorage.removeItem("ventas_cache_turno");
      sessionStorage.removeItem("ventas_cache_todas");

      try {
        for (let i = sessionStorage.length - 1; i >= 0; i--) {
          const clave = sessionStorage.key(i);
          if (clave && clave.startsWith("ventas_pos_")) {
            sessionStorage.removeItem(clave);
          }
        }
      } catch {}
    }
  } finally {
    sincronizando = false;
  }

  return procesados;
}
