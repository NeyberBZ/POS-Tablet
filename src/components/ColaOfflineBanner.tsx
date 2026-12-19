import { useCallback, useEffect, useState } from "react";
import {
  eliminarOperacionOffline,
  obtenerResumenColaOffline,
  reintentarOperacionesRevision,
  type OperacionOffline,
  type ResumenColaOffline,
} from "../lib/offlineDb";
import { sincronizarColaOffline } from "../lib/syncOffline";
import { getUsuarioActual } from "../lib/auth";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

interface ColaOfflineBannerProps {
  onSyncCompleta?: () => void | Promise<void>;
  className?: string;
}

const ETIQUETA_TIPO: Record<OperacionOffline["tipo"], string> = {
  ABRIR_CAJA: "Apertura de caja",
  INSERT_VENTA: "Venta",
  INSERT_GASTO: "Gasto",
  CERRAR_CAJA: "Cierre de caja",
};

function formatearMontoOp(op: OperacionOffline): string {
  const payload = op.payload || {};
  const monto = payload.total ?? payload.monto ?? payload.monto_inicial;
  const num = Number(monto);
  return Number.isFinite(num) && num > 0 ? ` · S/ ${num.toFixed(2)}` : "";
}

export default function ColaOfflineBanner({
  onSyncCompleta,
  className = "",
}: ColaOfflineBannerProps) {
  const esAdmin = getUsuarioActual()?.rol === "admin";
  const [resumen, setResumen] = useState<ResumenColaOffline>({
    pendientes: 0,
    procesando: 0,
    enRevision: 0,
    total: 0,
    items: [],
  });
  const [sincronizando, setSincronizando] = useState(false);
  const [expandido, setExpandido] = useState(false);

  const refrescarCola = useCallback(async () => {
    const estado = await obtenerResumenColaOffline();
    setResumen(estado);
  }, []);

  useEffect(() => {
    refrescarCola();

    const onActualizada = () => {
      refrescarCola();
    };
    const onOnline = async () => {
      await refrescarCola();
    };

    window.addEventListener("pos:cola-actualizada", onActualizada);
    window.addEventListener("pos:sync-offline", onActualizada);
    window.addEventListener("online", onOnline);

    return () => {
      window.removeEventListener("pos:cola-actualizada", onActualizada);
      window.removeEventListener("pos:sync-offline", onActualizada);
      window.removeEventListener("online", onOnline);
    };
  }, [refrescarCola]);

  async function handleReintentar() {
    if (sincronizando) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      toast.warning("Sin conexión a internet para sincronizar.");
      return;
    }

    setSincronizando(true);
    try {
      await reintentarOperacionesRevision();
      const resultado = await sincronizarColaOffline();
      await refrescarCola();

      if (resultado.enRevision > 0) {
        toast.warning(
          `Quedan ${resultado.enRevision} operación(es) en revisión por conflicto.`,
        );
      } else if (resultado.procesadas > 0) {
        toast.success(
          `Se sincronizaron ${resultado.procesadas} operación(es) pendiente(s).`,
        );
      } else {
        toast.info("Cola offline revisada.");
      }

      if (onSyncCompleta) {
        await onSyncCompleta();
      }
    } catch (err) {
      console.error("Error al reintentar cola offline:", err);
      toast.error("No se pudo sincronizar la cola offline.");
    } finally {
      setSincronizando(false);
    }
  }

  async function handleDescartar(op: OperacionOffline) {
    if (!esAdmin) {
      toast.warning("Solo el administrador puede descartar conflictos.");
      return;
    }
    await eliminarOperacionOffline(op.id);
    await refrescarCola();
    toast.info(`Se descartó "${ETIQUETA_TIPO[op.tipo]}" de la cola.`);
  }

  if (resumen.total === 0) return null;

  const hayConflictos = resumen.enRevision > 0;
  const opsEnRevision = resumen.items.filter(
    (o) => o.estado === "requiere_revision",
  );

  return (
    <div
      className={`rounded-[24px] border p-3.5 sm:p-4 space-y-2.5 shadow-2xs ${
        hayConflictos
          ? "bg-rose-50/90 border-rose-200/90 text-rose-900"
          : "bg-amber-50/90 border-amber-200/90 text-amber-900"
      } ${className}`}
    >
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
              hayConflictos
                ? "bg-rose-100 text-rose-700"
                : "bg-amber-100 text-amber-700"
            }`}
          >
            <AlertTriangle className="w-4 h-4" strokeWidth={1.8} />
          </span>

          <div className="min-w-0">
            <p className="text-xs font-bold truncate">
              {hayConflictos
                ? `${resumen.enRevision} operación(es) requieren revisión`
                : `${resumen.pendientes + resumen.procesando} operación(es) pendientes de sync`}
            </p>
            <p className="text-[11px] opacity-80 truncate">
              {resumen.pendientes} pendiente(s) · {resumen.enRevision} en
              conflicto
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={sincronizando}
            onClick={handleReintentar}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition active:scale-95 disabled:opacity-50 ${
              hayConflictos
                ? "bg-rose-700 hover:bg-rose-800 text-white"
                : "bg-[#1c273a] hover:bg-[#2f4364] text-white"
            }`}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${sincronizando ? "animate-spin" : ""}`}
              strokeWidth={1.8}
            />
            {sincronizando ? "Sincronizando..." : "Reintentar ahora"}
          </button>

          {hayConflictos && (
            <button
              type="button"
              onClick={() => setExpandido((prev) => !prev)}
              className="w-8 h-8 rounded-full bg-white/80 hover:bg-white border border-rose-200/80 flex items-center justify-center text-rose-700 transition"
              title="Ver detalles de conflicto"
            >
              {expandido ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>
          )}
        </div>
      </div>

      {hayConflictos && expandido && (
        <div className="rounded-2xl bg-white/85 border border-rose-200/70 divide-y divide-rose-100 overflow-hidden">
          {opsEnRevision.map((op) => (
            <div
              key={op.id}
              className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
            >
              <div className="min-w-0">
                <p className="font-semibold text-[#1c273a] truncate">
                  {ETIQUETA_TIPO[op.tipo]}
                  {formatearMontoOp(op)}
                </p>
                <p className="text-[11px] text-rose-600 truncate">
                  {op.ultimoError || "Conflicto al sincronizar con Supabase"}
                </p>
              </div>

              {esAdmin && (
                <button
                  type="button"
                  onClick={() => handleDescartar(op)}
                  className="px-2.5 py-1 rounded-full bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 transition"
                  title="Descartar operación"
                >
                  <Trash2 className="w-3 h-3" />
                  Descartar
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}