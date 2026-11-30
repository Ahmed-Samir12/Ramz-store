import { Link } from 'react-router';

// The trail at the top of a page. `items` goes from the top level down; the last item is the current page and has
// no `to`:  <Breadcrumbs items={[{ label: 'الرئيسية', to: '/' }, { label: 'تصوير' }]} />
export function Breadcrumbs({ items }) {
  return (
    <nav className="crumbs" aria-label="مسار التصفح">
      <ol>
        {items.map((item) => (
          <li key={item.label}>
            {item.to ? (
              <Link to={item.to}>{item.label}</Link>
            ) : (
              <span aria-current="page">{item.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
