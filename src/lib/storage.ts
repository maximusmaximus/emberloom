import { CURRENT_SCHEMA_VERSION, sha256Hex, type CreationRecord } from "./cryptoHash";

export const DB_NAME = "emberloom-vault";
export const DB_VERSION = 2;
export const DEFAULT_QUOTA_BYTES = 524_288_000; // 500 MB matching D1 accounts.quota_bytes

export interface CollectionRecord {
  id: string;
  name: string;
  creationIds: string[];
  coverCreationId?: string;
  updatedAt: number;
}

export interface StampRecord {
  id: string;
  name: string;
  kind: "palette" | "rig" | "score";
  data: Record<string, unknown>;
  createdAt: number;
}

export interface PocketState {
  characterId?: string;
  palette: string[];
  rigParams?: Record<string, number>;
  scoreSeed?: number;
  scoreMood?: number;
}

export interface QuotaSummary {
  usedBytes: number;
  quotaBytes: number;
  percentUsed: number;
  remainingBytes: number;
}

export function computeQuotaSummary(
  usedBytes: number,
  quotaBytes = DEFAULT_QUOTA_BYTES
): QuotaSummary {
  const safeUsed = Math.max(0, usedBytes);
  const safeQuota = Math.max(1, quotaBytes);
  const remainingBytes = Math.max(0, safeQuota - safeUsed);
  const percentUsed = Math.min(100, Math.round((safeUsed / safeQuota) * 1000) / 10);
  return { usedBytes: safeUsed, quotaBytes: safeQuota, percentUsed, remainingBytes };
}

/**
 * Conflict resolution per docs/data-and-sharing.md:
 * Later write wins for scalar fields; if content hashes diverge at same/older version, emit a conflict copy so nothing is lost.
 */
export function resolveSyncConflict(
  local: CreationRecord,
  remote: CreationRecord
): { primary: CreationRecord; conflictCopy?: CreationRecord } {
  if (local.contentHash === remote.contentHash) {
    const primary = local.updatedAt >= remote.updatedAt ? local : remote;
    return {
      primary: { ...primary, version: Math.max(local.version, remote.version) }
    };
  }

  const winner = remote.updatedAt >= local.updatedAt ? remote : local;
  const loser = winner === remote ? local : remote;

  return {
    primary: {
      ...winner,
      version: Math.max(local.version, remote.version) + 1
    },
    conflictCopy: {
      ...loser,
      id: `${loser.id}-conflict-${loser.updatedAt}`,
      title: `${loser.title} (Conflict copy)`,
      conflictOf: winner.id,
      version: 1
    }
  };
}

/**
 * Schema migration helper upgrading v0 legacy records to v1.0.0.
 */
export function migrateCreationRecord(raw: Record<string, unknown>): CreationRecord {
  const now = Date.now();
  return {
    id: String(raw.id ?? crypto.randomUUID()),
    kind: (raw.kind as CreationRecord["kind"]) ?? "sprite",
    title: String(raw.title ?? "Untitled dusk sprite"),
    version: typeof raw.version === "number" ? raw.version : 1,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    contentHash: String(raw.contentHash ?? ""),
    createdAt: typeof raw.createdAt === "number" ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : now,
    recipe: (raw.recipe as Record<string, unknown>) ?? {},
    palette: Array.isArray(raw.palette)
      ? (raw.palette as string[])
      : ["#120d1d", "#f07b42", "#f6c453"],
    license: String(raw.license ?? "CC-BY-4.0"),
    remixedFrom: raw.remixedFrom as CreationRecord["remixedFrom"],
    conflictOf: typeof raw.conflictOf === "string" ? raw.conflictOf : undefined
  };
}

// IndexedDB + OPFS Vault Store (with in-memory fallback for non-IDB environments)
const memCreations = new Map<string, CreationRecord>();
const memBlobs = new Map<string, Uint8Array>();
const memCollections = new Map<string, CollectionRecord>();
const memStamps = new Map<string, StampRecord>();
let memPocket: PocketState = {
  palette: ["#120d1d", "#35214d", "#d95b7a", "#f07b42", "#f6c453", "#f6f0fa"]
};

function hasIndexedDB(): boolean {
  return typeof indexedDB !== "undefined";
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("creations")) {
        db.createObjectStore("creations", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("blobs")) {
        db.createObjectStore("blobs");
      }
      if (!db.objectStoreNames.contains("collections")) {
        db.createObjectStore("collections", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("stamps")) {
        db.createObjectStore("stamps", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("meta")) {
        db.createObjectStore("meta");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut<T>(storeName: string, value: T, key?: IDBValidKey): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    const req = key !== undefined ? store.put(value, key) : store.put(value);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(storeName: string, key: IDBValidKey): Promise<T | undefined> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function idbDelete(storeName: string, key: IDBValidKey): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const req = tx.objectStore(storeName).delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbClearAll(): Promise<void> {
  const db = await openVaultDb();
  const names = ["creations", "blobs", "collections", "stamps", "meta"];
  await Promise.all(
    names.map(
      (n) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction(n, "readwrite");
          const req = tx.objectStore(n).clear();
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error);
        })
    )
  );
}

// Try OPFS first for large binary blobs, gracefully fall back to IndexedDB blobs store
async function writeOpfsBlob(hash: string, bytes: Uint8Array): Promise<boolean> {
  try {
    if (typeof navigator === "undefined" || !navigator.storage?.getDirectory) return false;
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("emberloom-blobs", { create: true });
    const fileHandle = await dir.getFileHandle(hash, { create: true });
    const writable = await fileHandle.createWritable();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    await writable.write(copy);
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

async function readOpfsBlob(hash: string): Promise<Uint8Array | undefined> {
  try {
    if (typeof navigator === "undefined" || !navigator.storage?.getDirectory) return undefined;
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("emberloom-blobs");
    const fileHandle = await dir.getFileHandle(hash);
    const file = await fileHandle.getFile();
    return new Uint8Array(await file.arrayBuffer());
  } catch {
    return undefined;
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // ignore
  }
  return false;
}

export async function saveCreation(record: CreationRecord): Promise<CreationRecord> {
  const hashBytes = new TextEncoder().encode(JSON.stringify(record.recipe));
  const contentHash = record.contentHash || (await sha256Hex(hashBytes));
  const normalized: CreationRecord = {
    ...record,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    contentHash,
    updatedAt: Date.now()
  };

  if (hasIndexedDB()) {
    await idbPut("creations", normalized);
  } else {
    memCreations.set(normalized.id, normalized);
  }
  void requestPersistentStorage();
  return normalized;
}

export async function listCreations(): Promise<CreationRecord[]> {
  const items = hasIndexedDB()
    ? await idbGetAll<Record<string, unknown>>("creations")
    : Array.from(memCreations.values()).map((c) => ({ ...c }));
  return items.map(migrateCreationRecord).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteCreation(id: string): Promise<void> {
  if (hasIndexedDB()) {
    await idbDelete("creations", id);
  } else {
    memCreations.delete(id);
  }
}

export async function saveBlob(bytes: Uint8Array): Promise<string> {
  const hash = await sha256Hex(bytes);
  const storedOpfs = await writeOpfsBlob(hash, bytes);
  if (!storedOpfs) {
    if (hasIndexedDB()) {
      await idbPut("blobs", bytes, hash);
    } else {
      memBlobs.set(hash, bytes);
    }
  }
  return hash;
}

export async function loadBlob(hash: string): Promise<Uint8Array | undefined> {
  const opfs = await readOpfsBlob(hash);
  if (opfs) return opfs;
  if (hasIndexedDB()) {
    return idbGet<Uint8Array>("blobs", hash);
  }
  return memBlobs.get(hash);
}

export async function saveCollection(col: CollectionRecord): Promise<void> {
  if (hasIndexedDB()) await idbPut("collections", col);
  else memCollections.set(col.id, col);
}

export async function listCollections(): Promise<CollectionRecord[]> {
  if (hasIndexedDB()) return idbGetAll<CollectionRecord>("collections");
  return Array.from(memCollections.values());
}

export async function saveStamp(stamp: StampRecord): Promise<void> {
  if (hasIndexedDB()) await idbPut("stamps", stamp);
  else memStamps.set(stamp.id, stamp);
}

export async function listStamps(): Promise<StampRecord[]> {
  if (hasIndexedDB()) return idbGetAll<StampRecord>("stamps");
  return Array.from(memStamps.values());
}

export async function getPocket(): Promise<PocketState> {
  if (hasIndexedDB()) {
    return (await idbGet<PocketState>("meta", "pocket")) ?? memPocket;
  }
  return memPocket;
}

export async function savePocket(next: PocketState): Promise<void> {
  memPocket = next;
  if (hasIndexedDB()) {
    await idbPut("meta", next, "pocket");
  }
}

export async function clearAllLocalVault(): Promise<void> {
  memCreations.clear();
  memBlobs.clear();
  memCollections.clear();
  memStamps.clear();
  if (hasIndexedDB()) {
    await idbClearAll();
  }
  try {
    if (typeof navigator !== "undefined" && navigator.storage?.getDirectory) {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry("emberloom-blobs", { recursive: true });
    }
  } catch {
    // ignore if absent
  }
}

export async function estimateStorageUsage(): Promise<QuotaSummary> {
  try {
    if (typeof navigator !== "undefined" && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      return computeQuotaSummary(est.usage ?? 0, est.quota ?? DEFAULT_QUOTA_BYTES);
    }
  } catch {
    // fallback
  }
  const creations = await listCreations();
  const estBytes = creations.reduce((acc, c) => acc + JSON.stringify(c).length * 2, 0);
  return computeQuotaSummary(estBytes, DEFAULT_QUOTA_BYTES);
}
