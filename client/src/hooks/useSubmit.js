import { useState } from 'react';

// Runs a save action and tracks `busy` and `error` for the form:
//   const save = useSubmit(async () => api.post('/admin/x', body));
//   if (await save.run()) navigate('/done');       // run() answers true when the action worked
export function useSubmit(action) {
  const [state, setState] = useState({ busy: false, error: null });

  async function run(...args) {
    setState({ busy: true, error: null });
    try {
      await action(...args);
      setState({ busy: false, error: null });
      return true;
    } catch (error) {
      setState({ busy: false, error });
      return false;
    }
  }

  return { busy: state.busy, error: state.error, run };
}
