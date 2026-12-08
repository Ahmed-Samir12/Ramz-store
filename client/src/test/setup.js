import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// Pages are lazy chunks (ADR-047): the first test that reaches a page pays for Vite transforming and importing that
// module graph, which can take longer than Testing Library's 1 s default. Only the waiting ceiling of findBy/waitFor
// is longer; no assertion changes, and a test that passes still passes as soon as the element appears.
configure({ asyncUtilTimeout: 5000 });
// jsdom does not scroll: make the call a harmless no-op.
window.HTMLElement.prototype.scrollIntoView = () => {};

// jsdom has no ResizeObserver; Recharts' ResponsiveContainer needs one (it then renders at 0x0, which is fine: the
// tests read the text summary and data table of each chart, never the SVG).
if (!('ResizeObserver' in window)) {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

afterEach(() => cleanup());
