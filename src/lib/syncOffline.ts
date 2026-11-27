import { supabase } from "./supabase";
import {
  eliminarDeColaOffline,
  obtenerColaOffline,
  type AccionOffline,
} from "./offlineDb";

let sincronizando = false;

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
    const { data: venta, error: errVenta } = await supabase
      .from("ventas")
      .insert({
        sesion_caja_id: op.payload.sesion_caja_id,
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

    await Promise.all([
      supabase.from("detalle_ventas").insert(detalles),
      ...op.payload.detalles.map((d) =>
        supabase.rpc("descontar_stock", {
          p_id: d.producto_id,
          p_cantidad: d.cantidad,
        }),
      ),
    ]);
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
    }
  } finally {
    sincronizando = false;
  }

  return procesados;
}
