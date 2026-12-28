import { useState } from 'react';
import { Alert, Modal } from 'react-bootstrap';
import { ShieldCheck } from 'lucide-react';
import axios from 'axios';
import { apiBase } from '../api';

export default function PunchEvidence({record}) {
  const [open,show]=useState(false);
  const [items,display]=useState([]);
  const [error,report]=useState('');
  if(!record.verifiedUntil || Date.parse(record.verifiedUntil)<=Date.now()) return null;
  async function load(){
    show(true);display([]);report('');
    try{
      const {data}=await axios.get(apiBase+'/api/attendance/verification/records/'+record._id,{responseType:'json',fresh:true});
      display(data);
    }catch(e){report(e.response?.data?.message||'Could not open verification details.');}
  }
  return <>
    <button className="pv-evidence" onClick={load}><ShieldCheck size={15}/> View proof</button>
    <Modal show={open} centered scrollable className="pv-modal" onHide={()=>{show(false);display([]);}} aria-labelledby="proof-title">
      <Modal.Header closeButton><Modal.Title id="proof-title">Attendance proof</Modal.Title></Modal.Header>
      <Modal.Body>
        <p>{record.employeeId?.name||'My attendance'} · {new Date(record.date).toLocaleDateString('en-GB',{timeZone:'Asia/Kolkata',dateStyle:'long'})}</p>
        {error?<Alert variant="danger">{error}</Alert>:!items.length&&<p role="status">Loading evidence…</p>}
        {items.map(item=><div className="pv-proof" key={item.action}>
          {item.selfie&&<img alt={item.action+' selfie'} src={'data:image/jpeg;base64,'+item.selfie}/>}
          <div><h3>{item.action==='punch-in'?'Punch in':'Punch out'}</h3>
            {Date.parse(item.action==='punch-in'?record.clockIn:record.clockOut)!==Date.parse(item.at)&&<small>Original punch before correction</small>}
            <p>{new Date(item.at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST</p>
            {item.site&&<b>{item.site} · {item.distance} m from centre</b>}
            {item.exemption&&<b>Approved {item.exemption}</b>}
            {item.latitude!=null&&<p><a target="_blank" rel="noreferrer" href={'https://maps.google.com/?q='+item.latitude+','+item.longitude}>
              {item.latitude.toFixed(6)}, {item.longitude.toFixed(6)}</a> · ±{Math.ceil(item.accuracy)} m</p>}
            <small>Expires {new Date(item.expiresAt).toLocaleDateString('en-GB')}</small>
          </div>
        </div>)}
      </Modal.Body>
    </Modal>
  </>;
}
