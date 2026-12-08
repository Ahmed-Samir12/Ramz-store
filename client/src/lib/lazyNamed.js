import { lazy } from 'react';

// React.lazy wants a module with a default export; our pages use named exports (one style across the codebase).
// lazyNamed(() => import('./pages/Track.jsx'), 'Track') loads the chunk on first render and picks the named export.
export function lazyNamed(load, name) {
  return lazy(() =>
    load().then((module) => {
      if (!module[name]) throw new Error(`lazyNamed: ${name} is not exported`);
      return { default: module[name] };
    }),
  );
}
