// One numbered section of the booking form. `id` names the heading so the section is labelled for screen readers.
export function StepCard({ number, id, title, children }) {
  return (
    <section className="card step" aria-labelledby={id}>
      <h2 id={id} className="step__title">
        <span className="step__num" aria-hidden="true">
          {number}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}
