import { useEffect } from 'react';

const SITE = 'مكتبة الرمز الرقمية';

// Sets the browser tab title. Screen readers announce title changes too.
export function usePageTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} | ${SITE}` : SITE;
  }, [title]);
}
