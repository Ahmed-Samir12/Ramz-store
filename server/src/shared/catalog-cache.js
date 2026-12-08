// A counter that says "the catalog changed" (ADR-043). The admin catalog bumps it after a write has COMMITTED; readers
// that keep a copy of the catalog (the chat assistant) compare it with the value they saw when they built their copy.
// It lives in shared/ so the admin catalog never imports a reader module (module boundaries, ADR-023).
// Per process: another app instance does not see the bump and relies on its own short cache lifetime instead.
let version = 0;

export function bumpCatalogVersion() {
  version += 1;
}

export function catalogVersion() {
  return version;
}
