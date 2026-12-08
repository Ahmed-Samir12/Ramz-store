// The one loading indicator of the site (ADR-047): an animated mark plus the visible words "جارٍ التحميل…".
// role="status" announces it to screen readers; the animation stops for people who asked for reduced motion
// (styles/loader.css). `page` gives it room while a whole page (a lazy chunk or the session check) is loading.
export function Loader({ label = 'جارٍ التحميل…', page = false }) {
  return (
    <div className={page ? 'loader loader--page' : 'loader'} role="status">
      <span className="loader__mark" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      <span className="loader__label">{label}</span>
    </div>
  );
}
