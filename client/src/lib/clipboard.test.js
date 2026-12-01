import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyText } from './clipboard.js';

afterEach(() => {
  vi.unstubAllGlobals();
  delete document.execCommand;
});

describe('copyText', () => {
  it('uses the clipboard API when it exists', async () => {
    const writeText = vi.fn().mockResolvedValue();
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    await expect(copyText('RZ-ABCDEFGH')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('RZ-ABCDEFGH');
  });

  it('falls back to selecting and copying when the API is missing (for example on http)', async () => {
    vi.stubGlobal('navigator', {});
    document.execCommand = vi.fn(() => true);

    await expect(copyText('RZ-ABCDEFGH')).resolves.toBe(true);
    expect(document.execCommand).toHaveBeenCalledWith('copy');
    expect(document.querySelector('textarea')).toBeNull(); // the helper field is removed
  });

  it('falls back when the API refuses', async () => {
    vi.stubGlobal('navigator', {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    });
    document.execCommand = vi.fn(() => true);

    await expect(copyText('x')).resolves.toBe(true);
  });

  it('says false when nothing works', async () => {
    vi.stubGlobal('navigator', {});
    document.execCommand = vi.fn(() => {
      throw new Error('no');
    });

    await expect(copyText('x')).resolves.toBe(false);
    expect(document.querySelector('textarea')).toBeNull();
  });
});
