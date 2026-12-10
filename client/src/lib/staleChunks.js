// F6 (T8.8): after a deploy, a tab opened before it still asks for the old /assets/*.js files, which are gone (404),
// so opening a page that was not loaded yet fails. Reloading once gets the new index.html and the new files.
// Guarded: at most one reload per RELOAD_GAP_MS per tab, so a real outage (or a broken deploy) shows the error page
// instead of reloading for ever. sessionStorage is per tab and survives the reload.
export const RELOAD_KEY = 'ramz.chunkReloadAt';
export const RELOAD_GAP_MS = 30_000;

// Returns true when it started a reload (the caller should then wait, not show an error).
export function reloadForNewVersion({
  storage = window.sessionStorage,
  reload = () => window.location.reload(),
  now = Date.now(),
} = {}) {
  let last = 0;
  try {
    last = Number(storage.getItem(RELOAD_KEY)) || 0;
  } catch {
    return false; // storage blocked: never risk a loop
  }
  if (now - last < RELOAD_GAP_MS) return false;
  try {
    storage.setItem(RELOAD_KEY, String(now));
  } catch {
    return false;
  }
  reload();
  return true;
}

// Vite fires this when it cannot preload a chunk (JS or CSS) of a lazy page.
export function watchStaleChunks(target = window) {
  target.addEventListener('vite:preloadError', (event) => {
    if (reloadForNewVersion()) event.preventDefault(); // handled: Vite does not rethrow
  });
}
