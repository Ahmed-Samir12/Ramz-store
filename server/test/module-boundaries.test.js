import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The public catalog and the admin catalog must never import each other (ADR-023), and shared code must not
// depend on a module. ESLint (no-restricted-imports) checks `import ... from`; this test also sees `import()`.
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
const PUBLIC = path.join(SRC, 'modules', 'catalog');
const ADMIN = path.join(SRC, 'modules', 'catalog-admin');
const SHARED = path.join(SRC, 'shared');
const CHAT = path.join(SRC, 'modules', 'chat');
const REQUESTS = path.join(SRC, 'modules', 'service-requests');

const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g;

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.js'))
    .map((entry) => path.join(entry.parentPath, entry.name));
}

const inside = (file, dir) => file === dir || file.startsWith(dir + path.sep);

// Every relative import in `dir`, resolved to an absolute path.
export function relativeImports(source, fromFile) {
  return [...source.matchAll(IMPORT)]
    .map((match) => match[1])
    .filter((spec) => spec.startsWith('.'))
    .map((spec) => path.resolve(path.dirname(fromFile), spec));
}

function violations(dir, forbidden) {
  return sourceFiles(dir).flatMap((file) =>
    relativeImports(readFileSync(file, 'utf8'), file)
      .filter((target) => forbidden.some((bad) => inside(target, bad)))
      .map((target) => `${path.relative(SRC, file)} -> ${path.relative(SRC, target)}`),
  );
}

describe('module boundaries', () => {
  it('catalog (public) does not import catalog-admin', () => {
    expect(violations(PUBLIC, [ADMIN])).toEqual([]);
  });

  it('catalog-admin does not import catalog (public)', () => {
    expect(violations(ADMIN, [PUBLIC])).toEqual([]);
  });

  // ADR-043: the chat assistant reads the catalog through its own repository, and the admin catalog tells it about
  // changes only through shared/catalog-cache.js. Neither side imports the other.
  it('catalog-admin and catalog do not import chat', () => {
    expect(violations(ADMIN, [CHAT])).toEqual([]);
    expect(violations(PUBLIC, [CHAT])).toEqual([]);
  });

  it('chat does not import catalog or catalog-admin', () => {
    expect(violations(CHAT, [PUBLIC, ADMIN])).toEqual([]);
  });

  // ADR-066: service-requests calls catalog-admin's service rules inside its own transaction. The arrow goes one way
  // only (no cycle), and requests never read the public catalog or the chat module.
  it('catalog-admin does not import service-requests; service-requests does not import catalog or chat', () => {
    expect(violations(ADMIN, [REQUESTS])).toEqual([]);
    expect(violations(REQUESTS, [PUBLIC, CHAT])).toEqual([]);
  });

  it('shared code does not import from any module', () => {
    expect(violations(SHARED, [path.join(SRC, 'modules')])).toEqual([]);
  });

  it('sees both static and dynamic imports (the check itself works)', () => {
    const file = path.join(PUBLIC, 'catalog.service.js');
    const found = relativeImports(
      `import * as a from '../catalog-admin/x.js';\nconst b = await import('../catalog-admin/y.js');\nexport * from '../catalog-admin/z.js';`,
      file,
    );
    expect(found.every((target) => inside(target, ADMIN))).toBe(true);
    expect(found).toHaveLength(3);
  });
});
