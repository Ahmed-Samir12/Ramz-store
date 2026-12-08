import { useEffect } from 'react';

const SITE = 'شركة الرمز الرقمية للخدمات العامة والتعقيب';

// Sets the browser tab title. Screen readers announce title changes too.
export function usePageTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} | ${SITE}` : SITE;
  }, [title]);
}
