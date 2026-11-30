import { useEffect, useId, useRef, useState } from 'react';
import { copyText } from '../lib/clipboard.js';
import { Icon } from './Icon.jsx';

const MESSAGES = {
  idle: 'اضغط على الكود لنسخه',
  copied: 'تم نسخ الكود ✓',
  failed: 'تعذّر النسخ تلقائياً، حدّد الكود وانسخه يدوياً',
};

const RESET_AFTER_MS = 2500;

// A code the customer can copy with one click or tap. The hint under it tells what to do, then confirms the copy
// (it is a live region, so screen readers announce the result too).
export function CopyCode({ code }) {
  const [state, setState] = useState('idle');
  const hintId = useId();
  const valueRef = useRef(null);
  const timer = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  async function handleCopy() {
    const copied = await copyText(code);

    if (!copied) selectText(valueRef.current); // so Ctrl+C or the phone's "copy" works
    setState(copied ? 'copied' : 'failed');

    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState('idle'), RESET_AFTER_MS);
  }

  return (
    <div className="copy-code">
      <button
        type="button"
        className={`copy-code__button${state === 'copied' ? ' is-copied' : ''}`}
        onClick={handleCopy}
        aria-describedby={hintId}
      >
        <span ref={valueRef} dir="ltr" className="copy-code__value">
          {code}
        </span>
        <Icon name={state === 'copied' ? 'check' : 'copy'} size={20} />
      </button>
      <p id={hintId} className="copy-code__hint" role="status">
        {MESSAGES[state]}
      </p>
    </div>
  );
}

function selectText(element) {
  if (!element) return;
  const range = document.createRange();
  range.selectNodeContents(element);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}
