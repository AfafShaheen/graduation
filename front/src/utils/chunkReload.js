// After an upload the old page files are gone: a tab opened before it fails to load the next page.
// Reloading fetches the new files. It happens at most once a minute, so it can never loop.
export const RELOAD_GUARD_MS = 60000;
const KEY = 'app.reloadedAt';
const CHUNK_ERRORS = /dynamically imported module|Importing a module script failed|Unable to preload CSS|Loading chunk \S+ failed/i;

export function isChunkLoadError(error) {
  return CHUNK_ERRORS.test(String(error?.message || ''));
}

export function reloadOnce(storage, reload, now = Date.now()) {
  try {
    const last = Number(storage.getItem(KEY) || 0);
    if (last && now - last <= RELOAD_GUARD_MS) return false;
    storage.setItem(KEY, String(now));
  } catch {
    return false; // without storage the guard cannot work: leave the reload to the person
  }
  reload();
  return true;
}

export function reloadAfterUpload() {
  let storage = null;
  try {
    storage = window.sessionStorage;
  } catch {
    return false;
  }
  return reloadOnce(storage, () => window.location.reload());
}
