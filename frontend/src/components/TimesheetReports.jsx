import { useEffect, useState } from 'react';
import axios from 'axios';
import { apiBase } from '../api';
import { downloadFile } from '../downloadFile';

const url = apiBase + '/api/timesheets/report';
const iso = (d) => d.toLocaleDateString('en-CA');
function range(period) {
  const from = new Date(), to = new Date();
  if (period === 'week') from.setDate(from.getDate() - ((from.getDay() + 6) % 7));
  if (period === 'month') from.setDate(1);
  return { from: iso(from), to: iso(to) };
}
const types = [['detail', 'Work log with notes'], ['employee', 'Employee wise'], ['project', 'Project wise'], ['task', 'Task wise'], ['assignments', 'Who is assigned what'], ['all', 'Complete report (all of these)']];

export default function TimesheetReports() {
  const [period, setPeriod] = useState('week');
  const [filter, setFilter] = useState({ type: 'detail', employeeId: '', projectId: '', ...range('week') });
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const query = new URLSearchParams(Object.entries(filter).filter(([, v]) => v)).toString();
  const change = (values) => setFilter((f) => ({ ...f, ...values }));

  useEffect(() => {
    const c = new AbortController();
    setData(null);
    setError('');
    axios.get(url + '?' + query, { signal: c.signal, fresh: true }).then((r) => setData(r.data))
      .catch((e) => !c.signal.aborted && setError(e.response?.data?.message || 'Unable to load the report.'));
    return () => c.abort();
  }, [query]);

  async function download(format) {
    setBusy(format);
    setError('');
    try {
      await downloadFile(url + '?' + query + '&format=' + format, `timesheet-${filter.type}-${filter.from}-to-${filter.to}.${format}`);
    } catch {
      setError('Download failed. Please try again.');
    }
    setBusy('');
  }

  const select = (label, value, onChange, options) => (
    <label className="pm-field"><span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );
  const [people, setPeople] = useState([]);
  const [projects, setProjects] = useState([]);
  useEffect(() => {
    if (!data) return;
    if (!filter.employeeId) setPeople(data.people);
    setProjects(data.projects);
  }, [data, filter.employeeId]);

  return (
    <>
      <div className="td-card" style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', alignItems: 'end', padding: 16 }}>
        {select('Report', filter.type, (type) => change({ type }), types)}
        {select('Period', period, (p) => { setPeriod(p); if (p !== 'custom') change(range(p)); },
          [['day', 'Today'], ['week', 'This week'], ['month', 'This month'], ['custom', 'Custom dates']])}
        {['from', 'to'].map((key) => (
          <label className="pm-field" key={key}><span>{key === 'from' ? 'From' : 'To'}</span>
            <input type="date" value={filter[key]} onChange={(e) => { if (e.target.value) { setPeriod('custom'); change({ [key]: e.target.value }); } }} />
          </label>
        ))}
        {select('Employee', filter.employeeId, (employeeId) => change({ employeeId }), [['', 'All employees'], ...people.map((p) => [p._id, p.name])])}
        {select('Project', filter.projectId, (projectId) => change({ projectId }), [['', 'All projects'], ...projects.map((p) => [p._id, p.name])])}
        <button className="td-primary" disabled={!data || !!busy} onClick={() => download('xlsx')}>{busy === 'xlsx' ? 'Preparing…' : 'Download Excel'}</button>
        <button className="td-primary" disabled={!data || !!busy} onClick={() => download('pdf')}>{busy === 'pdf' ? 'Preparing…' : 'Download PDF'}</button>
      </div>
      {error && <p className="ts-feedback ts-error" role="alert">{error}</p>}
      {!data && !error && <p role="status">Loading report…</p>}
      {data?.tables.map((t) => (
        <div className="td-card" key={t.type} style={{ padding: 16 }}>
          <header><h2>{t.title}</h2><span>Total hours in period <strong>{data.totalHours}</strong></span></header>
          {!t.rows.length ? <p className="td-empty">No records for this selection.</p> : (
            <div style={{ overflowX: 'auto' }}>
              <table className="table table-sm table-bordered align-top mb-0">
                <thead><tr>{t.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
                <tbody>{t.rows.slice(0, 200).map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody>
              </table>
            </div>
          )}
          {t.rows.length > 200 && <p>Showing 200 of {t.rows.length} rows. The download has all of them.</p>}
        </div>
      ))}
    </>
  );
}
