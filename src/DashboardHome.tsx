import {useEffect,useMemo,useState,type ReactNode} from 'react';
import {Search,Ticket,UsersRound,Store,Star,ArrowUp,ArrowDown,ArrowRight} from 'lucide-react';
import {supabase} from './lib/supabase';
import './dashboard.css';

type Person={id:string;kind:'customer'|'provider';name:string;company:string;email:string;status:string;created_at:string;archived_at?:string|null};
type Booking={id:string;course_id:string;course_title:string;guest_name:string;quantity:number;total_chf:number;booking_status:string;payment_status:string;created_at:string};
type Course={id:string;category:string|null;provider_id:string|null};
type Review={rating:number|null;created_at:string;status:string};

const CATEGORY:Record<string,string>={'yoga-wellness':'Yoga & Meditation','pilates-barre':'Pilates & Barre','fitness-spinning':'Fitness & Spinning','tanz-bewegung':'Tanz','kunst-handwerk':'Töpfern & Kreatives','kochen-geniessen':'Kochen & Geniessen','fotografie-design':'Fotografie & Design','natur-draussen':'Natur & Draussen'};
const DAY=86400000;
const fmtDay=(d:Date)=>d.toLocaleDateString('de-CH',{weekday:'short',day:'2-digit',month:'2-digit',timeZone:'Europe/Zurich'});
const fmtDate=(s:string)=>new Date(s).toLocaleDateString('de-CH',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Europe/Zurich'});
const STATUS:Record<string,{label:string;tone:string}>={confirmed:{label:'Bestätigt',tone:'ok'},pending:{label:'Offen',tone:'warn'},pending_payment:{label:'Zahlung offen',tone:'warn'},cancelled:{label:'Storniert',tone:'off'},refunded:{label:'Rückerstattet',tone:'off'}};

function pct(now:number,before:number){if(before===0)return now>0?null:0;return Math.round((now-before)/before*100);}

export default function DashboardHome({people,analytics,onTab,onOpen,todo,children}:{people:Person[];analytics:boolean;onTab:(tab:string)=>void;onOpen:(p:Person)=>void;todo?:ReactNode;children?:ReactNode}){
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
 const booked=confirmed.filter(b=>inRange(b.created_at,from,now)).length;
 const change=pct(booked,confirmed.filter(b=>inRange(b.created_at,prevFrom,from)).length);
 const fresh=(list:Person[])=>{const n=list.filter(p=>inRange(p.created_at,from,now)).length;return n?`${n} neu in ${days} Tagen`:`Keine neuen in ${days} Tagen`;};
 const kpis=[
  {Icon:Ticket,value:loading?'…':String(booked),label:'Buchungen',note:loading?'':change===null?`in den letzten ${days} Tagen`:`${change>0?'+':''}${change} % zum Zeitraum davor`,trend:loading||!change?0:change,tab:'Buchungen'},
  {Icon:UsersRound,value:String(customers.length),label:'Kunden',note:fresh(customers),trend:0,tab:'Kunden'},
  {Icon:Store,value:String(providers.length),label:'Bestätigte Anbieter',note:fresh(providers),trend:0,tab:'Kursanbieter'},
  {Icon:Star,value:loading?'…':rated.length?avg(rated).toFixed(1):'–',label:'Ø Bewertung',note:loading?'':rated.length?`aus ${rated.length} ${rated.length===1?'Bewertung':'Bewertungen'}`:'Noch keine Bewertungen',trend:0,tab:'Bewertungen'}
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
 const cats=Object.entries(cat).sort((a,b)=>b[1]-a[1]).slice(0,5).map(([k,v])=>({name:CATEGORY[k]||(k==='andere'?'Andere':k),seats:v,share:catTotal?v/catTotal:0}));

 const recent=[...bookings].sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,5);
 const hits=query.trim().length<2?[]:people.filter(p=>!p.archived_at&&[p.name,p.company,p.email].some(v=>(v||'').toLowerCase().includes(query.trim().toLowerCase()))).slice(0,7);
 return <div className="dash">
  <div className="dash-top">
   <h1>Willkommen zurück</h1>
   <div className="dash-search"><Search size={18} aria-hidden="true"/><input type="search" placeholder="Kunde oder Anbieter suchen …" value={query} onChange={e=>setQuery(e.target.value)} aria-label="Kontakte durchsuchen"/>
    {hits.length>0&&<div className="dash-hits">{hits.map(p=><button type="button" key={p.id} onClick={()=>{setQuery('');onOpen(p);}}><strong>{p.kind==='provider'?(p.company||p.name):p.name}</strong><small>{p.kind==='provider'?'Anbieter':'Kunde'} · {p.email}</small></button>)}</div>}
   </div>
  </div>

  {todo}

  <div className="dash-section-head"><h2>Zahlen</h2><div className="segmented" role="group" aria-label="Zeitraum">{[7,30,90].map(n=><button type="button" key={n} aria-pressed={days===n} onClick={()=>setDays(n)}>{n} Tage</button>)}</div></div>

  {error&&<p className="error" role="alert">Kennzahlen konnten nicht geladen werden: {error}</p>}

  <div className="dash-kpis">{kpis.map(k=><button type="button" key={k.label} className="dash-kpi" onClick={()=>onTab(k.tab)}>
   <span className="dash-kpi-label"><k.Icon size={17} strokeWidth={1.8} aria-hidden="true"/>{k.label}</span>
   <strong>{k.value}</strong>
   <small className={k.trend>0?'up':k.trend<0?'down':undefined}>{k.trend>0?<ArrowUp size={13} aria-hidden="true"/>:k.trend<0?<ArrowDown size={13} aria-hidden="true"/>:null}{k.note}</small>
  </button>)}</div>

  <div className="dash-row">
   <section className="dash-card dash-chart">
    <h3>Gebuchte Plätze pro {bucket===1?'Tag':'Woche'}</h3>
    {loading?<p className="muted">Wird geladen …</p>:<svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Gebuchte Plätze pro ${bucket===1?'Tag':'Woche'} in den letzten ${days} Tagen`}>
     <defs><linearGradient id="dashArea" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#2f5d45" stopOpacity=".16"/><stop offset="1" stopColor="#2f5d45" stopOpacity="0"/></linearGradient></defs>
     {ticks.map(t=><g key={t}><line x1={L} x2={W-R} y1={y(t)} y2={y(t)} className="grid"/><text x={L-8} y={y(t)+4} textAnchor="end" className="axis">{Math.round(t)}</text></g>)}
     <path d={area} fill="url(#dashArea)"/>
     <path d={line} fill="none" stroke="#1f4a36" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round"/>
     {series.map((s,i)=><circle key={i} cx={x(i)} cy={y(s.value)} r={points>14?2.4:3.6} fill="#fff" stroke="#1f4a36" strokeWidth="2"><title>{fmtDay(s.start)}: {s.value} {s.value===1?'Platz':'Plätze'}</title></circle>)}
     {series.map((s,i)=>i%labelEvery===0&&<text key={'l'+i} x={x(i)} y={H-8} textAnchor="middle" className="axis">{fmtDay(s.start)}</text>)}
    </svg>}
   </section>

   <section className="dash-card">
    <h3>Beliebteste Kategorien</h3>
    {loading?<p className="muted">Wird geladen …</p>:cats.length===0?<p className="muted">Noch keine Buchungen in diesem Zeitraum.</p>:<ul className="dash-bars">{cats.map(c=><li key={c.name}><span>{c.name}</span><b>{c.seats} {c.seats===1?'Platz':'Plätze'}</b><i><em style={{width:Math.max(2,c.share/cats[0].share*100)+'%'}}/></i></li>)}</ul>}
   </section>
  </div>

   <section className="panel">
    <div className="toolbar"><h2>Neueste Buchungen</h2><button type="button" className="text-button" onClick={()=>onTab('Buchungen')}>Alle anzeigen <ArrowRight size={15} aria-hidden="true"/></button></div>
    {loading?<p className="muted">Wird geladen …</p>:recent.length===0?<p className="muted">Noch keine Buchungen.</p>:<div className="table-wrap as-cards"><table><thead><tr><th>Datum</th><th>Kurs</th><th>Kunde</th><th>Anbieter</th><th>Status</th></tr></thead><tbody>
     {recent.map(b=>{const s=STATUS[b.booking_status]||{label:b.booking_status,tone:'off'};const pid=courseById[b.course_id]?.provider_id;return <tr key={b.id}><td data-label="Datum">{fmtDate(b.created_at)}</td><td><strong>{b.course_title}</strong></td><td>{b.guest_name}</td><td>{pid?providerNames[pid]||'–':'–'}</td><td><span className={`status-pill ${s.tone}`}>{s.label}</span></td></tr>;})}
    </tbody></table></div>}
   </section>

  {children}
 </div>;
}
