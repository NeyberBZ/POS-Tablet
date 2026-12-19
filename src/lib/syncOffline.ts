import { supabase } from "./supabase";
import {
  actualizarOperacionOffline,
  eliminarOperacionOffline,
  guardarDatoLocal,
  leerColaOffline,
  type OperacionOffline,
} from "./offlineDb";
import { setCajaCache, type SesionCaja } from "./caja";

interface DetalleVentaPayload {
  producto_id: string;
  nombre?: string;
  cantidad: number;
  precio_unitario: number;
}

export interface ResultadoSyncOffline {
  procesadas: number;
  pendientes: number;
  enRevision: number;
}

const PRIORIDAD_TIPO: Record<OperacionOffline["tipo"], number> = {
  ABRIR_CAJA: 1,
  INSERT_VENTA: 2,
  INSERT_GASTO: 2,
  CERRAR_CAJA: 3,
};

let syncEnCurso: Promise<ResultadoSyncOffline> | null = null;

function esErrorNoReintentable(err: unknown): boolean {
  const msg = String((err as { message?: string; code?: string })?.message || "")
    .toLowerCase();
  const code = String((err as { code?: string })?.code || "");

  return (
    code === "23503" || // foreign key violation (ej. producto o sesión inexistente)
    code === "22P02" || // invalid uuid
    msg.includes("stock insuficiente") ||
    msg.includes("insufficient_stock")
  );
}

function resolverSesionId(
  sesionIdRaw: unknown,
  mapaSesiones: Map<string, string>,
): string | null {
  if (typeof sesionIdRaw !== "string" || !sesionIdRaw.trim()) return null;
  const limpio = sesionIdRaw.trim();
  return mapaSesiones.get(limpio) ?? limpio;
}

async function syncAbrirCaja(
  op: OperacionOffline,
  mapaSesiones: Map<string, string>,
): Promise<void> {
  const payload = op.payload;
  const cajaOfflineId =
    typeof payload.caja_offline_id === "string" ? payload.caja_offline_id : null;

  const { data: existente } = await supabase
    .from("sesiones_caja")
    .select("id, fecha_apertura, monto_inicial, estado, abierta_por")
    .eq("client_tx_id", op.client_tx_id)
    .maybeSingle();

  let sesionRemota = existente as SesionCaja | null;

  if (!sesionRemota) {
    const { data, error } = await supabase
      .from("sesiones_caja")
      .insert({
        client_tx_id: op.client_tx_id,
        monto_inicial: Number(payload.monto_inicial) || 0,
        estado: "abierta",
        abierta_por: (payload.abierta_por as string | null) ?? null,
        fecha_apertura:
          (payload.fecha_apertura as string | undefined) ||
          new Date().toISOString(),
      })
      .select("id, fecha_apertura, monto_inicial, estado, abierta_por")
      .single();

    if (error) throw error;
    sesionRemota = data as SesionCaja;
  }

  if (cajaOfflineId && sesionRemota?.id) {
    mapaSesiones.set(cajaOfflineId, sesionRemota.id);
  }
  if (sesionRemota?.id) {
    setCajaCache(sesionRemota);
    await guardarDatoLocal("pos_sesion_cache", sesionRemota);
  }
}

async function syncVentaIdempotente(
  op: OperacionOffline,
  mapaSesiones: Map<string, string>,
): Promise<void> {
  const payload = op.payload;
  const sesionId = resolverSesionId(payload.sesion_caja_id, mapaSesiones);
  if (!sesionId || sesionId.startsWith("offline-")) {
    throw new Error("SESION_CAJA_PENDIENTE");
  }

  const detalles = Array.isArray(payload.detalles)
    ? (payload.detalles as DetalleVentaPayload[])
    : [];

  // 1. Intento idempotente por client_tx_id
  const { error: upsertError } = await supabase.from("ventas").upsert(
    {
      client_tx_id: op.client_tx_id,
      sesion_caja_id: sesionId,
      usuario_id: (payload.usuario_id as string | null) ?? null,
      descuento: Number(payload.descuento) || 0,
      total: Number(payload.total) || 0,
      metodo_pago: String(payload.metodo_pago || "efectivo"),
      created_at:
        (payload.created_at as string | undefined) || new Date().toISOString(),
    },
    { onConflict: "client_tx_id", ignoreDuplicates: true },
  );

  if (upsertError) throw upsertError;

  const { data: ventaRow, error: fetchError } = await supabase
    .from("ventas")
    .select("id")
    .eq("client_tx_id", op.client_tx_id)
    .single();

  if (fetchError || !ventaRow) {
    throw fetchError || new Error("VENTA_NO_ENCONTRADA_TRAS_UPSERT");
  }

  // 2. Evitar duplicar detalle_ventas y descontar stock si ya existían
  const { data: detallesExistentes } = await supabase
    .from("detalle_ventas")
    .select("id")
    .eq("venta_id", ventaRow.id)
    .limit(1);

  const yaTeníaDetalles =
    Array.isArray(detallesExistentes) && detallesExistentes.length > 0;

  if (!yaTeníaDetalles && detalles.length > 0) {
    const { error: errDetalle } = await supabase.from("detalle_ventas").insert(
      detalles.map((d) => ({
        venta_id: ventaRow.id,
        producto_id: d.producto_id,
        cantidad: Number(d.cantidad) || 0,
        precio_unitario: Number(d.precio_unitario) || 0,
      })),
    );
    if (errDetalle) throw errDetalle;

    for (const d of detalles) {
      const { error: errStock } = await supabase.rpc("descontar_stock", {
        p_id: d.producto_id,
        p_cantidad: Number(d.cantidad) || 0,
      });
      if (errStock) throw errStock;
    }
  }
}

async function syncGastoIdempotente(
  op: OperacionOffline,
  mapaSesiones: Map<string, string>,
): Promise<void> {
  const payload = op.payload;
  const sesionId = resolverSesionId(payload.sesion_caja_id, mapaSesiones);

  const { error: upsertError } = await supabase.from("gastos").upsert(
    {
      client_tx_id: op.client_tx_id,
      sesion_caja_id:
        sesionId && !sesionId.startsWith("offline-") ? sesionId : null,
      usuario_id: (payload.usuario_id as string | null) ?? null,
      descripcion: String(payload.descripcion || "Gasto"),
      categoria: String(payload.categoria || "Operativo"),
      monto: Number(payload.monto) || 0,
      metodo_pago: String(payload.metodo_pago || "efectivo"),
      created_at:
        (payload.created_at as string | undefined) || new Date().toISOString(),
    },
    { onConflict: "client_tx_id", ignoreDuplicates: true },
  );

  if (upsertError) throw upsertError;
}

async function syncCerrarCaja(
  op: OperacionOffline,
  mapaSesiones: Map<string, string>,
): Promise<void> {
  const payload = op.payload;
  const sesionId = resolverSesionId(payload.sesion_id, mapaSesiones);
  if (!sesionId || sesionId.startsWith("offline-")) {
    throw new Error("SESION_CAJA_PENDIENTE");
  }

  const { error } = await supabase
    .from("sesiones_caja")
    .update({
      fecha_cierre:
        (payload.fecha_cierre as string | undefined) ||
        new Date().toISOString(),
      monto_final_esperado: Number(payload.monto_final_esperado) || 0,
      monto_final_real: Number(payload.monto_final_real) || 0,
      diferencia: Number(payload.diferencia) || 0,
      estado: "cerrada",
    })
    .eq("id", sesionId);

  if (error) throw error;
}

export async function sincronizarColaOffline(): Promise<ResultadoSyncOffline> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    const cola = await leerColaOffline();
    return {
      procesadas: 0,
      pendientes: cola.filter((o) => o.estado === "pendiente").length,
      enRevision: cola.filter((o) => o.estado === "requiere_revision").length,
    };
  }

  if (syncEnCurso) return syncEnCurso;

  syncEnCurso = (async () => {
    const cola = await leerColaOffline();
    const ordenadas = [...cola].sort((a, b) => {
      const prio = PRIORIDAD_TIPO[a.tipo] - PRIORIDAD_TIPO[b.tipo];
      if (prio !== 0) return prio;
      return a.created_at.localeCompare(b.created_at);
    });

    const mapaSesiones = new Map<string, string>();
    let procesadas = 0;

    for (const op of ordenadas) {
      if (op.estado === "requiere_revision") continue;

      const intentos = (op.intentos || 0) + 1;
      await actualizarOperacionOffline(op.id, {
        estado: "procesando",
        intentos,
      });

      try {
        if (op.tipo === "ABRIR_CAJA") {
          await syncAbrirCaja(op, mapaSesiones);
        } else if (op.tipo === "INSERT_VENTA") {
          await syncVentaIdempotente(op, mapaSesiones);
        } else if (op.tipo === "INSERT_GASTO") {
          await syncGastoIdempotente(op, mapaSesiones);
        } else if (op.tipo === "CERRAR_CAJA") {
          await syncCerrarCaja(op, mapaSesiones);
        }

        await eliminarOperacionOffline(op.id);
        procesadas += 1;
      } catch (err) {
        const mensaje =
          (err as { message?: string })?.message || "ERROR_SYNC_OFFLINE";
        const estadoFinal: OperacionOffline["estado"] = esErrorNoReintentable(
          err,
        )
          ? "requiere_revision"
          : "pendiente";

        await actualizarOperacionOffline(op.id, {
          estado: estadoFinal,
          intentos,
          ultimoError: mensaje,
        });
      }
    }

    const restante = await leerColaOffline();
    if (procesadas > 0) {
      try {
        sessionStorage.removeItem("caja_resumen_cache");
        sessionStorage.removeItem("stock_productos_cache");
        sessionStorage.removeItem("pos_productos_cache");
      } catch {}
    }

    return {
      procesadas,
      pendientes: restante.filter((o) => o.estado === "pendiente").length,
      enRevision: restante.filter((o) => o.estado === "requiere_revision")
        .length,
    };
  })().finally(() => {
    syncEnCurso = null;
  });

  return syncEnCurso;
}