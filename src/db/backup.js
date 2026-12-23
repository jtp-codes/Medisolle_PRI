// ============================================================================
// Medisolle ERP — backup.js
// Local-first backup & restore engine.
//   * File System Access API: link a local folder (USB / D:\Medisolle_Backups)
//     and auto-write timestamped .json snapshots.
//   * Fallback standard file download when the API is unavailable (Safari).
//   * 1-click restore from JSON with schema validation.
// ============================================================================

import { STORES, getAll, put, wipeAll, openDB, getSetting, setSetting } from './indexeddb.js';

const SNAPSHOT_VERSION = 1;
const SNAPSHOT_KEY = 'Medisolle_Backup';

/** Build a full in-memory snapshot of every store. */
export async function buildSnapshot() {
  const stores = {};
  for (const s of STORES) stores[s] = await getAll(s);
  return {
    app: 'MedisolleERP',
    schema: SNAPSHOT_VERSION,
    exportedAt: new Date().toISOString(),
    stores
  };
}

/** Serialize snapshot to pretty JSON. */
export async function snapshotJSON() {
  return JSON.stringify(await buildSnapshot(), null, 2);
}

/** Standard browser download (fallback + manual). */
export function downloadBackup(json, filename) {
  const name = filename || `medisolle_backup_${stamp()}.json`;
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

// ---------------------------------------------------------------------------
// File System Access API integration
// ---------------------------------------------------------------------------
export function fsApiSupported() {
  return typeof window.showDirectoryPicker === 'function';
}

/** Prompt the user to link a backup folder; persist its handle in IndexedDB. */
export async function linkBackupFolder() {
  if (!fsApiSupported()) throw new Error('File System Access API unavailable in this browser.');
  const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
  await setSetting('backupFolderHandle', handle);
  return handle;
}

export async function getBackupFolderHandle() {
  if (!fsApiSupported()) return null;
  try {
    const handle = await getSetting('backupFolderHandle', null);
    // Verify permission is still granted.
    if (handle && (await handle.queryPermission?.({ mode: 'readwrite' })) !== 'granted') {
      const perm = await handle.requestPermission?.({ mode: 'readwrite' });
      if (perm !== 'granted') return null;
    }
    return handle || null;
  } catch (e) {
    return null;
  }
}

/** Write a timestamped snapshot directly into the linked folder. */
export async function writeToFolder(json, handle) {
  const folder = handle || await getBackupFolderHandle();
  if (!folder) throw new Error('No linked backup folder.');
  if (await folder.queryPermission?.({ mode: 'readwrite' }) !== 'granted') {
    const perm = await folder.requestPermission?.({ mode: 'readwrite' });
    if (perm !== 'granted') throw new Error('Folder write permission denied.');
  }
  const fileHandle = await folder.getFileHandle(`medisolle_backup_${stamp()}.json`, { create: true });
  const w = await fileHandle.createWritable();
  await w.write(json);
  await w.close();
  return fileHandle.name;
}

/**
 * Full auto-backup routine: prefer silent folder write, else fallback download.
 * Returns { method, filename|null, error? }.
 */
export async function autoBackup({ silent = false } = {}) {
  const json = await snapshotJSON();
  const folder = await getBackupFolderHandle();
  if (folder) {
    try {
      const name = await writeToFolder(json, folder);
      return { method: 'folder', filename: name };
    } catch (e) {
      // fall through to download
    }
  }
  if (!silent) downloadBackup(json);
  return { method: 'download', filename: `medisolle_backup_${stamp()}.json` };
}

// ---------------------------------------------------------------------------
// Restore
// ---------------------------------------------------------------------------
/** Validate the shape of an imported snapshot object. */
export function validateSnapshot(obj) {
  if (!obj || typeof obj !== 'object') return { ok: false, error: 'Not a JSON object.' };
  if (obj.app !== 'MedisolleERP') return { ok: false, error: 'Not a Medisolle backup file.' };
  if (!obj.stores || typeof obj.stores !== 'object') return { ok: false, error: 'Missing stores.' };
  for (const s of STORES) {
    if (!Array.isArray(obj.stores[s])) {
      return { ok: false, error: `Store "${s}" missing or not an array.` };
    }
  }
  return { ok: true };
}

/**
 * Restore from a JSON string. Optionally wipes first (full restore).
 * Returns { ok, error?, inserted }. On validation failure nothing is written.
 */
export async function restoreFromJSON(text, { wipe = true } = {}) {
  let obj;
  try { obj = JSON.parse(text); } catch (e) {
    return { ok: false, error: 'Invalid JSON.' };
  }
  const v = validateSnapshot(obj);
  if (!v.ok) return v;

  if (wipe) await wipeAll();
  let inserted = 0;
  for (const s of STORES) {
    const rows = obj.stores[s] || [];
    for (const row of rows) {
      await put(s, row);
      inserted++;
    }
  }
  await setSetting('lastRestoreAt', new Date().toISOString());
  return { ok: true, inserted };
}
