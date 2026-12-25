import { useEffect, useRef, useState } from 'react';
import { apiBase } from '../api';

const fallbackTenant = import.meta.env.VITE_TENANT_ID || '';

// Same widget that company websites embed, so there is one application form to maintain.
function loadWidget() {
  if (window.HRCareers) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/careers-widget.js';
    script.onload = resolve;
    script.onerror = () => { script.remove(); reject(new Error('load failed')); };
    document.head.appendChild(script);
  });
}

export default function ApplyJob() {
  const host = useRef(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const holder = host.current;
    async function start() {
      let company = new URLSearchParams(window.location.search).get('company');
      if (!company) {
        const config = await fetch(apiBase + '/api/public/config').then(r => r.json());
        company = config.tenantId || fallbackTenant;
      }
      await loadWidget();
      if (!active) return;
      const target = document.createElement('div');
      holder.replaceChildren(target);
      window.HRCareers.mount({ target, company, api: apiBase });
      if (!company) return;
      const info = await fetch(apiBase + '/api/public/company?tenantId=' + encodeURIComponent(company));
      if (info.ok && active) setName((await info.json()).name);
    }
    start().catch(() => active && setError('Could not load the careers page. Please refresh.'));
    return () => { active = false; };
  }, []);

  return (
    <main style={{ maxWidth: 820, margin: '0 auto', padding: '32px 16px' }}>
      <h1>{name ? `Careers at ${name}` : 'Careers'}</h1>
      {error && <p role="alert">{error}</p>}
      <div ref={host} />
    </main>
  );
}
