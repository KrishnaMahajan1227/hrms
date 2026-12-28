import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Modal } from 'react-bootstrap';
import { Camera, LocateFixed, MapPin, RefreshCw, ShieldCheck } from 'lucide-react';
import axios from 'axios';
import { apiBase } from '../api';
import '../styles/punch.css';

const api = apiBase + '/api/attendance/';
const explain = e => e.response?.data?.message || e.message || 'Unable to save attendance. Refresh and try again.';
const stop = stream => stream?.getTracks().forEach(track => track.stop());
const distance = (a,b) => {
  const rad = x => x*Math.PI/180;
  const h = Math.sin(rad(b.latitude-a.latitude)/2)**2 + Math.cos(rad(a.latitude))*Math.cos(rad(b.latitude))*
    Math.sin(rad(b.longitude-a.longitude)/2)**2;
  return 12742000*Math.asin(Math.sqrt(Math.min(1,h)));
};

function CameraPanel({ photo, onPhoto }) {
  const video = useRef(null);
  const [attempt,retry] = useState(0);
  const [ready,setReady] = useState(false);
  const [error,setError] = useState('');
  useEffect(()=>{
    if (photo) return;
    let ended=false, stream;
    setReady(false);
    setError('');
    async function open() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error();
        stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{
          facingMode:{ideal:'user'},width:{ideal:720},height:{ideal:720}
        }});
        if(ended) return stop(stream);
        video.current.srcObject=stream;
        stream.getVideoTracks()[0].onended=()=>{
          if(!ended){setReady(false);setError('Camera disconnected. Try again.');}
        };
        await video.current.play();
      } catch {
        if(!ended) setError('Allow camera access in your browser, close other camera apps and retry.');
        stop(stream);
      }
    }
    open();
    return ()=>{ended=true;stop(stream);};
  },[photo,attempt]);
  function capture() {
    const v=video.current, size=Math.min(v.videoWidth,v.videoHeight);
    if(!size || v.readyState<2) return setError('Wait for the camera preview and try again.');
    const c=document.createElement('canvas');
    c.width=c.height=480;
    c.getContext('2d').drawImage(v,(v.videoWidth-size)/2,(v.videoHeight-size)/2,size,size,0,0,480,480);
    onPhoto(c.toDataURL('image/jpeg',0.78).split(',')[1]);
  }
  return <div className="pv-camera">
    <div className="pv-frame">
      {photo?<img src={'data:image/jpeg;base64,'+photo} alt="Captured selfie"/>:
        <video ref={video} autoPlay playsInline muted onPlaying={()=>setReady(true)} aria-label="Live camera"/>}
      {!photo&&!ready&&<span>{error?'Camera unavailable':'Opening camera…'}</span>}
    </div>
    <div>
      <h3><Camera size={17}/> {photo?'Selfie captured':'Live selfie'}</h3>
      <p>{photo?'Check that your face is clear.':error||'Centre your face and look at the camera.'}</p>
      {photo?<Button variant="outline-secondary" onClick={()=>onPhoto('')}>Retake</Button>:
        error?<Button variant="outline-secondary" onClick={()=>retry(n=>n+1)}>Retry camera</Button>:
        <Button disabled={!ready} onClick={capture}>Take selfie</Button>}
    </div>
  </div>;
}

function CaptureDialog({ policy, action, close, save, saving, error }) {
  const [photo,setPhoto]=useState('');
  const [fix,setFix]=useState(null);
  const [reason,setReason]=useState('');
  const [attempt,refresh]=useState(0);
  const [now,tick]=useState(Date.now);
  const expired=now>=Date.parse(policy.expiresAt);
  useEffect(()=>{
    const id=setInterval(()=>tick(Date.now()),1000);
    return ()=>clearInterval(id);
  },[]);
  useEffect(()=>{
    if(!policy.gps || expired) return;
    let alive=true;
    setReason(''); setFix(null);
    if(!navigator.geolocation){setReason('Location is unavailable on this device.');return;}
    navigator.geolocation.getCurrentPosition(({coords,timestamp})=>{
      if(!alive) return;
      setFix({latitude:coords.latitude,longitude:coords.longitude,accuracy:coords.accuracy,timestamp});
    },e=>{ if(alive) setReason(e.code===1?'Allow location access in your browser, then refresh.':'No GPS fix. Enable precise location and refresh.'); },
    {enableHighAccuracy:true,timeout:15000,maximumAge:0});
    return ()=>{alive=false;};
  },[policy.gps,attempt,expired]);
  const sites = fix ? policy.sites.map(s=>({...s,d:distance(fix,s)})).sort((a,b)=>a.d-b.d):[];
  const hit = sites.find(s=>s.d<=s.radius && fix.accuracy<=s.radius);
  const nearest=sites[0];
  const waiting=!fix&&!reason;
  const issue=reason || (fix && (
    now-fix.timestamp>75000 ? 'Reading expired. Refresh location.' :
    fix.accuracy>policy.accuracy || fix.accuracy<=0 ? 'Enable precise location and refresh. Required accuracy is '+policy.accuracy+' m.' :
    nearest&&!hit ? (sites.some(s=>s.d<=s.radius)?'Improve GPS accuracy and refresh.':
      'Outside '+nearest.name+' · '+Math.ceil(nearest.d-nearest.radius)+' m beyond the boundary.') : ''));
  const blocked=expired || (policy.gps && (!fix || issue)) || (policy.selfie&&!photo);
  const label=action==='punch-in'?'punch in':'punch out';
  return <Modal show centered scrollable className="pv-modal" onHide={saving?()=>{}:close} aria-labelledby="pv-title">
    <Modal.Header closeButton={!saving}><Modal.Title id="pv-title">Verify {label}</Modal.Title></Modal.Header>
    <Modal.Body>
      {expired?<Alert variant="warning">This session expired. Close and start again.</Alert>:<>
        {policy.gps&&<div className={'pv-location '+(issue?'is-warning':'')}>
          <div><h3><MapPin size={18}/> {issue?'Check location':waiting?'Finding location…':hit?.name||'Location captured'}</h3>
            <p role="status">{issue|| (waiting?'Waiting for GPS…':(hit?'Inside '+hit.radius+' m radius · ':'')+'Accuracy ±'+Math.ceil(fix.accuracy)+' m')}</p>
            {policy.exemption&&<small>Approved {policy.exemption==='wfh'?'work from home':'on-duty work'} · office boundary waived</small>}
          </div>
          <button type="button" aria-label="Refresh location" title="Refresh location" disabled={waiting||saving} onClick={()=>refresh(n=>n+1)}>
            {waiting?<LocateFixed size={18}/>:<RefreshCw size={18}/>}
          </button>
        </div>}
        {policy.selfie&&<CameraPanel photo={photo} onPhoto={setPhoto}/>}
        <p className="pv-disclosure"><ShieldCheck size={16}/>Only this punch is recorded. You, your reporting manager, HR and admins can view the evidence for {policy.retainDays} day{policy.retainDays===1?'':'s'}.</p>
        {error&&<Alert variant="danger" role="alert">{error}</Alert>}
      </>}
    </Modal.Body>
    <Modal.Footer><Button variant="outline-secondary" disabled={saving} onClick={close}>Cancel</Button>
      <Button disabled={!!blocked||saving} onClick={()=>save({captureId:policy.captureId,position:fix,selfie:photo})}>
        {saving?'Saving…':'Confirm '+label}</Button></Modal.Footer>
  </Modal>;
}

export default function PunchButton({children, action, disabled, onRecord, onError, className}) {
  const [policy,setPolicy]=useState(null);
  const [busy,working]=useState(false);
  const [error,report]=useState('');
  async function save(payload) {
    working(true);report('');
    try {
      const {data}=await axios.post(api+action,payload);
      setPolicy(null);
      await onRecord(data);
    } catch(e) {
      if(policy) report(explain(e));
      else onError(explain(e));
    } finally { working(false); }
  }
  async function start() {
    working(true);report('');onError('');
    try {
      const {data}=await axios.post(api+'verification/start',{action});
      if(data.required===false) return await save({});
      if(!window.isSecureContext) throw new Error('Open the secure HTTPS site to use camera or location.');
      if(!data.captureId) throw new Error('Verification is unavailable. Please refresh.');
      setPolicy(data);
    } catch(e) { onError(explain(e)); }
    finally { working(false); }
  }
  return <>
    <button type="button" className={className} disabled={disabled||busy} onClick={start}>{busy?'Please wait…':children}</button>
    {policy&&<CaptureDialog policy={policy} action={action} close={()=>setPolicy(null)} saving={busy} save={save} error={error}/>}
  </>;
}
