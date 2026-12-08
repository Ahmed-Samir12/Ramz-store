import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// jsdom does not scroll: make the call a harmless no-op.
window.HTMLElement.prototype.scrollIntoView = () => {};

afterEach(() => cleanup());

// jsdom has no ResizeObserver; Recharts' ResponsiveContainer needs one (it then renders at 0x0, which is fine: the
// tests read the text summary and data table of each chart, never the SVG).
if (!('ResizeObserver' in window)) {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
