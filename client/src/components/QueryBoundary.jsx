import { NotFound } from '../pages/NotFound.jsx';

// Shows the loading, error and not-found states of a `useApi` query, so every page does not repeat them.
//   <QueryBoundary query={query}>{(data) => <p>{data.name}</p>}</QueryBoundary>
// A 404 or a malformed address (400) renders the not-found page: for a visitor they mean the same thing.
const NOT_FOUND_STATUSES = new Set([400, 404]);

export function QueryBoundary({ query, children }) {
  if (query.loading) {
    return (
      <p className="state" role="status">
        جارٍ التحميل…
      </p>
    );
  }
  if (NOT_FOUND_STATUSES.has(query.error?.status)) return <NotFound />;
  if (query.error) {
    return (
      <div className="state state--error" role="alert">
        <p>{query.error.message}</p>
        <button type="button" className="btn" onClick={query.reload}>
          إعادة المحاولة
        </button>
      </div>
    );
  }
  return children(query.data);
}
