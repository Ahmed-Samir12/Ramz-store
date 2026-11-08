import { Link } from 'react-router';
import { usePageTitle } from '../hooks/usePageTitle.js';

export function NotFound() {
  usePageTitle('الصفحة غير موجودة');
  return (
    <div className="wrap error">
      <p className="error__status">404</p>
      <h1>الصفحة غير موجودة</h1>
      <p>تعذّر العثور على الصفحة المطلوبة.</p>
      <Link to="/" className="btn">
        العودة إلى الصفحة الرئيسية
      </Link>
    </div>
  );
}
