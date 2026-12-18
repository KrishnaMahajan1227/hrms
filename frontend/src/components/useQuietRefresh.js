import { useEffect, useRef } from 'react';

// Keep the mounted view current without interrupting a form or polling a hidden tab.
export default function useQuietRefresh(refresh, enabled = true) {
  const latest = useRef(refresh);
  useEffect(() => { latest.current = refresh; }, [refresh]);
  useEffect(() => {
    if (!enabled) return;
    let pending = false, last = 0;
    async function check() {
      if (pending || document.visibilityState !== 'visible' || Date.now()-last < 1000) return;
      last = Date.now();
      pending = true;
      try { await latest.current(); } finally { pending = false; }
    }
    const interval = window.setInterval(check, 30000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, [enabled]);
}
