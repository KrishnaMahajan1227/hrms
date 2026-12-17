import { Suspense, useContext, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Offcanvas } from 'react-bootstrap';
import { AuthContext } from '../context/authContext';
import TopBar from './TopBar';
import SidebarNav from './SidebarNav';
import '../styles/workplace.css';

export default function AppShell(){
 const {user}=useContext(AuthContext);
 const {pathname,search}=useLocation(),main=useRef(null);
 const [mobile,setMobile]=useState(()=>window.matchMedia('(max-width: 960px)').matches);
 const [drawer,setDrawer]=useState(false);
 const [compact,setCompact]=useState(()=>localStorage.getItem('hr:compact')==='1');
 useEffect(()=>{
   const media=window.matchMedia('(max-width: 960px)');
   function sync(){setMobile(media.matches);setDrawer(false)}
   media.addEventListener('change',sync);
   return ()=>media.removeEventListener('change',sync)
 },[]);
 useEffect(()=>{main.current.scrollTop=0;setDrawer(false)},[pathname,search]);
 function resize(){
   if(mobile){setDrawer(v=>!v);return}
   localStorage.setItem('hr:compact',compact?'0':'1');setCompact(v=>!v)
 }
 const sidebar=<SidebarNav user={user} compact={!mobile&&compact} mobile={mobile} onNavigate={()=>setDrawer(false)}/>;
 return <div className={'app-shell atlas studio'+(!mobile&&compact?' compact':'')}>
 <a href="#workspace" className="skip-main">Skip to workspace</a>
 {mobile?<Offcanvas show={drawer} onHide={()=>setDrawer(false)} placement="start" aria-label="Workspace navigation" className="studio-drawer">{sidebar}</Offcanvas>:sidebar}
 <TopBar compact={compact} mobile={mobile} drawer={drawer} onToggle={resize}/>
 <main ref={main} tabIndex="-1" id="workspace" className="app-shell__content">
 <Suspense fallback={<div className="route-placeholder" aria-label="Opening workspace" role="status"/>}><Outlet/></Suspense>
 </main>
 </div>
}
