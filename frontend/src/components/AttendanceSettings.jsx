import { useRef, useState } from 'react';
import { Alert, Button, Modal } from 'react-bootstrap';
import { Camera, Crosshair, LocateFixed, MapPin, Plus, Settings2, Trash2 } from 'lucide-react';
import axios from 'axios';
import { apiBase } from '../api';
import '../styles/punch.css';

const url=apiBase+'/api/attendance/verification/settings';
const message=e=>e.response?.data?.message||'Could not reach attendance settings. Please try again.';
const empty=()=>({name:'',latitude:'',longitude:'',radius:150});

export default function AttendanceSettings({onSaved}) {
  const [open,show]=useState(false);
  const [form,setForm]=useState(null);
  const [saving,setSaving]=useState(false);
  const [locating,locate]=useState(-1);
  const [error,report]=useState('');
  const seq=useRef(0);
  const saved=useRef(null);
  const change=fields=>setForm(f=>({...f,...fields}));
  const patch=(i,fields)=>setForm(f=>({...f,sites:f.sites.map((s,j)=>i===j?{...s,...fields}:s)}));
  const close=()=>{seq.current++;locate(-1);show(false);};
  async function load(){
    const n=++seq.current;
    setForm(null);show(true);report('');
    try{
      const {data}=await axios.get(url,{fresh:true});
      if(n===seq.current) { saved.current=data; setForm(data); }
    }catch(e){if(n===seq.current) report(message(e));}
  }
  function fillPosition(i) {
    if(!navigator.geolocation) return report('Open the HTTPS site on a device with location access.');
    const n=++seq.current;
    report(''); locate(i);
    navigator.geolocation.getCurrentPosition(({coords})=>{
      if(n!==seq.current) return;
      locate(-1);
      if(coords.accuracy>Math.min(form.accuracy,Number(form.sites[i].radius)))
        return report('Current accuracy is ±'+Math.ceil(coords.accuracy)+' m. Try again with precise location or enter coordinates manually.');
      patch(i,{latitude:+coords.latitude.toFixed(6),longitude:+coords.longitude.toFixed(6)});
    },()=>{if(n===seq.current){locate(-1);report('Location unavailable. Allow precise location or enter the office coordinates.');}},
    {enableHighAccuracy:true,timeout:15000,maximumAge:0});
  }
  async function save(e){
    e.preventDefault();
    setSaving(true);report('');
    try{
      // Preserve previously saved offices when the section is disabled mid-edit.
      const sites=form.fence?form.sites.map(s=>({
        name:s.name,latitude:s.latitude===''?null:Number(s.latitude),
        longitude:s.longitude===''?null:Number(s.longitude),radius:Number(s.radius)
      })):saved.current.sites;
      await axios.put(url,{...form,sites,
        accuracy:form.gps?Number(form.accuracy):saved.current.accuracy,
        retainDays:form.gps||form.selfie?Number(form.retainDays):saved.current.retainDays});
      close();onSaved('Attendance settings saved. The new rules apply to the next punch.');
    }catch(e){report(message(e));}
    finally{setSaving(false);}
  }
  const toggle=(key,label,detail,icon)=>(
    <label className="pv-switch">{icon}<span><b>{label}</b><small>{detail}</small></span>
      <input type="checkbox" role="switch" aria-label={label} checked={form[key]} onChange={e=>{
        const value=e.target.checked;
        const fields={[key]:value};
        if(key==='fence'&&value){fields.gps=true;if(!form.sites.length) fields.sites=[empty()];}
        if(key==='gps'&&!value) fields.fence=false;
        change(fields);
      }}/>
    </label>);
  return <>
    <button type="button" className="pv-settings" onClick={load}><Settings2 size={17}/>Attendance settings</button>
    <Modal show={open} onHide={saving?()=>{}:close} centered scrollable className="pv-modal" size="lg" aria-labelledby="settings-title">
      <Modal.Header closeButton={!saving}><Modal.Title id="settings-title">Attendance settings</Modal.Title></Modal.Header>
      <Modal.Body>
        {!form&&!error&&<p role="status">Loading settings…</p>}
        {form&&<form id="pv-settings-form" onSubmit={save}>
          <p className="pv-intro">Choose how everyone in this company verifies attendance. Changes apply to new punches only.</p>
          <fieldset disabled={saving||locating>=0}>
            {toggle('gps','Require GPS','Capture precise location at the time of the punch.',<LocateFixed size={20}/>)}
            {toggle('selfie','Require selfie','Take a fresh camera photo. No gallery uploads.',<Camera size={20}/>)}
            {toggle('fence','Office geofencing','Require GPS inside any listed office. Approved full-day WFH and on-duty staff may work outside.',<MapPin size={20}/>)}
            {(form.gps||form.selfie)&&<div className="pv-fields">
              <label>Verify on<select value={form.onExit?'both':'in'} onChange={e=>change({onExit:e.target.value==='both'})}>
                <option value="both">Punch in and out</option><option value="in">Punch in only</option>
              </select></label>
              {form.gps&&<label>Max GPS error (m)<input type="number" min="10" max="500" required value={form.accuracy} onChange={e=>change({accuracy:e.target.value})}/></label>}
              <label>Keep evidence (days)<input type="number" min="1" max="90" required value={form.retainDays} onChange={e=>change({retainDays:e.target.value})}/></label>
            </div>}
            {form.fence&&<>
              <h3>Office boundaries</h3>
              <p>Use the centre of each office. Set a radius between 25 and 10,000 metres.</p>
              {form.sites.map((s,i)=><div className="pv-site" key={i}>
                <div className="pv-fields">
                  <label>Office name<input required maxLength={80} placeholder="Main office" value={s.name} onChange={e=>patch(i,{name:e.target.value})}/></label>
                  <label>Radius (m)<input required type="number" min="25" max="10000" value={s.radius} onChange={e=>patch(i,{radius:e.target.value})}/></label>
                  {['latitude','longitude'].map((k,idx)=><label key={k}>{idx?'Longitude':'Latitude'}<input required type="number" step="any" min={idx?-180:-90} max={idx?180:90} value={s[k]} onChange={e=>patch(i,{[k]:e.target.value})}/></label>)}
                </div>
                <div className="pv-site-tools">
                  <button type="button" onClick={()=>fillPosition(i)}><Crosshair size={16}/>{locating===i?'Locating…':'Use my location'}</button>
                  <button type="button" disabled={form.sites.length===1} onClick={()=>change({sites:form.sites.filter((_,j)=>j!==i)})}><Trash2 size={15}/>Remove</button>
                </div>
              </div>)}
              {form.sites.length<25&&<Button variant="outline-secondary" type="button" onClick={()=>change({sites:[...form.sites,empty()]})}><Plus size={16}/> Add office</Button>}
            </>}
          </fieldset>
        </form>}
        {error&&<Alert variant="danger" role="alert">{error}</Alert>}
      </Modal.Body>
      <Modal.Footer><Button variant="outline-secondary" disabled={saving} onClick={close}>Cancel</Button>
        {form?<Button type="submit" form="pv-settings-form" disabled={saving||locating>=0}>{saving?'Saving…':'Save settings'}</Button>:error&&<Button onClick={load}>Retry</Button>}
      </Modal.Footer>
    </Modal>
  </>;
}
