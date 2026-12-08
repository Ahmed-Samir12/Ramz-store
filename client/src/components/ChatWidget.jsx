import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { api } from '../api/http.js';
import {
  MESSAGE_MAX_CHARS,
  detectLang,
  errorText,
  isStaffPath,
  serviceLinks,
  serviceSlugFromPath,
  suggestionList,
  trimHistory,
} from '../lib/chat.js';

// The customer assistant (T6.4, ADR-043): a floating button that opens a small, non-modal chat panel.
// - Every text is rendered as text (React escapes it). Links come only from the answer's `services` list and only
//   to /s/<slug>.
// - The conversation lives in this component's state only: a reload or another visitor on the same office computer
//   sees nothing (no localStorage, no cookie). The server stores nothing either.
// - Escape closes the panel and puts the focus back on the button.

const WELCOME =
  'أهلًا! اسألني عن أسعار الخدمات والمستندات المطلوبة، أو الفروع وأوقات الدوام. Ask in English too.';

let nextId = 1;
const message = (from, fields) => ({ id: nextId++, from, ...fields });

export function ChatWidget() {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState(() => [message('bot', { text: WELCOME })]);
  const [draft, setDraft] = useState('');
  const [waiting, setWaiting] = useState(false);
  const toggleRef = useRef(null);
  const inputRef = useRef(null);
  const endRef = useRef(null);
  const panelRef = useRef(null);
  const ids = useId();
  const panelId = `${ids}-panel`;
  const titleId = `${ids}-title`;
  const noticeId = `${ids}-notice`;

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, waiting]);

  // Escape closes the panel when the focus is inside it, and the focus goes back to the button.
  useEffect(() => {
    if (!open) return undefined;
    function onKeyDown(event) {
      if (event.key === 'Escape' && panelRef.current?.contains(document.activeElement)) {
        setOpen(false);
        toggleRef.current?.focus();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (isStaffPath(pathname)) return null;

  function close() {
    setOpen(false);
    toggleRef.current?.focus();
  }

  async function send(text) {
    const question = text.trim().slice(0, MESSAGE_MAX_CHARS);
    if (!question || waiting) return;
    setDraft('');
    setMessages((list) => trimHistory([...list, message('user', { text: question })]));
    setWaiting(true);
    try {
      const serviceSlug = serviceSlugFromPath(pathname);
      const answer = await api.post(
        '/chat',
        serviceSlug ? { message: question, serviceSlug } : { message: question },
      );
      setMessages((list) =>
        trimHistory([
          ...list,
          message('bot', {
            text:
              typeof answer?.text === 'string'
                ? answer.text
                : errorText(null, detectLang(question)),
            services: serviceLinks(answer?.services),
            suggestions: suggestionList(answer?.suggestions),
          }),
        ]),
      );
    } catch (error) {
      setMessages((list) =>
        trimHistory([...list, message('bot', { text: errorText(error, detectLang(question)) })]),
      );
    } finally {
      setWaiting(false);
      inputRef.current?.focus();
    }
  }

  function onSubmit(event) {
    event.preventDefault();
    send(draft);
  }

  // Enter sends, Shift+Enter starts a new line.
  function onInputKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send(draft);
    }
  }

  const last = messages[messages.length - 1];

  return (
    <div className="chat">
      {open && (
        <section
          id={panelId}
          className="chat__panel"
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
          ref={panelRef}
        >
          <header className="chat__head">
            <h2 id={titleId} className="chat__title">
              مساعد مكتبة الرمز
            </h2>
            <button
              type="button"
              className="chat__close"
              onClick={close}
              aria-label="إغلاق المساعد"
            >
              ×
            </button>
          </header>

          <div className="chat__log" role="log" aria-live="polite" aria-relevant="additions">
            {messages.map((item) => (
              <div key={item.id} className={`chat__msg chat__msg--${item.from}`}>
                <p className="chat__bubble" dir="auto">
                  <span className="sr-only">{item.from === 'user' ? 'أنت: ' : 'المساعد: '}</span>
                  {item.text}
                </p>
                {item.services?.length > 0 && (
                  <ul className="chat__links">
                    {item.services.map((service) => (
                      <li key={service.slug}>
                        <Link className="chat__link" to={`/s/${service.slug}`}>
                          {service.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                {item === last && item.suggestions?.length > 0 && (
                  <ul className="chat__suggestions">
                    {item.suggestions.map((suggestion) => (
                      <li key={suggestion}>
                        <button
                          type="button"
                          className="chat__chip"
                          dir="auto"
                          disabled={waiting}
                          onClick={() => send(suggestion)}
                        >
                          {suggestion}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
            {waiting && (
              <p className="chat__typing">
                <span className="sr-only">المساعد يكتب الآن</span>
                <span className="chat__dots" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
              </p>
            )}
            <div ref={endRef} />
          </div>

          <form className="chat__form" onSubmit={onSubmit}>
            <label htmlFor={`${ids}-input`} className="sr-only">
              اكتب سؤالك
            </label>
            <textarea
              id={`${ids}-input`}
              ref={inputRef}
              className="chat__input"
              dir="auto"
              rows={2}
              maxLength={MESSAGE_MAX_CHARS}
              value={draft}
              placeholder="اكتب سؤالك هنا…"
              aria-describedby={noticeId}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onInputKeyDown}
            />
            <button
              type="submit"
              className="btn btn--small"
              disabled={waiting || draft.trim() === ''}
            >
              إرسال
            </button>
          </form>
          <p id={noticeId} className="chat__notice">
            لا تكتب بيانات شخصية أو كلمات مرور أو رموز تحقق هنا.
          </p>
        </section>
      )}

      <button
        ref={toggleRef}
        type="button"
        className="chat__toggle"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => (open ? close() : setOpen(true))}
      >
        {open ? 'إغلاق المساعد' : 'اسأل المساعد'}
      </button>
    </div>
  );
}
