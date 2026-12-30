import { useEffect, useState } from 'react';
import axios from 'axios';
import { apiBase } from '../api';
import { downloadFile } from '../downloadFile';
import '../styles/TimesheetPage.css';
import '../styles/projects.css';

const url = apiBase + '/api/reports';
const iso = (d) => d.toLocaleDateString('en-CA');

export default function CompanyReports() {
  const [list, setList] = useState([]);
  const [from, setFrom] = useState(() => { const d = new Date(); d.setDate(1); return iso(d); });
  const [to, setTo] = useState(() => iso(new Date()));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    axios.get(url).then((r) => setList(r.data)).catch(() => setError('Unable to load reports. Reload the page.'));
  }, []);

  async function download(key, format) {
    setBusy(key + format);
    setError('');
    try {
      await downloadFile(`${url}/${key}?${new URLSearchParams({ from, to, format })}`, `company-${key}-${from}-to-${to}.${format}`);
    } catch (e) {
      // The error body arrives as a file, so read the message out of it.
      const body = await e.response?.data?.text?.().catch(() => '');
      let text = '';
      try { text = JSON.parse(body).message; } catch { /* not JSON */ }
      setError(text || 'Download failed. Try a shorter period.');
    }
    setBusy('');
  }

  return (
    <section className="ts-pro td">
      <header className="td-head"><h1>Company reports</h1></header>
      <div className="td-card" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, padding: 16 }}>
        <label className="pm-field"><span>From</span><input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="pm-field"><span>To</span><input type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
      </div>
      {error && <p className="ts-feedback ts-error" role="alert">{error}</p>}
      <div className="td-card" style={{ padding: 16, overflowX: 'auto' }}>
        <table className="table table-sm align-middle mb-0">
          <thead><tr><th>Report</th><th className="text-end">Download</th></tr></thead>
          <tbody>
            {[...list, ...(list.length ? [{ key: 'all', title: 'Complete company report (everything above)' }] : [])].map((r) => (
              <tr key={r.key}>
                <td>{r.title}</td>
                <td className="text-end text-nowrap">
                  {[['xlsx', 'Excel'], ['pdf', 'PDF']].map(([format, label]) => (
                    <button key={format} className="btn btn-sm btn-outline-primary ms-2" disabled={!!busy} onClick={() => download(r.key, format)}>
                      {busy === r.key + format ? 'Preparing…' : label}
                    </button>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
