export type TipoOperacionOffline =
  | "ABRIR_CAJA"
  | "INSERT_VENTA"
  | "INSERT_GASTO"
  | "CERRAR_CAJA";

export type EstadoOperacionOffline =
  | "pendiente"
  | "procesando"
  | "requiere_revision";

export interface OperacionOffline {
  id: string;
  client_tx_id: string;
  tipo: TipoOperacionOffline;
  payload: Record<string, unknown>;
  created_at: string;
  estado: EstadoOperacionOffline;
  intentos: number;
  ultimoError: string | null;
}

export interface NuevaOperacionOffline {
  id?: string;
  client_tx_id?: string;
  tipo: TipoOperacionOffline;
  payload: Record<string, unknown>;
  created_at?: string;
}

export interface ResumenColaOffline {
  pendientes: number;
  procesando: number;
  enRevision: number;
  total: number;
  items: OperacionOffline[];
}

const DB_NAME = "pos_offline_db";
const DB_VERSION = 2;
const STORE_KV = "kv_store";
const STORE_COLA = "cola_operaciones";

function generarUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `tx-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function abrirDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("INDEXEDDB_NO_DISPONIBLE"));
      return;
    }

    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_KV)) {
        db.createObjectStore(STORE_KV);
      }
      if (!db.objectStoreNames.contains(STORE_COLA)) {
        const store = db.createObjectStore(STORE_COLA, { keyPath: "id" });
        store.createIndex("created_at", "created_at", { unique: false });
        store.createIndex("client_tx_id", "client_tx_id", { unique: false });
        store.createIndex("estado", "estado", { unique: false });
      } else {
        const store = req.transaction?.objectStore(STORE_COLA);
        if (store && !store.indexNames.contains("estado")) {
          store.createIndex("estado", "estado", { unique: false });
        }
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("ERROR_OPEN_IDB"));
  });
}

export async function guardarDatoLocal<T>(clave: string, valor: T): Promise<void> {
  try {
    const db = await abrirDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_KV, "readwrite");
      tx.objectStore(STORE_KV).put(valor, clave);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Respaldo silencioso si IDB no está disponible
  }
}

export async function leerDatoLocal<T>(clave: string): Promise<T | null> {
  try {
    const db = await abrirDb();
    const valor = await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE_KV, "readonly");
      const req = tx.objectStore(STORE_KV).get(clave);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return valor;
  } catch {
    return null;
  }
}

export async function encolarOperacionOffline(
  op: NuevaOperacionOffline,
): Promise<OperacionOffline> {
  const clientTxId =
    op.client_tx_id ||
    (typeof op.payload?.client_tx_id === "string" && op.payload.client_tx_id) ||
    generarUuid();

  const registro: OperacionOffline = {
    id: op.id || `op-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
    client_tx_id: clientTxId,
    tipo: op.tipo,
    payload: {
      ...op.payload,
      client_tx_id: clientTxId,
    },
    created_at: op.created_at || new Date().toISOString(),
    estado: "pendiente",
    intentos: 0,
    ultimoError: null,
  };

  const db = await abrirDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_COLA, "readwrite");
    tx.objectStore(STORE_COLA).put(registro);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();

  return registro;
}

export async function leerColaOffline(): Promise<OperacionOffline[]> {
  try {
    const db = await abrirDb();
    const lista = await new Promise<OperacionOffline[]>((resolve, reject) => {
      const tx = db.transaction(STORE_COLA, "readonly");
      const req = tx.objectStore(STORE_COLA).getAll();
      req.onsuccess = () => {
        const raw = Array.isArray(req.result) ? req.result : [];
        const normalizados: OperacionOffline[] = raw.map((item) => ({
          ...(item as OperacionOffline),
          client_tx_id:
            (item as OperacionOffline).client_tx_id || generarUuid(),
          estado: (item as OperacionOffline).estado || "pendiente",
          intentos: Number((item as OperacionOffline).intentos) || 0,
          ultimoError: (item as OperacionOffline).ultimoError ?? null,
        }));
        normalizados.sort((a, b) => a.created_at.localeCompare(b.created_at));
        resolve(normalizados);
      };
      req.onerror = () => reject(req.error);
    });
    db.close();
    return lista;
  } catch {
    return [];
  }
}

export async function actualizarOperacionOffline(
  id: string,
  parche: Partial<
    Pick<OperacionOffline, "estado" | "intentos" | "ultimoError" | "payload">
  >,
): Promise<void> {
  const db = await abrirDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_COLA, "readwrite");
    const store = tx.objectStore(STORE_COLA);
    const req = store.get(id);
    req.onsuccess = () => {
      const actual = req.result as OperacionOffline | undefined;
      if (actual) {
        store.put({ ...actual, ...parche });
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function eliminarOperacionOffline(id: string): Promise<void> {
  const db = await abrirDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_COLA, "readwrite");
    tx.objectStore(STORE_COLA).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function reintentarOperacionesRevision(): Promise<void> {
  const cola = await leerColaOffline();
  for (const op of cola) {
    if (op.estado === "requiere_revision") {
      await actualizarOperacionOffline(op.id, {
        estado: "pendiente",
        ultimoError: null,
      });
    }
  }
}

export async function obtenerResumenColaOffline(): Promise<ResumenColaOffline> {
  const items = await leerColaOffline();
  const pendientes = items.filter((o) => o.estado === "pendiente").length;
  const procesando = items.filter((o) => o.estado === "procesando").length;
  const enRevision = items.filter(
    (o) => o.estado === "requiere_revision",
  ).length;

  return {
    pendientes,
    procesando,
    enRevision,
    total: items.length,
    items,
  };
}