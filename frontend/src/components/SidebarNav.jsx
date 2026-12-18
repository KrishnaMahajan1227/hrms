import {Link,useLocation} from 'react-router-dom';
import {workspaceMenu,selectedDestination} from './workspaceMenu.mjs';
import {preloadScreen} from '../routes/preload';
import Identity from './Identity';
import NavIcon from './NavIcon';
import {ChevronDown,X,Users,BriefcaseBusiness,Wallet,Target,LifeBuoy,CalendarDays,KeyRound} from 'lucide-react';
import {useEffect,useMemo,useRef,useState} from 'react';
const icons={'Daily work':CalendarDays,'People & access':Users,Hiring:BriefcaseBusiness,Payroll:Wallet,Performance:Target,'Support & reports':LifeBuoy,Account:KeyRound};
export default function SidebarNav({user,compact,mobile,onNavigate}){
 const hover=useRef();
 useEffect(()=>()=>clearTimeout(hover.current),[]);
 function intent(to,wait=100){
   clearTimeout(hover.current);
   if (!wait) preloadScreen(to,user);
   else hover.current=setTimeout(()=>preloadScreen(to,user),wait);
 }
 const home=user.role==='Employee'?'/attendance':'/dashboard';
 const loc=useLocation(),nav=useRef(null);
 const sections=useMemo(()=>workspaceMenu(user),[user]);
 const [expanded,expand]=useState({});
 const active=l=>selectedDestination(l,loc,user.role);
 const current=sections.find(g=>g.links.some(active))?.title;
 useEffect(()=>{
   if(current)expand(s=>s[current]===false?{...s,[current]:true}:s);
   const handle=requestAnimationFrame(()=>nav.current?.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'}));
   return ()=>cancelAnimationFrame(handle);
 },[current,loc,compact]);
 function item(l){
   return <Link key={l.to} className="side-link" title={l.label} aria-label={l.label} to={l.to}
    onPointerEnter={e=>{if(e.pointerType==='mouse'&&!active(l))intent(l.to)}}
    onPointerLeave={()=>clearTimeout(hover.current)}
    onPointerDown={()=>{if(!active(l))intent(l.to,0)}}
    onFocus={e=>{if(e.target.matches(':focus-visible')&&!active(l))intent(l.to)}}
    onBlur={()=>clearTimeout(hover.current)}
    onClick={onNavigate} aria-current={active(l)?'page':undefined}><NavIcon path={l.path}/><span>{l.label}</span></Link>
 }
 return <aside className="studio-sidebar" id="app-sidebar">
 <div className="side-brand">{compact?<Link to={home} aria-label="HR Suite home"><img src="/suite.svg" width="31" alt=""/></Link>:<Identity to={home}/>}
 {mobile&&<button onClick={onNavigate} aria-label="Close navigation"><X size={20}/></button>}</div>
 <nav ref={nav} aria-label="Workspace navigation">
 {user.role!=='Employee' && item({label:'Dashboard',to:'/dashboard',path:'/dashboard'})}
 {sections.map(({title,links},i)=>{
    const main=i===0||title==='Personal workspace';
    const open=compact||(expanded[title]??(main||current===title));
    const GroupIcon=icons[title]||CalendarDays;
    return <section key={title} className={main?'primary-group':'extra-group'}>
     {!compact&&<button className="section-toggle" aria-expanded={open} aria-controls={'menu-'+i} onClick={()=>expand(s=>({...s,[title]:!open}))}>{!main&&<GroupIcon size={17}/>}<span>{title}</span><ChevronDown size={14}/></button>}
     <div hidden={!open} id={'menu-'+i}>{links.map(item)}</div>
    </section>
 })}
 </nav>
 </aside>
}
