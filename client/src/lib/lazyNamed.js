import { lazy } from 'react';
import { reloadForNewVersion } from './staleChunks.js';

// React.lazy wants a module with a default export; our pages use named exports (one style across the codebase).
// lazyNamed(() => import('./pages/Track.jsx'), 'Track') loads the chunk on first render and picks the named export.
// A chunk that fails to load (an old tab after a deploy, F6) reloads the page once; while the reload starts, the
// page keeps showing its loader (a promise that never settles) instead of the error page.
export function lazyNamed(load, name) {
  return lazy(() =>
    load().then(
      (module) => {
        if (!module[name]) throw new Error(`lazyNamed: ${name} is not exported`);
        return { default: module[name] };
      },
      (error) => {
        if (reloadForNewVersion()) return new Promise(() => {});
        throw error;
      },
    ),
  );
}
