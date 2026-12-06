// Pictures on the planner canvas live in a folder the player picks, not in the browser database.
// Chromium browsers can keep a handle to that folder (File System Access API); the handle is stored
// in IndexedDB so the folder is remembered, and permission is asked again when the browser needs it.
type Handle = {
  name: string;
  getFileHandle(name: string, o?: { create?: boolean }): Promise<{ getFile(): Promise<Blob>; createWritable(): Promise<{ write(d: Blob): Promise<void>; close(): Promise<void> }> }>;
  queryPermission?(o: { mode: 'readwrite' }): Promise<string>;
  requestPermission?(o: { mode: 'readwrite' }): Promise<string>;
};
const KEY = 'pictureFolder';

export const pictureSupport = () => typeof (globalThis as any).showDirectoryPicker === 'function';

function tx<T>(db: IDBDatabase, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const r = fn(db.transaction('records', mode).objectStore('records'));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export async function chooseFolder(db: IDBDatabase): Promise<Handle> {
  const handle = await (globalThis as any).showDirectoryPicker({ id: 'pokemon-lyne-pictures', mode: 'readwrite' });
  await tx(db, 'readwrite', (s) => s.put(handle, KEY));
  return handle;
}

/** The remembered folder, if permission is (or, with `ask`, becomes) granted. */
export async function folderHandle(db: IDBDatabase, ask: boolean): Promise<Handle | undefined> {
  const handle = (await tx(db, 'readonly', (s) => s.get(KEY))) as Handle | undefined;
  if (!handle) return undefined;
  const mode = { mode: 'readwrite' as const };
  if (!handle.queryPermission || (await handle.queryPermission(mode)) === 'granted') return handle;
  if (ask && handle.requestPermission && (await handle.requestPermission(mode)) === 'granted') return handle;
  return undefined;
}

/** A file name for a new picture that is unlikely to clash with others in the folder. */
export function pictureName(original: string, now = Date.now()) {
  original = original.split(/[\\/]/).pop() ?? '';
  const dot = original.lastIndexOf('.');
  const ext = dot > 0 ? original.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '') : 'png';
  const base = (dot > 0 ? original.slice(0, dot) : original).normalize('NFKD').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'picture';
  return `lyne-${now.toString(36)}-${base}.${ext || 'png'}`;
}

export async function savePicture(handle: Handle, file: File, now = Date.now()): Promise<string> {
  const name = pictureName(file.name, now);
  const writable = await (await handle.getFileHandle(name, { create: true })).createWritable();
  await writable.write(file);
  await writable.close();
  return name;
}

/** An object URL for a picture, or undefined when the file is gone. */
export async function pictureUrl(handle: Handle, name: string): Promise<string | undefined> {
  try {
    return URL.createObjectURL(await (await handle.getFileHandle(name)).getFile());
  } catch {
    return undefined;
  }
}
