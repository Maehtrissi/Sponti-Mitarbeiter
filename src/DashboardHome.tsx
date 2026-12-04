import {useEffect,useMemo,useState,type ReactNode} from 'react';
import {Search,Bell,CalendarDays,UsersRound,Store,Star,ArrowUp,ArrowDown,ArrowRight,ChevronDown} from 'lucide-react';
import {supabase} from './lib/supabase';
import './dashboard.css';

type Person={id:string;kind:'customer'|'provider';name:string;company:string;email:string;status:string;created_at:string;archived_at?:string|null};
type Booking={id:string;course_id:string;course_title:string;guest_name:string;quantity:number;total_chf:number;booking_status:string;payment_status:string;created_at:string};
type Course={id:string;category:string|null;provider_id:string|null};
type Review={rating:number|null;created_at:string;status:string};

const CATEGORY:Record<string,string>={'yoga-wellness':'Yoga & Meditation','pilates-barre':'Pilates & Barre','fitness-spinning':'Fitness & Spinning','tanz-bewegung':'Tanz','kunst-handwerk':'Töpfern & Kreatives','kochen-geniessen':'Kochen & Geniessen','fotografie-design':'Fotografie & Design','natur-draussen':'Natur & Draussen'};
const DONUT=['#2f5d45','#e9a06f','#d8a35a','#7f9f86','#c97d4f','#b9c7a6'];
const DAY=86400000;
const fmtDay=(d:Date)=>d.toLocaleDateString('de-CH',{weekday:'short',day:'2-digit',month:'2-digit',timeZone:'Europe/Zurich'});
const fmtDate=(s:string)=>new Date(s).toLocaleDateString('de-CH',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Europe/Zurich'});
const STATUS:Record<string,{label:string;tone:string}>={confirmed:{label:'Bestätigt',tone:'ok'},pending:{label:'Offen',tone:'warn'},cancelled:{label:'Storniert',tone:'muted'},refunded:{label:'Rückerstattet',tone:'muted'}};

function pct(now:number,before:number){if(before===0)return now>0?null:0;return Math.round((now-before)/before*100);}

export default function DashboardHome({people,pendingCount,email,analytics,onTab,onOpen,children}:{people:Person[];pendingCount:number;email:string;analytics:boolean;onTab:(tab:string)=>void;onOpen:(p:Person)=>void;children?:ReactNode}){
 const [days,setDays]=useState(30);
 const [bookings,setBookings]=useState<Booking[]>([]);
 const [courses,setCourses]=useState<Course[]>([]);
 const [reviews,setReviews]=useState<Review[]>([]);
 const [providerNames,setProviderNames]=useState<Record<string,string>>({});
 const [loading,setLoading]=useState(analytics);
 const [error,setError]=useState('');
 const [query,setQuery]=useState('');

 useEffect(()=>{if(!analytics)return;let live=true;(async()=>{try{
  const [b,c,r,p]=await Promise.all([
   supabase.rpc('crm_course_bookings'),
   supabase.from('courses').select('id,category,provider_id').limit(2000),
   supabase.from('course_reviews').select('rating,created_at,status').limit(2000),
   supabase.from('Kursanbieter').select('id,company').limit(2000)]);
  if(b.error)throw b.error;if(c.error)throw c.error;
  if(!live)return;
  setBookings((b.data||[]) as Booking[]);setCourses((c.data||[]) as Course[]);
  setReviews(r.error?[]:(r.data||[]) as Review[]);
  const rows:{id:string;company:string|null}[]=p.error||!p.data?[]:p.data;
  setProviderNames(Object.fromEntries(rows.map(x=>[x.id,x.company||''])));
 }catch(e){if(live)setError(e instanceof Error?e.message:'Daten konnten nicht geladen werden.');}finally{if(live)setLoading(false);}})();return()=>{live=false};},[analytics]);

 const now=Date.now(),from=now-days*DAY,prevFrom=from-days*DAY;
 const inRange=(s:string,a:number,b:number)=>{const t=new Date(s).getTime();return t>=a&&t<b;};
 const confirmed=useMemo(()=>bookings.filter(b=>b.booking_status==='confirmed'),[bookings]);
 const courseById=useMemo(()=>Object.fromEntries(courses.map(c=>[c.id,c])),[courses]);
 const customers=people.filter(p=>p.kind==='customer'&&!p.archived_at);
 const providers=people.filter(p=>p.kind==='provider'&&!p.archived_at&&['Partner','Live'].includes(p.status));
 const rated=reviews.filter(r=>r.status==='approved'&&typeof r.rating==='number');
 const avg=(list:Review[])=>list.length?list.reduce((a,r)=>a+(r.rating||0),0)/list.length:0;
 const ratedBefore=rated.filter(r=>new Date(r.created_at).getTime()<from);

 const kpis=[
  {Icon:CalendarDays,value:String(confirmed.filter(b=>inRange(b.created_at,from,now)).length),label:'Buchungen',change:pct(confirmed.filter(b=>inRange(b.created_at,from,now)).length,confirmed.filter(b=>inRange(b.created_at,prevFrom,from)).length),unit:'%',tone:'green',tab:'Kurse'},
  {Icon:UsersRound,value:String(customers.length),label:'Kunden',change:pct(customers.length,customers.filter(c=>new Date(c.created_at).getTime()<from).length),unit:'%',tone:'green',tab:'Kunden'},
  {Icon:Store,value:String(providers.length),label:'Anbieter',change:pct(providers.length,providers.filter(c=>new Date(c.created_at).getTime()<from).length),unit:'%',tone:'green',tab:'Kursanbieter'},
  {Icon:Star,value:rated.length?avg(rated).toFixed(1):'–',label:'Ø Bewertung',change:rated.length&&ratedBefore.length?Math.round((avg(rated)-avg(ratedBefore))*10)/10:null,unit:'',tone:'peach',tab:'Bewertungen'}
 ];

 // Buchungsentwicklung: bestätigte Plätze pro Tag (7/30 Tage) bzw. pro Woche (90 Tage)
 const bucket=days>30?7:1,points=Math.ceil(days/bucket);
 const series=Array.from({length:points},(_,i)=>{const start=from+i*bucket*DAY,end=start+bucket*DAY;return {start:new Date(start),value:confirmed.filter(b=>inRange(b.created_at,start,end)).reduce((a,b)=>a+(b.quantity||1),0)};});
 const maxY=Math.max(4,...series.map(s=>s.value));const niceMax=Math.ceil(maxY/4)*4;
 const W=640,H=220,L=36,R=12,T=12,B=30;
 const x=(i:number)=>L+(points<=1?0:i*(W-L-R)/(points-1)),y=(v:number)=>T+(H-T-B)*(1-v/niceMax);
 const line=series.map((s,i)=>`${i?'L':'M'}${x(i).toFixed(1)},${y(s.value).toFixed(1)}`).join(' ');
 const area=`${line} L${x(points-1).toFixed(1)},${y(0)} L${x(0)},${y(0)} Z`;
 const ticks=[0,1,2,3,4].map(k=>niceMax*k/4);
 const labelEvery=Math.max(1,Math.ceil(points/5));

 // Top-Kategorien nach gebuchten Plätzen im Zeitraum
 const cat:Record<string,number>={};
 confirmed.filter(b=>inRange(b.created_at,from,now)).forEach(b=>{const k=courseById[b.course_id]?.category||'andere';cat[k]=(cat[k]||0)+(b.quantity||1);});
 const catTotal=Object.values(cat).reduce((a,b)=>a+b,0);
 const cats=Object.entries(cat).sort((a,b)=>b[1]-a[1]).slice(0,5).map(([k,v],i)=>({name:CATEGORY[k]||(k==='andere'?'Andere':k),share:catTotal?v/catTotal:0,color:DONUT[i]}));
 let acc=0;const arcs=cats.map(c=>{const a0=acc*2*Math.PI-Math.PI/2;acc+=c.share;const a1=acc*2*Math.PI-Math.PI/2;const r=62,cx=80,cy=80;const large=c.share>.5?1:0;
  if(c.share>=.999)return {...c,d:`M${cx},${cy-r} A${r},${r} 0 1 1 ${cx-.01},${cy-r}`};
  return {...c,d:`M${cx+r*Math.cos(a0)},${cy+r*Math.sin(a0)} A${r},${r} 0 ${large} 1 ${cx+r*Math.cos(a1)},${cy+r*Math.sin(a1)}`};});

 const recent=[...bookings].sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,5);
 const hits=query.trim().length<2?[]:people.filter(p=>!p.archived_at&&[p.name,p.company,p.email].some(v=>(v||'').toLowerCase().includes(query.trim().toLowerCase()))).slice(0,7);
 const initials=(email.split('@')[0].split(/[._-]/).filter(Boolean).map(s=>s[0]).join('').slice(0,2)||'SP').toUpperCase();

 return <div className="dash">
  <div className="dash-top">
   <div className="dash-search"><Search size={18} aria-hidden="true"/><input type="search" placeholder="Suche nach Kunden oder Anbietern …" value={query} onChange={e=>setQuery(e.target.value)} aria-label="Kontakte durchsuchen"/>
    {hits.length>0&&<div className="dash-hits" role="listbox">{hits.map(p=><button type="button" key={p.id} onClick={()=>{setQuery('');onOpen(p);}}><strong>{p.kind==='provider'?(p.company||p.name):p.name}</strong><small>{p.kind==='provider'?'Anbieter':'Kunde'} · {p.email}</small></button>)}</div>}
   </div>
   <div className="dash-top-actions">
    <button type="button" className="dash-bell" aria-label={`${pendingCount} offene Anbieter-Anfragen`} onClick={()=>onTab('Kursanbieter')}><Bell size={20} aria-hidden="true"/>{pendingCount>0&&<span>{pendingCount}</span>}</button>
    <span className="dash-avatar" title={email}>{initials}</span>
   </div>
  </div>

  <div className="dash-hello">
   <div><h1>Willkommen zurück,<br/><em>Sponti Team!</em></h1><p>Hier findest du die wichtigsten Informationen auf einen Blick.</p></div>
   <label className="dash-range"><CalendarDays size={17} aria-hidden="true"/><select value={days} onChange={e=>setDays(Number(e.target.value))} aria-label="Zeitraum"><option value={7}>Letzte 7 Tage</option><option value={30}>Letzte 30 Tage</option><option value={90}>Letzte 90 Tage</option></select><ChevronDown size={16} aria-hidden="true"/></label>
  </div>

  {error&&<p className="error" role="alert">Kennzahlen konnten nicht geladen werden: {error}</p>}

  <div className="dash-kpis">{kpis.map(k=><button type="button" key={k.label} className="dash-kpi" onClick={()=>onTab(k.tab)}>
   <span className={`dash-kpi-icon ${k.tone}`}><k.Icon size={24} strokeWidth={1.7} aria-hidden="true"/></span>
   <span className="dash-kpi-text"><strong>{loading&&k.label!=='Kunden'&&k.label!=='Anbieter'?'…':k.value}</strong><span>{k.label}</span>
    {k.change!==null&&!loading&&<em className={k.change<0?'down':'up'}>{k.change<0?<ArrowDown size={13}/>:<ArrowUp size={13}/>}{k.change>0?'+':''}{k.change}{k.unit}</em>}
    {k.change===null&&!loading&&<em className="flat">neu</em>}
   </span>
  </button>)}</div>

  <div className="dash-row">
   <section className="dash-card dash-chart">
    <div className="dash-card-head"><h2>Buchungsentwicklung</h2><span className="dash-chip">{days} Tage</span></div>
    {loading?<p className="muted">Wird geladen …</p>:<svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Gebuchte Plätze pro ${bucket===1?'Tag':'Woche'} in den letzten ${days} Tagen`}>
     <defs><linearGradient id="dashArea" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#2f5d45" stopOpacity=".16"/><stop offset="1" stopColor="#2f5d45" stopOpacity="0"/></linearGradient></defs>
     {ticks.map(t=><g key={t}><line x1={L} x2={W-R} y1={y(t)} y2={y(t)} className="grid"/><text x={L-8} y={y(t)+4} textAnchor="end" className="axis">{Math.round(t)}</text></g>)}
     <path d={area} fill="url(#dashArea)"/>
     <path d={line} fill="none" stroke="#1f4a36" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round"/>
     {series.map((s,i)=><circle key={i} cx={x(i)} cy={y(s.value)} r={points>40?0:3.6} fill="#fff" stroke="#1f4a36" strokeWidth="2"><title>{fmtDay(s.start)}: {s.value} {s.value===1?'Platz':'Plätze'}</title></circle>)}
     {series.map((s,i)=>i%labelEvery===0&&<text key={'l'+i} x={x(i)} y={H-8} textAnchor="middle" className="axis">{fmtDay(s.start)}</text>)}
    </svg>}
    <p className="dash-note">Bestätigte Plätze pro {bucket===1?'Tag':'Woche'}.</p>
   </section>

   <section className="dash-card dash-donut">
    <h2>Top Kategorien</h2>
    {loading?<p className="muted">Wird geladen …</p>:cats.length===0?<p className="muted">Noch keine Buchungen in diesem Zeitraum.</p>:<div className="dash-donut-body">
     <svg viewBox="0 0 160 160" aria-hidden="true">{arcs.map(a=><path key={a.name} d={a.d} fill="none" stroke={a.color} strokeWidth="30"/>)}</svg>
     <ul>{cats.map(c=><li key={c.name}><i style={{background:c.color}}/>{c.name}<b>{Math.round(c.share*100)}%</b></li>)}</ul>
    </div>}
   </section>
  </div>

  <div className="dash-row dash-row-bottom">
   <section className="dash-card dash-table">
    <div className="dash-card-head"><h2>Aktuelle Buchungen</h2><button type="button" className="dash-link" onClick={()=>onTab('Kurse')}>Alle anzeigen <ArrowRight size={15}/></button></div>
    {loading?<p className="muted">Wird geladen …</p>:recent.length===0?<p className="muted">Noch keine Buchungen.</p>:<div className="table-wrap"><table><thead><tr><th>Datum</th><th>Kurs</th><th>Kunde</th><th>Anbieter</th><th>Status</th></tr></thead><tbody>
     {recent.map(b=>{const s=STATUS[b.booking_status]||{label:b.booking_status,tone:'muted'};const pid=courseById[b.course_id]?.provider_id;return <tr key={b.id}><td>{fmtDate(b.created_at)}</td><td>{b.course_title}</td><td>{b.guest_name}</td><td>{pid?providerNames[pid]||'–':'–'}</td><td><span className={`dash-status ${s.tone}`}>{s.label}</span></td></tr>;})}
    </tbody></table></div>}
   </section>

   <section className="dash-card dash-brand">
    <svg className="dash-mountains" viewBox="0 0 400 160" preserveAspectRatio="none" aria-hidden="true"><path d="M0 160 L0 110 L60 70 L95 95 L150 40 L205 100 L250 65 L300 105 L345 55 L400 90 L400 160 Z" fill="#d8dfd0"/><path d="M0 160 L0 130 L70 100 L120 125 L190 85 L260 125 L330 95 L400 120 L400 160 Z" fill="#b9c6ae"/><path d="M0 160 L0 145 L90 128 L170 148 L250 130 L330 150 L400 138 L400 160 Z" fill="#8fa588"/></svg>
    <span className="dash-brand-s">S</span>
    <h2>Gemeinsam mehr Bewegung in der Schweiz</h2>
    <p>Sponti – für spontane Freizeit, mit Herz für die Schweiz.</p>
    <a href="https://www.sponti-switzerland.ch" target="_blank" rel="noreferrer">Zur Website <ArrowRight size={15}/></a>
   </section>
  </div>

  {children}
 </div>;
}
