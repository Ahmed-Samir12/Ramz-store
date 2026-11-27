import { api } from '../api/http.js';
import { useSubmit } from '../hooks/useSubmit.js';
import { formMessage } from '../lib/apiErrors.js';

// Switches a row on or off (there is no delete: a row that tickets point to must stay).
// `path` is the row's admin address, for example /admin/branches/3. The server may refuse (409), and says why.
export function ActiveButton({ row, path, onDone }) {
  const toggle = useSubmit(() => api.patch(path, { active: !row.active }));

  async function onClick() {
    if (await toggle.run()) onDone();
  }

  return (
    <>
      <button
        type="button"
        className="btn btn--ghost btn--small"
        onClick={onClick}
        disabled={toggle.busy}
      >
        {row.active ? 'إيقاف' : 'تفعيل'}
      </button>
      {toggle.error && (
        <p className="field__error" role="alert">
          {formMessage(toggle.error)}
        </p>
      )}
    </>
  );
}
