import {useEffect,useState} from 'react';
import {supabase} from './lib/supabase';

// Protokoll aller automatisch versendeten E-Mails (Kunden, Anbieter, Willkommen, Newsletter).
type Row={source:string;kind:string;recipient:string|null;status:string;attempts:number;created_at:string;sent_at:string|null;last_error:string|null};
const kinds:Record<string,string>={
 booking_confirmed:'Buchungsbestätigung',booking_confirmation:'Buchungsbestätigung',booking_cancelled:'Stornierung',course_reminder:'Kurserinnerung',reminder:'Kurserinnerung',
 course_cancelled:'Kursabsage',course_changed:'Kurs geändert',review_request:'Bewertungsanfrage',waitlist_offer:'Platz frei (Warteliste)',waitlist_expired:'Reservierung abgelaufen',
 waitlist_joined:'Neue Platzanfrage',account_deleted:'Konto gelöscht',newsletter_subscribed:'Newsletter-Anmeldung',account_live:'Konto live',free_phase_ending:'Gratisphase endet',
 course_online:'Kurs online',new_booking:'Neue Buchung',provider_approval:'Partner-Mail',weekly_marketing:'Wöchentliche Kurstipps',customer:'Willkommen Kunde',provider:'Willkommen Anbieter'
};
const statusText:Record<string,[string,string]>={sent:['Versendet','ok'],pending:['Wartet','warn'],queued:['Wartet','warn'],processing:['Wird versendet','warn'],failed:['Fehlgeschlagen','off'],error:['Fehlgeschlagen','off'],skipped:['Übersprungen','neutral'],cancelled:['Abgebrochen','neutral']};
const fmt=(v:string|null)=>v?new Date(v).toLocaleString('de-CH',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Zurich'}):'–';

export default function EmailLogCRM(){
 const [rows,setRows]=useState<Row[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[filter,setFilter]=useState('all'),[query,setQuery]=useState('');
 async function load(){setLoading(true);setError('');try{const {data,error}=await supabase.rpc('crm_email_log',{p_limit:500});if(error)throw error;setRows((data||[]) as Row[]);}catch(e){setError(e instanceof Error?e.message:'E-Mail-Protokoll konnte nicht geladen werden.');}finally{setLoading(false);}}
 useEffect(()=>{void load()},[]);
 const failed=rows.filter(r=>r.status==='failed'||r.status==='error'||!!r.last_error&&r.status!=='sent');
 const q=query.trim().toLowerCase();
 const visible=rows.filter(r=>(filter==='all'||(filter==='problems'?failed.includes(r):r.source===filter))&&(!q||[r.recipient||'',kinds[r.kind]||r.kind,r.source].some(v=>v.toLowerCase().includes(q))));
 const sources=[...new Set(rows.map(r=>r.source))];
 return <section className="panel"><div className="toolbar"><div><h2>E-Mail-Protokoll <span className="badge">{rows.length}</span></h2><p className="muted">Alle automatisch versendeten E-Mails mit Empfänger, Zeitpunkt und Status. Manuelle Mails (z. B. Partner-Mail) erscheinen hier nicht.</p></div><button className="secondary" onClick={()=>void load()} disabled={loading}>Aktualisieren</button></div>
 {failed.length>0&&<p className="error" role="status"><strong>{failed.length} {failed.length===1?'E-Mail konnte':'E-Mails konnten'} nicht versendet werden.</strong> Filter «Probleme» zeigt die Fehlermeldungen.</p>}
 <div className="toolbar"><input aria-label="E-Mails suchen" placeholder="Empfänger oder Art der E-Mail" value={query} onChange={e=>setQuery(e.target.value)}/><select aria-label="E-Mails filtern" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Alle E-Mails</option><option value="problems">Probleme</option>{sources.map(s=><option key={s} value={s}>{s}</option>)}</select></div>
 {loading?<p role="status">E-Mails werden geladen …</p>:error?<p role="alert" className="error">{error}</p>:!visible.length?<p className="muted">Keine passenden E-Mails vorhanden.</p>:<div className="table-wrap"><table><thead><tr><th>Art</th><th>Empfänger</th><th>Erstellt</th><th>Versendet</th><th>Status</th></tr></thead><tbody>{visible.map((r,i)=>{const [label,tone]=statusText[r.status]||[r.status,'neutral'];return <tr key={i}><td><strong>{kinds[r.kind]||r.kind}</strong><small>{r.source}</small></td><td>{r.recipient||'–'}</td><td>{fmt(r.created_at)}</td><td>{fmt(r.sent_at)}</td><td><span className={'status-pill '+tone}>{label}</span>{r.attempts>1&&<small>{r.attempts} Versuche</small>}{r.last_error&&r.status!=='sent'&&<small className="error-text">{r.last_error}</small>}</td></tr>})}</tbody></table></div>}
 </section>;
}
