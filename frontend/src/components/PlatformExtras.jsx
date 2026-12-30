import { useEffect, useState } from 'react';
import axios from 'axios';
import { apiBase } from '../api';
import { downloadFile } from '../downloadFile';

const url = apiBase + '/api/platform';

export function ReportButtons({ kind, onError }) {
  const [busy, setBusy] = useState(false);
  async function download(format) {
    setBusy(true);
    onError('');
    try {
      await downloadFile(`${url}/report/${kind}?format=${format}`, `platform-${kind}.${format}`);
    } catch {
      onError('Download failed. Please try again.');
    }
    setBusy(false);
  }
  return (
    <span className="platform-actions">
      <button type="button" disabled={busy} onClick={() => download('xlsx')}>Excel</button>
      <button type="button" disabled={busy} onClick={() => download('pdf')}>PDF</button>
    </span>
  );
}

export function PlatformActivity() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    axios.get(url + '/activity').then((r) => setRows(r.data)).catch(() => setError('Unable to load activity.'));
  }, []);
  return (
    <section className="platform-panel">
      <header><h2>Platform activity</h2><ReportButtons kind="activity" onError={setError} /></header>
      {error && <p role="alert">{error}</p>}
      {!rows ? !error && <p>Loading…</p> : !rows.length ? <p>No activity yet.</p> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="platform-table">
            <thead><tr><th>When</th><th>By</th><th>Action</th><th>Company</th></tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}><td>{new Date(r.at).toLocaleString('en-GB')}</td><td>{r.by}</td><td>{r.action}</td><td>{r.company}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}
