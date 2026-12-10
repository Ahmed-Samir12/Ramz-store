import { useEffect } from 'react';

const SITE = 'شركة الرمز الرقمية للخدمات العامة والتعقيب';

// The description index.html starts with; pages without their own description put it back.
const DEFAULT_DESCRIPTION =
  typeof document === 'undefined'
    ? ''
    : (document.querySelector('meta[name="description"]')?.getAttribute('content') ?? '');

// Sets the browser tab title (screen readers announce it) and, when given, the page's meta description, which search
// engines that run JavaScript show under the link (T8.8). Long text is cut to about 160 characters.
export function usePageTitle(title, description) {
  useEffect(() => {
    document.title = title ? `${title} | ${SITE}` : SITE;
  }, [title]);

  useEffect(() => {
    const meta = document.querySelector('meta[name="description"]');
    if (!meta) return;
    const text = description ? description.replace(/\s+/g, ' ').trim() : '';
    meta.setAttribute(
      'content',
      text ? (text.length > 160 ? `${text.slice(0, 157)}…` : text) : DEFAULT_DESCRIPTION,
    );
  }, [description]);
}
