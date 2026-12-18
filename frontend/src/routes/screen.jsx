import { useEffect, useState } from 'react';

const files = import.meta.glob(['../pages/*.jsx','../pages/Performance/*.jsx',
  '!../pages/DashboardPage.jsx','!../pages/EmployeeDashboard.jsx','!../pages/Performance/ReviewBrowser.jsx']);
const loaded = new Map();
const busy = new Map();

// Keep page code split. Navigation and hover share one import, and an
// already loaded screen can render synchronously without a fallback frame.
export function loadScreen(name) {
  if (loaded.has(name)) return Promise.resolve(loaded.get(name));
  if (!busy.has(name)) {
    const start = files['../pages/' + name + '.jsx'];
    if (!start) return Promise.reject(new Error('Unknown screen'));
    const promise = start().then(module => {
      loaded.set(name, module.default);
      return module.default;
    }).finally(() => busy.delete(name));
    busy.set(name, promise);
  }
  return busy.get(name);
}

export function screen(name) {
  return function RouteScreen(props) {
    const [Page,setPage] = useState(() => loaded.get(name));
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (Page) return;
      let active = true;
      loadScreen(name).then(
        Component => { if (active) setPage(() => Component); },
        () => { if (active) setFailed(true); }
      );
      return () => { active = false; };
    }, [Page]);
    if (failed) return <div className="container py-4" role="alert">
      This page could not open. <button onClick={()=>window.location.reload()}>Reload page</button>
    </div>;
    return Page ? <Page {...props}/> : <div className="route-placeholder" role="status" aria-label="Opening page"/>;
  };
}
