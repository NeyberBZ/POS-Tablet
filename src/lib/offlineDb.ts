const DB_NAME = "pos_local_db";
const DB_VERSION = 1;
const STORE_DATOS = "datos_locales";
const STORE_COLA = "cola_offline";

export type AccionOffline =
  | {
      id?: number;
      tipo: "INSERT_GASTO";
      payload: {
        sesion_caja_id: string;
        descripcion: string;
        monto: number;
        categoria: string;
        created_at: string;
      };
      creadoEn: string;
    }
  | {
      id?: number;
      tipo: "AJUSTE_STOCK";
      payload: {
        p_producto_id: string;
        p_nuevo_stock: number;
        p_diferencia: number;
        p_motivo: string;
      };
      creadoEn: string;
    }
  | {
      id?: number;
      tipo: "INSERT_VENTA";
      payload: {
        sesion_caja_id: string;
        total: number;
        metodo_pago: "efectivo" | "tarjeta" | "yape_plin";
        descuento?: number;
        detalles: Array<{
          producto_id: string;
          nombre: string;
          cantidad: number;
          precio_unitario: number;
        }>;
        created_at: string;
      };
      creadoEn: string;
    }
  | {
      id?: number;
      tipo: "UPDATE_PRODUCTO";
      payload: {
        id: string;
        sku: string | null;
        nombre: string;
        categoria: string;
        precio_venta: number;
        costo: number;
        stock_minimo: number;
        imagen_url: string | null;
      };
      creadoEn: string;
    }
  | {
      id?: number;
      tipo: "DELETE_PRODUCTO";
      payload: {
        id: string;
      };
      creadoEn: string;
    };

function abrirDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      return reject(new Error("IndexedDB no disponible"));
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_DATOS)) {
        db.createObjectStore(STORE_DATOS);
      }
      if (!db.objectStoreNames.contains(STORE_COLA)) {
        db.createObjectStore(STORE_COLA, {
          keyPath: "id",
          autoIncrement: true,
        });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function guardarDatoLocal<T>(
  clave: string,
  valor: T,
): Promise<void> {
  try {
    const db = await abrirDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_DATOS, "readwrite");
      tx.objectStore(STORE_DATOS).put(valor, clave);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn("Offline DB write warning:", err);
  }
}

export async function leerDatoLocal<T>(clave: string): Promise<T | null> {
  try {
    const db = await abrirDB();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE_DATOS, "readonly");
      const req = tx.objectStore(STORE_DATOS).get(clave);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function encolarOperacionOffline(
  op: Omit<AccionOffline, "id" | "creadoEn">,
): Promise<void> {
  const db = await abrirDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_COLA, "readwrite");
    tx.objectStore(STORE_COLA).add({
      ...op,
      creadoEn: new Date().toISOString(),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function obtenerColaOffline(): Promise<AccionOffline[]> {
  try {
    const db = await abrirDB();
    return await new Promise<AccionOffline[]>((resolve, reject) => {
      const tx = db.transaction(STORE_COLA, "readonly");
      const req = tx.objectStore(STORE_COLA).getAll();
      req.onsuccess = () => resolve((req.result as AccionOffline[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function eliminarDeColaOffline(id: number): Promise<void> {
  const db = await abrirDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_COLA, "readwrite");
    tx.objectStore(STORE_COLA).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
