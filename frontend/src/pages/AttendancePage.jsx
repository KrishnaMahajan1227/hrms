import PunchButton from '../components/PunchButton';
import AttendanceSettings from '../components/AttendanceSettings';
import PunchEvidence from '../components/PunchEvidence';
import { localDay as ymd, localMinute, punchInstant } from '../localDate.mjs';
import { calendarRange } from '../routes/preload';
import { apiBase } from '../api';
import { useCallback, useState, useEffect, useContext, useMemo, useRef } from 'react';
import {
  Container, Card, Table, Button, Alert, Spinner,
  Row, Col, Form, Modal, Badge, ProgressBar
} from 'react-bootstrap';
import axios from 'axios';
import { useSearchParams } from 'react-router-dom';
import useQuietRefresh from '../components/useQuietRefresh';
import { ViewSwitch } from '../components/PersonalView';
import StaffProfile from '../components/StaffProfile';
import ProtectedRoute from '../components/ProtectedRoute';
import { AuthContext } from '../context/authContext';
import '../styles/AttendancePage.css'; // <-- scoped stylesheet

const api = (p) => `${apiBase}${p}`;
const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } });

const STATUS_BADGE = { Present: 'success', 'Half-Day': 'warning', 'On-Leave': 'info', Absent: 'secondary' };

const pad = (n) => String(n).padStart(2, '0');
const hhmmssFromMs = (ms) => {
  if (ms < 0) ms = 0;
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
};

export default function AttendancePage() {
  const { user } = useContext(AuthContext) || {};
  const role = user?.role || '';
  const [params,setParams] = useSearchParams();
  const isEmployee = role==='Employee' || params.get('view')!=='team';
  const linked = Boolean(user?.employeeId);
  const canHR = role === 'Admin' || role === 'HR';

  // Common
  const [personalRows,setPersonalRows] = useState([]);
  const [teamRows,setTeamRows] = useState([]);
  const rows = isEmployee ? personalRows : teamRows;
  const [punchReady,setPunchReady] = useState(false);
  const [employees, setEmployees] = useState([]);
  const [filterError,setFilterError] = useState(false);
  const [filterAttempt,retryFilter] = useState(0);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  // Employee-specific
  const [me, setMe] = useState(null);
  const [today, setToday] = useState(null);
  const [holidays, setHolidays] = useState([]);
  const [leaves, setLeaves] = useState([]);
  const [weeklyOffs, setWeeklyOffs] = useState([0]);
  const [month, setMonth] = useState(() => { const d = new Date(); d.setDate(1); d.setHours(0,0,0,0); return d; });
  const [detail, setDetail] = useState({ show: false, date: null, rec: null, holiday: null, leave: null });

  // Live timer
  const [liveMs, setLiveMs] = useState(0);
  const inFlight = useRef(null);

  // HR/Manager filters + modal
  const [f, setFilters] = useState({ from: '', to: '', employeeId: '', status: '' });
  const [page, setPage] = useState(1);
  const [hasMore,setHasMore] = useState(false);
  function setF(next) { setPage(1); setFilters(next); }
  const viewKey = isEmployee ? 'mine/'+ymd(month) : JSON.stringify([page,f]);
  const [displayed,setDisplayed] = useState('');
  const changing = displayed !== viewKey;
  const [showAdmin, setShowAdmin] = useState(false);
  const [formAdmin, setFormAdmin] = useState({ employeeId: '', date: '', clockIn: '', clockOut: '', status: '', notes: '' });

  // Apply (tiles)
  const [showLeave, setShowLeave] = useState(false);
  const [showWFH, setShowWFH] = useState(false);
  const [showOD, setShowOD] = useState(false);
  const [apply, setApply] = useState({
    type: 'Casual', date: '', isMulti: false, startDate: '', endDate: '', isHalfDay: false, halfDaySession: '', reason: ''
  });

  const load = useCallback(async () => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    const config = { ...authHeaders(), signal:controller.signal };
    const get = (path, params) => axios.get(api(path),{...config,params}).then(res=>res.data);
    try {
      if (isEmployee) {
        if (!user?.employeeId) return;
        const data = await get('/api/attendance/me/calendar', calendarRange(month));
        if (controller.signal.aborted) return;
        setMe(data.profile); setToday(data.today); setPunchReady(true);
        setPersonalRows(data.records); setHolidays(data.holidays); setLeaves(data.leaves);
        setWeeklyOffs(data.weeklyOffs || [0]);
      } else {
        const records = await get('/api/attendance',{
          page,from:f.from || undefined,to:f.to || undefined,status:f.status || undefined,
          targetEmployeeId:f.employeeId || undefined
        });
        if (controller.signal.aborted) return;
        setTeamRows(records.rows); setHasMore(records.hasMore);
      }
      setDisplayed(viewKey);
      setErr('');
    } catch (error) {
      if (!controller.signal.aborted) setErr(error.response?.data?.message || 'Attendance could not be updated.');
    } finally { if (!controller.signal.aborted) setLoading(false); }
  },[isEmployee,month,user?.employeeId,f,page,viewKey]);
  useEffect(()=>{
    if (isEmployee) return;
    const c = new AbortController();
    setFilterError(false);
    axios.get(api('/api/employees'),{signal:c.signal,params:{fields:'names'}})
      .then(({data})=>{if(!c.signal.aborted)setEmployees(data)})
      .catch(()=>{if(!c.signal.aborted)setFilterError(true)});
    return ()=>c.abort();
  },[isEmployee,filterAttempt]);
  useEffect(()=>{load();return ()=>inFlight.current?.abort();},[load]);
  useQuietRefresh(load,!busy && !loading && !showAdmin && !showLeave && !showWFH && !showOD);
  useEffect(()=>{
    if (!isEmployee || !today?.clockIn || today.clockOut) return;
    const tick = ()=>setLiveMs(Math.max(0,Date.now()-new Date(today.clockIn).getTime()-(today.breaks||[]).reduce((s,b)=>s+Math.max(0,(b.end?new Date(b.end).getTime():Date.now())-new Date(b.start).getTime()),0)));
    tick(); const timer = setInterval(tick,1000);
    return ()=>clearInterval(timer);
  },[isEmployee,today?.clockIn,today?.clockOut,today?.breaks]);

  // -------- punch --------
  const blocked = today?.status==='On-Leave' && !today.clockIn;
  const recorded = async record => {
    inFlight.current?.abort();
    setToday(record);
    setMsg(record.clockOut?'Checked out':'Checked in');
    await load();
  };
  const punch = async (type, kind) => {
    setBusy(true); setErr(''); setMsg('');
    try {
      inFlight.current?.abort();
      const {data:record} = await axios.post(api(`/api/attendance/${type}`), { kind }, authHeaders());
      setMsg({'punch-in':'Checked in','punch-out':'Checked out','break-start':'Break started','break-end':'Break ended'}[type]);
      setToday(record);
      await load();
    } catch (e) { setErr(e?.response?.data?.message || 'Failed'); }
    finally { setBusy(false); }
  };

  // -------- calendar compute (attendance + leaves + holidays) --------
  const calendarCells = useMemo(() => {
    const mStart = new Date(month);
    const mEnd = new Date(month.getFullYear(), month.getMonth() + 1, 0);
    const start = new Date(mStart); start.setDate(start.getDate() - start.getDay());
    const end = new Date(mEnd); end.setDate(end.getDate() + (6 - end.getDay()));

    const attMap = {};
    rows.forEach(r => { const d = new Date(r.date); d.setHours(0,0,0,0); attMap[ymd(d)] = r; });

    const holMap = {};
    holidays.forEach(h => { const d = new Date(h.date); d.setHours(0,0,0,0); holMap[ymd(d)] = h; });

    const leaveMap = {};
    leaves.forEach(l => {
      const s = new Date(l.startDate); s.setHours(0,0,0,0);
      const e = new Date(l.endDate);   e.setHours(0,0,0,0);
      const cur = new Date(s);
      while (cur <= e) {
        const k = ymd(cur);
        if (!attMap[k]) leaveMap[k] = { status: ['wfh','on-duty'].includes(l.leaveType) ? 'Present' : l.isHalfDay ? 'Half-Day' : 'On-Leave', info: l };
        cur.setDate(cur.getDate() + 1);
      }
    });

    const out = [], it = new Date(start);
    while (it <= end) {
      const key = ymd(it);
      const isOtherMonth = it.getMonth() !== month.getMonth();
      const isWeekend = weeklyOffs.includes(it.getDay());
      const isToday = key === ymd(new Date()); // fixed

      let rec = attMap[key] || null, leave = null;
      if (!rec && leaveMap[key]) {
        rec = { status: leaveMap[key].status };
        leave = leaveMap[key].info;
      }

      out.push({
        key,
        date: new Date(it),
        isOtherMonth,
        isWeekend,
        isToday,
        rec,
        holiday: holMap[key] || null,
        leave,
      });

      it.setDate(it.getDate() + 1);
    }
    return out;
  }, [month, rows, holidays, leaves, weeklyOffs]);

  // -------- monthly status (employee left panel) --------
  const monthlyStats = useMemo(() => {
    if (!isEmployee) return null;
    const mStart = new Date(month);
    const mEnd = new Date(month.getFullYear(), month.getMonth() + 1, 0);
    const start = new Date(mStart); start.setHours(0,0,0,0);
    const end = new Date(mEnd); end.setHours(23,59,59,999);

    const attMap = {}; rows.forEach(r => { const d = new Date(r.date); d.setHours(0,0,0,0); attMap[ymd(d)] = r; });
    const holSet = new Set(holidays.filter(h => !h.isOptional).map(h => { const d = new Date(h.date); d.setHours(0,0,0,0); return ymd(d); }));
    const leaveSet = new Map();
    leaves.forEach(l => {
      const s = new Date(l.startDate); s.setHours(0,0,0,0);
      const e = new Date(l.endDate);   e.setHours(0,0,0,0);
      const cur = new Date(s);
      while (cur <= e) { leaveSet.set(ymd(cur), l); cur.setDate(cur.getDate() + 1); }
    });

    let leavesDays = 0, onTime = 0, lateIn = 0, earlyOut = 0, absent = 0;
    const cur = new Date(start);
    const today0 = new Date(); today0.setHours(0,0,0,0);

    while (cur <= end) {
      const k = ymd(cur);
      const weekend = weeklyOffs.includes(cur.getDay());
      if (!weekend && !holSet.has(k)) {
        const leave = leaveSet.get(k);
        if (leave && !['wfh','on-duty'].includes(leave.leaveType)) {
          leavesDays += leave.isHalfDay ? 0.5 : 1;
        } else if (attMap[k]?.status === 'On-Leave') {
          leavesDays += 1;
        } else if (leave && !attMap[k]) {
          onTime += 1;
        } else {
          const r = attMap[k];
          if (!r) { if (cur < today0) absent += 1; }
          else {
            if (r.status === 'Present' || r.status === 'Half-Day') {
              if (r.isLate) lateIn += 1; else onTime += 1;
              if (r.earlyOut) earlyOut += 1;
            }
            if (r.status === 'Absent') absent += 1;
          }
        }
      }
      cur.setDate(cur.getDate() + 1);
    }

    const totalWorkdays = (() => {
      let d = 0, c = new Date(start);
      while (c <= end) {
        if (!weeklyOffs.includes(c.getDay()) && !holSet.has(ymd(c))) d++;
        c.setDate(c.getDate() + 1);
      }
      return d;
    })();
    const pct = (n) => totalWorkdays ? Math.round((n / totalWorkdays) * 100) : 0;

    return { leavesDays, onTime, lateIn, earlyOut, absent, totalWorkdays, pct };
  }, [rows, holidays, leaves, month, isEmployee, weeklyOffs]);

  // -------- helpers --------
  const openDay = (cell) => setDetail({ show: true, date: cell.date, rec: cell.rec, holiday: cell.holiday, leave: cell.leave || null });
  const monthName = useMemo(() => month.toLocaleString(undefined, { month: 'long', year: 'numeric' }), [month]);

  // -------- admin upsert --------
  const saveAdmin = async (e) => {
    e.preventDefault(); setBusy(true); setErr(''); setMsg('');
    try {
      const { original, ...values } = formAdmin;
      await axios.post(api('/api/attendance/admin/upsert'), {
        ...values,
        clockIn: punchInstant(values.clockIn, original?.clockIn),
        clockOut: punchInstant(values.clockOut, original?.clockOut),
      }, authHeaders());
      setMsg('Attendance saved'); setShowAdmin(false); await load();
    } catch (e) { setErr(e?.response?.data?.message || 'Save failed'); }
    finally { setBusy(false); }
  };

  const toBackendLeaveType = (uiType) => {
    const map = { Casual: 'casual', Sick: 'sick', Maternity: 'maternity', WFH: 'wfh', OnDuty: 'on-duty' };
    return map[uiType] || 'casual';
  };

  const submitLeave = async (payload) => {
    setBusy(true); setErr(''); setMsg('');
    try {
      const employeeId = me?._id;
      if (!employeeId) throw new Error('Your employee profile is still opening. Try again in a moment.');
      const leaveType = toBackendLeaveType(payload.type);
      const startDate = payload.isMulti ? payload.startDate : payload.date;
      const endDate   = payload.isMulti ? payload.endDate   : payload.date;
      if (!startDate || !endDate) throw new Error('Please select date(s).');
      if (!payload.reason || !payload.reason.trim()) throw new Error('Please enter a reason.');
      let reason = payload.reason.trim();
      if (payload.type === 'WFH')   reason = `[WFH] ${reason}`;
      if (payload.type === 'OnDuty') reason = `[OnDuty] ${reason}`;
      const body = { employeeId, leaveType, startDate, endDate, reason, isHalfDay: !payload.isMulti && payload.isHalfDay === true, halfDaySession: payload.halfDaySession };
      await axios.post(api('/api/leaves'), body, authHeaders());
      setMsg('Request submitted');
      setShowLeave(false); setShowWFH(false); setShowOD(false);
      setApply({ ...apply, date: '', startDate: '', endDate: '', reason: '', isHalfDay: false, halfDaySession: '' });
      await load();
    } catch (e) {
      setErr(e?.response?.data?.message || e.message || 'Request failed');
    } finally { setBusy(false); }
  };

  // -------- weekly rows --------
  const weeklyRows = useMemo(() => {
    const today0 = new Date(); today0.setHours(0,0,0,0);
    const map = {}; rows.forEach(r => { const d = new Date(r.date); d.setHours(0,0,0,0); map[ymd(d)] = r; });
    const out = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today0); d.setDate(d.getDate() - i);
      const rec = map[ymd(d)];
      out.push(
        <tr key={d.toISOString()}>
          <td>{d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</td>
          <td>{rec ? rec.status : '—'}</td>
          <td>{rec ? Number(rec.hoursWorked || 0).toFixed(2) : '0.00'}</td>
        </tr>
      );
    }
    return out;
  }, [rows]);

  return (
    <ProtectedRoute roles={['Admin','HR','Manager','Employee']} modules={['Attendance']}>
      <div className="attn-pro">
        <Container className="attn-container">
          <div className="attn-header">
            <div>
              <small className="section-kicker">{isEmployee ? 'My workspace' : 'People operations'}</small>
              <h1 className="attn-title">Attendance</h1>
              
            </div>
            {canHR && !isEmployee && <AttendanceSettings onSaved={text=>{setMsg(text);setErr('');}}/>}
            {role!=='Employee' && <ViewSwitch name="attendance" mine={isEmployee} disabled={busy}
              onChange={mine=>setParams(mine?{}:{view:'team'},{replace:true})}/>}
          </div>

          {err && !showAdmin && <Alert variant="danger" className="attn-alert">{err}
            {changing && <Button size="sm" variant="link" onClick={()=>{setErr('');load()}}>Retry</Button>}
          </Alert>}
          {!isEmployee && filterError && <Alert variant="warning">Could not load the employee filter.
            <Button size="sm" variant="link" onClick={()=>retryFilter(n=>n+1)}>Retry</Button>
          </Alert>}
          {msg && <Alert variant="success" className="attn-alert">{msg}</Alert>}

          {isEmployee && !linked && (role==='Employee' ? <p>Ask HR to link your employee profile to this login.</p> : <StaffProfile/>)}
          {/* EMPLOYEE DASHBOARD */}
          {isEmployee && linked && !(changing && err) && (
            <>
              {/* tiles */}
              <Row className="g-3 mb-3 attendance-actions">
                <Col md={3}>
                  <Card className="attn-card h-100">
                    <Card.Body>
                      <div className="d-flex justify-content-between align-items-center">
                        <h2 className="attn-shift-title">Today’s shift</h2>
                        {today?.status && <Badge bg={STATUS_BADGE[today.status] || 'secondary'}>{today.status}</Badge>}
                      </div>
                      <div className="small text-muted mt-1">In: {today?.clockIn ? new Date(today.clockIn).toLocaleTimeString() : '—'}</div>
                      <div className="small text-muted">Out: {today?.clockOut ? new Date(today.clockOut).toLocaleTimeString() : '—'}</div>
                      <div className="mt-2 fw-semibold">
                        Hours: {today?.clockIn && !today?.clockOut
                          ? `${(liveMs / 3600000).toFixed(2)} (${hhmmssFromMs(liveMs)})`
                          : (today?.hoursWorked?.toFixed(2) || '0.00')}
                      </div>
                      {today?.breakMinutes>0&&<small>Breaks: {Math.round(today.breakMinutes)} min</small>}
                      <div className="mt-2 pv-punch-row">
                        {blocked?<strong role="status">Approved leave today</strong>:!today?.clockIn &&
                          <PunchButton className="btn attn-btn-primary" action="punch-in" disabled={busy || !punchReady}
                            onRecord={recorded} onError={setErr}>Punch In</PunchButton>}
                        {today?.clockIn && !today?.clockOut && (today.breaks?.some(b=>!b.end)
                          ? <Button size='sm' variant='outline-secondary' className='me-2' disabled={busy} onClick={()=>punch('break-end')}>End break</Button>
                          : [['lunch','Lunch break'],['short','Short break']].map(([kind,label])=><Button key={kind} size='sm' variant='outline-secondary' className='me-2' disabled={busy} onClick={()=>punch('break-start',kind)}>{label}</Button>))}
                        {today?.clockIn && !today?.clockOut && <PunchButton className="btn btn-danger attn-btn-danger" action="punch-out" disabled={busy}
                          onRecord={recorded} onError={setErr}>Punch Out</PunchButton>}
                        {today?.clockIn && today?.clockOut && <Button variant="outline-secondary" disabled>Completed</Button>}
                      </div>
                    </Card.Body>
                  </Card>
                </Col>

                {user.modules.includes('LeaveManagement') && <>
                <Col md={3}>
                  <Card className="attn-card h-100">
                    <Card.Body>
                      <div className="d-flex justify-content-between align-items-center">
                        <h6 className="mb-0">Leave</h6>
                      </div>
                      <div className="mt-2">CL Balance: <strong>{me?.leaveBalance?.casual ?? '—'}</strong></div>
                      <div>SL Balance: <strong>{me?.leaveBalance?.sick ?? '—'}</strong></div>
                      {typeof me?.leaveBalance?.maternity === 'number' && <div>ML Balance: <strong>{me.leaveBalance.maternity}</strong></div>}
                      <div className="mt-2">
                        <Button variant="success" onClick={() => { setApply({ ...apply, type: 'Casual' }); setShowLeave(true); }}>Apply</Button>
                      </div>
                    </Card.Body>
                  </Card>
                </Col>

                <Col md={3}>
                  <Card className="attn-card h-100">
                    <Card.Body>
                      <h6 className="mb-0">On Duty</h6>
                      <div className="text-muted small mt-2">Official work outside office.</div>
                      <div className="mt-2">
                        <Button variant="warning" onClick={() => { setApply({ ...apply, type: 'OnDuty' }); setShowOD(true); }}>Apply</Button>
                      </div>
                    </Card.Body>
                  </Card>
                </Col>

                <Col md={3}>
                  <Card className="attn-card h-100">
                    <Card.Body>
                      <h6 className="mb-0">WFH</h6>
                      <div className="text-muted small mt-2">Work From Home request.</div>
                      <div className="mt-2">
                        <Button variant="info" onClick={() => { setApply({ ...apply, type: 'WFH' }); setShowWFH(true); }}>Apply</Button>
                      </div>
                    </Card.Body>
                  </Card>
                </Col>
                </>}
              </Row>

              {/* Monthly status + calendar */}
              <Row className="g-3">
                <Col lg={4}>
                  <Card className="attn-card mb-3">
                    <Card.Header className="attn-card__header fw-semibold">Monthly Status</Card.Header>
                    <Card.Body>
                      {loading || changing || !monthlyStats ? (
                        <div className="text-center py-4"><Spinner animation="border" /></div>
                      ) : (
                        <>
                          <div className="mb-3">
                            <div className="d-flex justify-content-between"><span>Leaves</span><span>{monthlyStats.leavesDays}</span></div>
                            <ProgressBar now={monthlyStats.pct(monthlyStats.leavesDays)} />
                          </div>
                          <div className="mb-3">
                            <div className="d-flex justify-content-between"><span>On Time</span><span>{monthlyStats.onTime}</span></div>
                            <ProgressBar now={monthlyStats.pct(monthlyStats.onTime)} />
                          </div>
                          <div className="mb-3">
                            <div className="d-flex justify-content-between"><span>Late In</span><span>{monthlyStats.lateIn}</span></div>
                            <ProgressBar now={monthlyStats.pct(monthlyStats.lateIn)} />
                          </div>
                          <div className="mb-3">
                            <div className="d-flex justify-content-between"><span>Early Out</span><span>{monthlyStats.earlyOut}</span></div>
                            <ProgressBar now={monthlyStats.pct(monthlyStats.earlyOut)} />
                          </div>
                          <div>
                            <div className="d-flex justify-content-between"><span>Absent/No Info</span><span>{monthlyStats.absent}</span></div>
                            <ProgressBar now={monthlyStats.pct(monthlyStats.absent)} />
                          </div>
                        </>
                      )}
                    </Card.Body>
                  </Card>

                  <Card className="attn-card">
                    <Card.Header className="attn-card__header">This Week</Card.Header>
                    <Card.Body>
                      {loading || (changing && !err) ? <div className="text-center py-4"><Spinner animation="border" /></div> : (
                        <div className="table-wrap">
                          <Table bordered responsive hover className="attn-table m-0">
                            <thead><tr><th>Date</th><th>Status</th><th>Hours</th></tr></thead>
                            <tbody>{weeklyRows}</tbody>
                          </Table>
                        </div>
                      )}
                    </Card.Body>
                  </Card>
                </Col>

                <Col lg={8}>
                  <Card className="attn-card mb-3">
                    <Card.Header className="attn-card__header d-flex justify-content-between align-items-center">
                      <div className="d-flex align-items-center gap-2">
                        <Button aria-label="Previous month" variant="outline-secondary" size="sm" onClick={() => { const d = new Date(month); d.setDate(1); d.setMonth(d.getMonth() - 1); setMonth(d); }}>{'‹'}</Button>
                        <strong>{monthName}</strong>
                        <Button aria-label="Next month" variant="outline-secondary" size="sm" onClick={() => { const d = new Date(month); d.setDate(1); d.setMonth(d.getMonth() + 1); setMonth(d); }}>{'›'}</Button>
                      </div>
                      <div className="small">
                        <Badge bg="success" className="me-1">Present</Badge>
                        <Badge bg="warning" className="me-1">Half-day</Badge>
                        <Badge bg="info" className="me-1">On leave</Badge>
                        <Badge bg="secondary" className="me-1">Absent</Badge>
                        <Badge bg="light" text="dark" className="border">Holiday</Badge>
                      </div>
                    </Card.Header>
                    <Card.Body className="attn-calendar__card-body">
                      {loading || (changing && !err) ? <div className="text-center py-5"><Spinner animation="border" /></div> : (
                        <div className="attn-calendar">
                          <div className="attn-calendar__dow">
                            {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d => (
                              <div key={d} className="attn-calendar__dow-cell">{d}</div>
                            ))}
                          </div>
                          <div className="attn-calendar__grid">
                            {calendarCells.map((cell) => {
                              const { key, date, isOtherMonth, isWeekend, isToday, rec, holiday } = cell;
                              let label = '', badge = '';
                              if (holiday && !holiday.isOptional) { label = holiday.name; badge = 'light'; }
                              else if (rec?.status) {
                                label = rec.status === 'Present' ? 'Present'
                                  : rec.status === 'Half-Day' ? 'Half-day'
                                  : rec.status === 'On-Leave' ? 'On leave'
                                  : 'Absent';
                                badge = STATUS_BADGE[rec.status] || 'secondary';
                              } else if (isWeekend) { label = ''; }

                              return (
                                <button type="button"
                                  aria-label={[date.toDateString(), label || (isWeekend ? 'Weekly off' : ''), isToday ? 'Today' : ''].filter(Boolean).join(', ')}
                                  key={key}
                                  onClick={() => openDay(cell)}
                                  className={`attn-day ${isOtherMonth ? 'is-other' : ''}`}
                                >
                                  <div className="attn-day__head">
                                    <div className={`attn-day__date ${isOtherMonth ? 'text-muted' : ''}`}>{date.getDate()}</div>
                                    {isToday && <Badge bg="primary">Today</Badge>}
                                  </div>
                                  {label ? (
                                    <div className="attn-day__badge"><Badge bg={badge} text={badge==='light'?'dark':undefined}><span className="attn-status-long">{label}</span><span className="attn-status-short">{holiday && !holiday.isOptional?'Hol':({Present:'P','Half-day':'½','On leave':'L',Absent:'A'}[label] || label)}</span></Badge></div>
                                  ) : isWeekend ? (
                                    <div className="attn-day__muted">Weekly off</div>
                                  ) : (
                                    <div className="attn-day__muted">—</div>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </Card.Body>
                  </Card>
                </Col>
              </Row>

              {/* detail modal */}
              <Modal show={detail.show} onHide={() => setDetail({ show: false, date: null, rec: null, holiday: null, leave: null })} centered className="attn-modal">
                <Modal.Header closeButton><Modal.Title>{detail.date ? new Date(detail.date).toLocaleDateString() : 'Details'}</Modal.Title></Modal.Header>
                <Modal.Body>
                  {detail.holiday && <Alert variant="light" className="border mb-3"><strong>Holiday:</strong> {detail.holiday.name}</Alert>}
                  {detail.leave && (
                    <Alert variant="info">
                      🏝 <strong>Approved Leave</strong>
                      <div>Type: {detail.leave.leaveType || '—'}</div>
                      {detail.leave.isHalfDay ? <div>Duration: Half-Day {detail.leave.halfDaySession ? `(${detail.leave.halfDaySession})` : ''}</div> : <div>Duration: Full Day</div>}
                      <div>From: {new Date(detail.leave.startDate).toLocaleDateString()} • To: {new Date(detail.leave.endDate).toLocaleDateString()}</div>
                      {detail.leave.notes && <div className="text-muted"><em>{detail.leave.notes}</em></div>}
                    </Alert>
                  )}
                  {detail.rec ? (
                    <>
                      <p><strong>Status:</strong> <Badge bg={STATUS_BADGE[detail.rec.status] || 'secondary'}>{detail.rec.status}</Badge> {detail.rec.isLate ? '• Late' : ''}</p>
                      <p><strong>Clock In:</strong> {detail.rec.clockIn ? new Date(detail.rec.clockIn).toLocaleTimeString() : '—'}</p>
                      <p><strong>Clock Out:</strong> {detail.rec.clockOut ? new Date(detail.rec.clockOut).toLocaleTimeString() : '—'}</p>
                      <p><strong>Hours:</strong> {Number(detail.rec.hoursWorked || 0).toFixed(2)}</p>
                      <PunchEvidence record={detail.rec}/>
                      {detail.rec.location && <p><strong>Location:</strong> <a href={`https://maps.google.com/?q=${detail.rec.location}`} target="_blank" rel="noreferrer">{detail.rec.location}</a></p>}
                      {detail.rec.notes && <p className="text-muted mb-0"><em>{detail.rec.notes}</em></p>}
                    </>
                  ) : (!detail.leave && <p className="text-muted mb-0">No attendance record.</p>)}
                </Modal.Body>
              </Modal>

              {/* Apply Leave modal */}
              <Modal show={showLeave} onHide={() => setShowLeave(false)} centered className="attn-modal">
                <Modal.Header closeButton><Modal.Title>Leave Application</Modal.Title></Modal.Header>
                <Modal.Body>
                  <Form>
                    <Row className="g-2">
                      <Col md={6}>
                        <Form.Label>Application for</Form.Label>
                        <div className="d-flex gap-3">
                          <Form.Check type="radio" label="Single Day" checked={!apply.isMulti} onChange={() => setApply({ ...apply, isMulti: false })} />
                          <Form.Check type="radio" label="Multiple Days" checked={apply.isMulti} onChange={() => setApply({ ...apply, isMulti: true })} />
                        </div>
                      </Col>
                      <Col md={6}>
                        <Form.Label>Type</Form.Label>
                        <Form.Select value={apply.type} onChange={(e) => setApply({ ...apply, type: e.target.value })}>
                          <option value="Casual">Casual</option>
                          <option value="Sick">Sick</option>
                          <option value="Maternity">Maternity</option>
                          <option value="WFH">WFH</option>
                          <option value="OnDuty">OnDuty</option>
                        </Form.Select>
                      </Col>
                      {!apply.isMulti ? (
                        <Col md={6}><Form.Label>Date</Form.Label><Form.Control type="date" value={apply.date} onChange={(e) => setApply({ ...apply, date: e.target.value })} /></Col>
                      ) : (
                        <>
                          <Col md={6}><Form.Label>Start Date</Form.Label><Form.Control type="date" value={apply.startDate} onChange={(e) => setApply({ ...apply, startDate: e.target.value })} /></Col>
                          <Col md={6}><Form.Label>End Date</Form.Label><Form.Control type="date" value={apply.endDate} onChange={(e) => setApply({ ...apply, endDate: e.target.value })} /></Col>
                        </>
                      )}
                      <Col md={12}>
                        <Form.Label>Category</Form.Label>
                        <div className="d-flex gap-3">
                          <Form.Check type="checkbox" label="Half Day" checked={apply.isHalfDay} onChange={(e) => setApply({ ...apply, isHalfDay: e.target.checked, halfDaySession: '' })} />
                          <Form.Check type="radio" name="half" label="First Half" disabled={!apply.isHalfDay} checked={apply.halfDaySession === 'First Half'} onChange={() => setApply({ ...apply, halfDaySession: 'First Half' })} />
                          <Form.Check type="radio" name="half" label="Second Half" disabled={!apply.isHalfDay} checked={apply.halfDaySession === 'Second Half'} onChange={() => setApply({ ...apply, halfDaySession: 'Second Half' })} />
                        </div>
                      </Col>
                      <Col md={12}><Form.Label>Reason</Form.Label><Form.Control value={apply.reason} onChange={(e) => setApply({ ...apply, reason: e.target.value })} placeholder="Optional" /></Col>
                    </Row>
                  </Form>
                </Modal.Body>
                <Modal.Footer>
                  <Button variant="secondary" onClick={() => setShowLeave(false)} disabled={busy}>Close</Button>
                  <Button className="attn-btn-primary" onClick={() => submitLeave(apply)} disabled={busy || (!apply.isMulti && !apply.date) || (apply.isMulti && (!apply.startDate || !apply.endDate))}>
                    {busy ? 'Submitting...' : 'Submit'}
                  </Button>
                </Modal.Footer>
              </Modal>

              {/* WFH modal */}
              <Modal show={showWFH} onHide={() => setShowWFH(false)} centered className="attn-modal">
                <Modal.Header closeButton><Modal.Title>Work From Home</Modal.Title></Modal.Header>
                <Modal.Body>
                  <Form>
                    <Row className="g-2">
                      <Col md={6}><Form.Label>Date</Form.Label><Form.Control type="date" value={apply.date} onChange={(e) => setApply({ ...apply, date: e.target.value })} /></Col>
                      <Col md={12}><Form.Label>Reason</Form.Label><Form.Control value={apply.reason} onChange={(e) => setApply({ ...apply, reason: e.target.value })} placeholder="Brief reason" /></Col>
                    </Row>
                  </Form>
                </Modal.Body>
                <Modal.Footer>
                  <Button variant="secondary" onClick={() => setShowWFH(false)} disabled={busy}>Close</Button>
                  <Button className="attn-btn-primary" onClick={() => submitLeave({ ...apply, type: 'WFH', isMulti: false })} disabled={busy || !apply.date}>{busy ? 'Submitting...' : 'Submit'}</Button>
                </Modal.Footer>
              </Modal>

              {/* On Duty modal */}
              <Modal show={showOD} onHide={() => setShowOD(false)} centered className="attn-modal">
                <Modal.Header closeButton><Modal.Title>On Duty</Modal.Title></Modal.Header>
                <Modal.Body>
                  <Form>
                    <Row className="g-2">
                      <Col md={6}><Form.Label>Date</Form.Label><Form.Control type="date" value={apply.date} onChange={(e) => setApply({ ...apply, date: e.target.value })} /></Col>
                      <Col md={12}><Form.Label>Reason</Form.Label><Form.Control value={apply.reason} onChange={(e) => setApply({ ...apply, reason: e.target.value })} placeholder="Client visit / Govt. office / etc." /></Col>
                    </Row>
                  </Form>
                </Modal.Body>
                <Modal.Footer>
                  <Button variant="secondary" onClick={() => setShowOD(false)} disabled={busy}>Close</Button>
                  <Button className="attn-btn-primary" onClick={() => submitLeave({ ...apply, type: 'OnDuty', isMulti: false })} disabled={busy || !apply.date}>{busy ? 'Submitting...' : 'Submit'}</Button>
                </Modal.Footer>
              </Modal>
            </>
          )}

          {/* HR / MANAGER VIEW */}
          {!isEmployee && (
            <>
              <Card className="attn-card mb-3">
                <Card.Body>
                  <Row className="g-2">
                    <Col md={3}><Form.Label>From</Form.Label><Form.Control type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Col>
                    <Col md={3}><Form.Label>To</Form.Label><Form.Control type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Col>
                    <Col md={3}>
                      <Form.Label>Status</Form.Label>
                      <Form.Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
                        <option value="">All</option>
                        <option value="Present">Present</option>
                        <option value="Half-Day">Half-Day</option>
                        <option value="On-Leave">On-Leave</option>
                        <option value="Absent">Absent</option>
                      </Form.Select>
                    </Col>
                    <Col md={3}>
                      <Form.Label>Employee</Form.Label>
                      <Form.Select value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })}>
                        <option value="">All</option>
                        {employees.map(e => <option key={e._id} value={e._id}>{e.name}</option>)}
                      </Form.Select>
                    </Col>
                  </Row>
                  {canHR && <div className="mt-3"><Button className="attn-btn-primary" onClick={() => { setFormAdmin({ employeeId: '', date: '', clockIn: '', clockOut: '', status: '', notes: '' }); setErr(''); setShowAdmin(true); }}>Add / Edit Attendance</Button></div>}
                </Card.Body>
              </Card>

              <Card className="attn-card">
                <Card.Header className="attn-card__header d-flex justify-content-between align-items-center flex-wrap gap-2">
                  Attendance Records
                  {(page > 1 || hasMore) && <nav aria-label="Attendance pages" className="d-flex align-items-center gap-2">
                    <Button size="sm" variant="outline-secondary" disabled={page===1||busy} onClick={()=>setPage(p=>p-1)}>Previous</Button>
                    <small aria-live="polite">Page {page}</small>
                    <Button size="sm" variant="outline-secondary" disabled={!hasMore||changing||busy} onClick={()=>setPage(p=>p+1)}>Next</Button>
                  </nav>}
                </Card.Header>
                <Card.Body>
                  {loading || (changing && !err) ? <div className="text-center py-4"><Spinner animation="border" /></div> : (
                    <div className="table-wrap">
                      <Table bordered responsive hover className="attn-table m-0">
                        <thead>
                          <tr>
                            <th>Date</th><th>Employee</th><th>Clock In</th><th>Clock Out</th>
                            <th>Status</th><th>Hours</th><th>Late</th><th>Overtime (mins)</th>
                            <th>Method</th><th>Verification</th>{canHR && <th style={{ width: 110 }}>Action</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {!changing && rows.length ? rows.map(r => (
                            <tr key={r._id}>
                              <td>{new Date(r.date).toLocaleDateString()}</td>
                              <td>{r.employeeId?.name || '—'}</td>
                              <td>{r.clockIn ? new Date(r.clockIn).toLocaleTimeString() : '—'}</td>
                              <td>{r.clockOut ? new Date(r.clockOut).toLocaleTimeString() : '—'}</td>
                              <td>{r.status}</td>
                              <td>{Number(r.hoursWorked || 0).toFixed(2)}</td>
                              <td>{r.isLate ? 'Yes' : 'No'}</td>
                              <td>{r.overtimeMins || 0}</td>
                              <td>{r.method}</td>
                              <td>{r.verifiedUntil && Date.parse(r.verifiedUntil)>Date.now()?<PunchEvidence record={r}/>:r.location || (r.verifiedUntil?'Expired':'—')}</td>
                              {canHR && <td><Button size="sm" className="attn-btn-outline" disabled={!r.employeeId?._id || r.employeeId._id===user.employeeId} title={r.employeeId?._id===user.employeeId?"Ask another reviewer to correct your attendance":undefined} onClick={() => {
                                setFormAdmin({
                                  employeeId: r.employeeId?._id || '',
                                  date: ymd(r.date),
                                  original: {clockIn:r.clockIn,clockOut:r.clockOut},
                                  clockIn: localMinute(r.clockIn),
                                  clockOut: localMinute(r.clockOut),
                                  status: r.status || '',
                                  notes: r.notes || '',
                                });
                                setErr(''); setShowAdmin(true);
                              }}>Edit</Button></td>}
                            </tr>
                          )) : <tr><td colSpan={canHR ? 11 : 10}>No records</td></tr>}
                        </tbody>
                      </Table>
                    </div>
                  )}
                </Card.Body>
              </Card>

              {/* Admin Upsert Modal */}
              <Modal show={showAdmin} onHide={() => setShowAdmin(false)} centered className="attn-modal">
                <Modal.Header closeButton><Modal.Title>Save Attendance</Modal.Title></Modal.Header>
                <Form onSubmit={saveAdmin}>
                  <Modal.Body>
                    {err && <Alert variant="danger">{err}</Alert>}
                    <Row className="g-2">
                      <Col md={6}>
                        <Form.Label>Employee</Form.Label>
                        <Form.Select disabled={Boolean(formAdmin.original)} value={formAdmin.employeeId} onChange={(e) => setFormAdmin({ ...formAdmin, employeeId: e.target.value })} required>
                          <option value="">Select</option>
                          {employees.filter(e=>e._id!==user.employeeId).map(e => <option key={e._id} value={e._id}>{e.name}</option>)}
                        </Form.Select>
                      </Col>
                      <Col md={6}><Form.Label>Date</Form.Label><Form.Control type="date" disabled={Boolean(formAdmin.original)} value={formAdmin.date} onChange={(e) => setFormAdmin({ ...formAdmin, date: e.target.value })} required /></Col>
                      <Col md={6}><Form.Label>Clock In</Form.Label><Form.Control type="datetime-local" value={formAdmin.clockIn} onChange={(e) => setFormAdmin({ ...formAdmin, clockIn: e.target.value })} /></Col>
                      <Col md={6}><Form.Label>Clock Out</Form.Label><Form.Control type="datetime-local" value={formAdmin.clockOut} onChange={(e) => setFormAdmin({ ...formAdmin, clockOut: e.target.value })} /></Col>
                      <Col md={6}>
                        <Form.Label>Status (optional)</Form.Label>
                        <Form.Select value={formAdmin.status} onChange={(e) => setFormAdmin({ ...formAdmin, status: e.target.value })}>
                          <option value="">Auto (from shift)</option>
                          <option value="Present">Present</option>
                          <option value="Half-Day">Half-Day</option>
                          <option value="On-Leave">On-Leave</option>
                          <option value="Absent">Absent</option>
                        </Form.Select>
                      </Col>
                      <Col md={6}><Form.Label>Notes</Form.Label><Form.Control value={formAdmin.notes} onChange={(e) => setFormAdmin({ ...formAdmin, notes: e.target.value })} placeholder="Optional" /></Col>
                    </Row>
                  </Modal.Body>
                  <Modal.Footer>
                    <Button variant="secondary" onClick={() => setShowAdmin(false)} disabled={busy}>Cancel</Button>
                    <Button type="submit" className="attn-btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Save'}</Button>
                  </Modal.Footer>
                </Form>
              </Modal>
            </>
          )}
        </Container>
      </div>
    </ProtectedRoute>
  );
}
