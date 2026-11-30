import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// jsdom does not scroll: make the call a harmless no-op.
window.HTMLElement.prototype.scrollIntoView = () => {};

afterEach(() => cleanup());
