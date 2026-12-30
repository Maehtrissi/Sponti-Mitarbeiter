import {useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {supabase} from './lib/supabase';
import {categories} from './lib/crmMapping';
import {isClosed,isDue,logKinds,showDay,stages,stageTone,suggestedStage,swissDay,team,webLink,type Prospect,type ProspectLog} from './lib/prospects';

const blank=()=>({company:'',contact_name:'',email:'',phone:'',location:'',website:'',stage:'Neu',next_contact:'',notes:'',course:'',category:'',source:'',assignee:'',no_ads:false});
type Draft=ReturnType<typeof blank>&{id?:string};
const toDraft=(r:Prospect):Draft=>({id:r.id,company:r.company,contact_name:r.contact_name,email:r.email,phone:r.phone,location:r.location,website:r.website,stage:r.stage,next_contact:r.next_contact||'',notes:r.notes,course:r.course,category:r.category,source:r.source,assignee:r.assignee,no_ads:r.no_ads});
const newLog=(stage:string)=>({kind:'Anruf',body:'',happened_on:swissDay(),stage:suggestedStage(stage,'Anruf'),next_contact:swissDay(7)});
type Convert={company:string;contact:string;email:string;phone:string;location:string;website:string;category:string;offer_type:string};
const message=(e:unknown,fallback:string)=>e&&typeof e==='object'&&'message' in e?String((e as {message:unknown}).message):fallback;

export default function AcquisitionCRM({openId,onChanged,onConverted}:{openId?:string;onChanged?:()=>void;onConverted?:(providerId:string,existing:boolean)=>void}){
 const [rows,setRows]=useState<Prospect[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [filter,setFilter]=useState(''),[person,setPerson]=useState(''),[search,setSearch]=useState('');
 const [openedId,setOpenedId]=useState(openId||''),[draft,setDraft]=useState<Draft|null>(null),[convert,setConvert]=useState<Convert|null>(null);
 const [history,setHistory]=useState<ProspectLog[]>([]),[historyLoading,setHistoryLoading]=useState(false),[entry,setEntry]=useState(newLog('Neu'));
 const dialog=useRef<HTMLElement>(null);
 const selected=rows.find(r=>r.id===openedId)||null;

 async function reload(){const list:Prospect[]=[];for(let i=0;;i+=500){const r=await supabase.from('crm_prospects').select('*').order('created_at',{ascending:false}).order('id').range(i,i+499);if(r.error)throw r.error;list.push(...(r.data as Prospect[]));if((r.data?.length||0)<500)break;}setRows(list);}
 async function loadHistory(id:string){const r=await supabase.from('crm_prospect_log').select('*').eq('prospect_id',id).order('happened_on',{ascending:false}).order('created_at',{ascending:false});if(r.error)throw r.error;return r.data as ProspectLog[];}
 useEffect(()=>{reload().catch(e=>setError(message(e,'Akquise konnte nicht geladen werden.'))).finally(()=>setLoading(false));},[]);
 useEffect(()=>{
  setHistory([]);setConvert(null);if(!selected)return;
  setEntry(newLog(selected.stage));
  let active=true;setHistoryLoading(true);
  loadHistory(selected.id).then(h=>{if(active)setHistory(h);}).catch(e=>{if(active)setError(message(e,'Verlauf konnte nicht geladen werden.'));}).finally(()=>{if(active)setHistoryLoading(false);});
  return ()=>{active=false;};
 },[selected?.id]);
 const windowOpen=!!selected||!!draft;
 useEffect(()=>{
  if(!windowOpen)return;
  const before=document.activeElement as HTMLElement|null;
  dialog.current?.focus();
  const keys=(e:KeyboardEvent)=>{
   if(e.key==='Escape'&&!busy){if(draft)setDraft(null);else if(convert)setConvert(null);else setOpenedId('');}
   if(e.key==='Tab'&&dialog.current){
    const items=[...dialog.current.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)')];
    const first=items[0],last=items[items.length-1];
    if(e.shiftKey&&(document.activeElement===first||document.activeElement===dialog.current)){e.preventDefault();last?.focus();}
    else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
   }
  };
  document.addEventListener('keydown',keys);
  return ()=>{document.removeEventListener('keydown',keys);if(before?.isConnected)before.focus();};
 },[windowOpen,!!draft,!!convert,busy]);

 async function run(action:()=>Promise<string>){setBusy(true);setError('');setNotice('');try{setNotice(await action());onChanged?.();}catch(e){setError(message(e,'Speichern fehlgeschlagen.'));}finally{setBusy(false);}}
 function save(e:FormEvent){e.preventDefault();if(!draft)return;void run(async()=>{
  const {id,...fields}=draft,payload={...fields,company:fields.company.trim(),next_contact:isClosed(fields.stage)?null:fields.next_contact||null,updated_at:new Date().toISOString()};
  if(!payload.company)throw Error('Name oder Unternehmen ist erforderlich.');
  const r=id?await supabase.from('crm_prospects').update(payload).eq('id',id):await supabase.from('crm_prospects').insert(payload);
  if(r.error)throw r.error;await reload();setDraft(null);return payload.company+' ist gespeichert.';
 });}
 function saveEntry(e:FormEvent){e.preventDefault();if(!selected)return;const p=selected;void run(async()=>{
  const next=isClosed(entry.stage)?null:entry.next_contact||null;
  const r=await supabase.rpc('crm_log_prospect',{p_id:p.id,p_kind:entry.kind,p_body:entry.body,p_happened_on:entry.happened_on,p_stage:entry.stage,p_next_contact:next});
  if(r.error)throw r.error;
  await reload();setHistory(await loadHistory(p.id));setEntry(newLog(entry.stage));
  return 'Im Verlauf gespeichert.'+(next?' Nächster Kontakt am '+showDay(next)+'.':'');
 });}
 function removeEntry(l:ProspectLog){if(!window.confirm('Diesen Eintrag aus dem Verlauf löschen?'))return;void run(async()=>{const r=await supabase.from('crm_prospect_log').delete().eq('id',l.id);if(r.error)throw r.error;setHistory(h=>h.filter(x=>x.id!==l.id));return 'Eintrag gelöscht.';});}
 function remove(p:Prospect){if(!window.confirm(p.company+' mit dem ganzen Verlauf endgültig löschen?\n\nDas lässt sich nicht rückgängig machen.'))return;void run(async()=>{const r=await supabase.from('crm_prospects').delete().eq('id',p.id);if(r.error)throw r.error;await reload();setOpenedId('');return p.company+' ist gelöscht.';});}
 function startConvert(p:Prospect){setError('');setNotice('');setConvert({company:p.company,contact:/^über /i.test(p.contact_name)?'':p.contact_name||p.company,email:p.email,phone:p.phone,location:p.location,website:webLink(p.website),category:categories.includes(p.category)?p.category:'',offer_type:''});}
 function saveConvert(e:FormEvent){e.preventDefault();if(!selected||!convert)return;const p=selected,c=convert;void run(async()=>{
  const r=await supabase.rpc('crm_prospect_to_provider',{p_id:p.id,p_company:c.company,p_contact:c.contact,p_email:c.email,p_phone:c.phone,p_location:c.location,p_website:c.website,p_category:c.category,p_offer_type:c.offer_type});
  if(r.error)throw r.error;
  const result=r.data as {provider_id:string;existing:boolean};
  await reload();setConvert(null);setOpenedId('');onConverted?.(result.provider_id,result.existing);
  return result.existing?p.company+' war mit dieser E-Mail schon als Kursanbieter erfasst und ist jetzt damit verknüpft.':p.company+' ist jetzt als Kursanbieter angelegt.';
 });}

 const inPerson=rows.filter(r=>!person||(person==='-'?!r.assignee:r.assignee===person));
 const matches=(r:Prospect,f:string)=>!f||(f==='due'?isDue(r):r.stage===f);
 const words=search.trim().toLocaleLowerCase('de-CH');
 const visible=inPerson.filter(r=>matches(r,filter)&&(!words||[r.company,r.contact_name,r.location,r.email,r.phone,r.course,r.category,r.notes].join(' ').toLocaleLowerCase('de-CH').includes(words)))
  .sort((a,b)=>Number(isDue(b))-Number(isDue(a))||(a.next_contact||'9').localeCompare(b.next_contact||'9')||b.created_at.localeCompare(a.created_at));
 const messages=<>{error&&<p role="alert" className="error">{error}</p>}{notice&&<p role="status" className="notice">{notice}</p>}</>;
 const text=(key:'company'|'contact_name'|'email'|'phone'|'location'|'website'|'course'|'source',label:string,max=300,type='text')=><label>{label}<input type={type} value={draft![key]} required={key==='company'} maxLength={max} onChange={e=>setDraft({...draft!,[key]:e.target.value})}/></label>;
 const row=(label:string,value:ReactNode)=><div key={label}><dt>{label}</dt><dd>{value||'Nicht angegeben'}</dd></div>;
 const link=(v:string)=>webLink(v)?<a href={webLink(v)} target="_blank" rel="noopener noreferrer">{new URL(v).hostname.replace(/^www\./,'')}</a>:v;
 const field=(key:keyof Convert,label:string,type='text',required=false,max=200)=><label>{label}<input type={type} required={required} maxLength={max} value={convert![key]} onChange={e=>setConvert({...convert!,[key]:e.target.value})}/></label>;

 return <section className="panel">
  <div className="toolbar"><input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Name, Ort oder Kursart suchen" aria-label="Akquise durchsuchen"/>
   <select value={person} onChange={e=>setPerson(e.target.value)} aria-label="Nach Zuständigkeit filtern"><option value="">Alle Zuständigen</option>{team.map(t=><option key={t}>{t}</option>)}<option value="-">Noch niemand</option></select>
   <button type="button" onClick={()=>{setError('');setNotice('');setDraft(blank());}}>+ Interessent</button></div>
  <div className="crm-chips" role="group" aria-label="Nach Status filtern">{[['','Alle'],['due','Nachfassen fällig'],...stages.map(s=>[s,s])].map(([value,label])=>{const n=inPerson.filter(r=>matches(r,value)).length;return (n>0||!value||filter===value)&&<button type="button" key={value} aria-pressed={filter===value} onClick={()=>setFilter(filter===value?'':value)}>{label}<span>{n}</span></button>;})}</div>
  {!windowOpen&&messages}
  {loading?<p>Lade Akquise …</p>:<><ul className="crm-contact-list">{visible.map(r=><li key={r.id}><button type="button" className="crm-contact-main" onClick={()=>{setError('');setNotice('');setOpenedId(r.id);}}>
    <span className="crm-avatar provider" aria-hidden="true">{r.company.split(/\s+/).slice(0,2).map(w=>w[0]).join('').toUpperCase()}</span>
    <span className="crm-contact-text"><strong>{r.company}</strong><small>{[r.course,r.location].filter(Boolean).join(' · ')||'Keine Angaben'}</small></span>
    <span className="crm-contact-meta">{r.next_contact&&!isClosed(r.stage)?<span className={isDue(r)?'error-text':undefined}>{isDue(r)?'Fällig seit ':'Nächster Kontakt '}{showDay(r.next_contact)}</span>:'Kein Termin'}<small>{r.assignee||'Noch niemand zuständig'}</small></span>
    <span className="crm-contact-status"><span className={'status-pill '+stageTone(r.stage)}>{r.stage}</span>{r.no_ads&&<span className="status-pill bad">Keine Werbung</span>}</span>
   </button></li>)}</ul>
   {!visible.length&&<p className="empty">Keine passenden Interessenten.</p>}
   <p className="muted crm-list-count">{visible.length} von {rows.length} Interessenten · Zum Öffnen auf eine Zeile klicken</p></>}

  {selected&&!draft&&<div className="overlay overlay-side" onClick={()=>{if(!busy)setOpenedId('');}}><section ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="prospect-title" className="dialog" onClick={e=>e.stopPropagation()}>
   <button type="button" className="close" aria-label="Schliessen" disabled={busy} onClick={()=>setOpenedId('')}>×</button>
   <div className="detail-head"><div><h2 id="prospect-title">{selected.company}</h2><p className="detail-contact-person">{[selected.course,selected.location].filter(Boolean).join(' · ')}</p></div></div>
   <div className="ov-pills prospect-pills"><span className={'status-pill '+stageTone(selected.stage)}>{selected.stage}</span>{isDue(selected)&&<span className="status-pill bad">Nachfassen fällig</span>}</div>
   {messages}
   {selected.no_ads&&<p className="error"><strong>Wünscht keine Werbung.</strong> So steht es im Telefonbuch. Bitte nicht für Werbung anrufen.</p>}
   {convert?<form onSubmit={saveConvert}><h3>Als Kursanbieter anlegen</h3><p className="detail-intro">Notizen und Verlauf kommen mit. Es geht noch keine E-Mail raus, erst wenn ihr den Anbieter danach bestätigt.</p>
     <div className="form-grid">{field('company','Unternehmen','text',true)}{field('contact','Kontaktperson','text',true)}{field('email','E-Mail','email',true,254)}{field('phone','Telefon','tel',false,100)}{field('location','Ort','text',false,300)}{field('website','Website','url',false,2048)}
      <label>Kategorie<select required value={convert.category} onChange={e=>setConvert({...convert,category:e.target.value})}><option value="">Bitte wählen</option>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
      <label>Kursangebot<select required value={convert.offer_type} onChange={e=>setConvert({...convert,offer_type:e.target.value})}><option value="">Bitte wählen</option>{['Einzelne Kurse','Mehrere Kurse','Beides'].map(c=><option key={c}>{c}</option>)}</select></label></div>
     <div className="row-actions"><button disabled={busy}>{busy?'Wird angelegt …':'Kursanbieter anlegen'}</button><button type="button" className="secondary" disabled={busy} onClick={()=>setConvert(null)}>Abbrechen</button></div></form>
   :<>
    <section className="ov-card"><h3>Kontakt</h3><dl className="ov-rows">{row('Kontaktperson',selected.contact_name)}{row('Telefon',selected.phone&&(selected.no_ads?selected.phone:<a href={'tel:'+selected.phone.replace(/[^\d+]/g,'')}>{selected.phone}</a>))}{row('E-Mail',selected.email&&<a href={'mailto:'+selected.email}>{selected.email}</a>)}{row('Website',link(selected.website))}{row('Kategorie',selected.category)}{row('Gefunden über',link(selected.source))}{row('Zuständig',selected.assignee||'Noch niemand')}{!isClosed(selected.stage)&&row('Nächster Kontakt',selected.next_contact?showDay(selected.next_contact):'Kein Termin')}</dl>
     {selected.notes&&<p className="prospect-notes">{selected.notes}</p>}
     <div className="row-actions">{!selected.provider_id&&<button type="button" disabled={busy} onClick={()=>startConvert(selected)}>Als Kursanbieter anlegen</button>}<button type="button" className="secondary" disabled={busy} onClick={()=>{setError('');setNotice('');setDraft(toDraft(selected));}}>Bearbeiten</button></div>
     {selected.provider_id&&<p className="muted">Ist als Kursanbieter angelegt.</p>}</section>
    <form className="prospect-entry" onSubmit={saveEntry}><h3>Kontakt festhalten</h3><div className="form-grid">
      <label>Art<select value={entry.kind} onChange={e=>setEntry({...entry,kind:e.target.value,stage:selected.stage==='Neu'&&['Neu','Kontaktiert'].includes(entry.stage)?suggestedStage('Neu',e.target.value):entry.stage})}>{logKinds.map(k=><option key={k}>{k}</option>)}</select></label>
      <label>Datum<input type="date" required max={swissDay()} value={entry.happened_on} onChange={e=>setEntry({...entry,happened_on:e.target.value})}/></label></div>
     <label>Was kam heraus?<textarea rows={3} required maxLength={4000} value={entry.body} onChange={e=>setEntry({...entry,body:e.target.value})}/></label>
     <div className="form-grid"><label>Status danach<select value={entry.stage} onChange={e=>setEntry({...entry,stage:e.target.value})}>{stages.map(s=><option key={s}>{s}</option>)}</select></label>
      {!isClosed(entry.stage)&&<label>Wieder melden am<input type="date" value={entry.next_contact} onChange={e=>setEntry({...entry,next_contact:e.target.value})}/></label>}</div>
     <button disabled={busy}>{busy?'Speichern …':'Festhalten'}</button></form>
    <section><h3>Verlauf</h3>{historyLoading?<p role="status">Verlauf wird geladen …</p>:!history.length?<p className="muted">Noch kein Kontakt festgehalten.</p>:<ul className="prospect-history">{history.map(l=><li key={l.id}><strong>{l.kind} am {showDay(l.happened_on)}</strong><p>{l.body}</p><small>{l.author} · <button type="button" className="text-button" disabled={busy} onClick={()=>removeEntry(l)}>Löschen</button></small></li>)}</ul>}</section>
    <div className="row-actions detail-actions"><button type="button" className="danger" disabled={busy} onClick={()=>remove(selected)}>Interessent löschen</button></div>
   </>}
  </section></div>}

  {draft&&<div role="presentation" className="overlay"><section ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="draft-title" className="dialog"><h2 id="draft-title">{draft.id?'Interessent bearbeiten':'Neuer Interessent'}</h2>{messages}<form onSubmit={save}>
   <div className="form-grid">{text('company','Name oder Unternehmen',200)}{text('contact_name','Kontaktperson')}{text('course','Kursart')}
    <label>Kategorie<select value={draft.category} onChange={e=>setDraft({...draft,category:e.target.value})}><option value="">Keine Angabe</option>{[...new Set([...categories,...(draft.category?[draft.category]:[])])].map(c=><option key={c}>{c}</option>)}</select></label>
    {text('email','E-Mail',254,'email')}{text('phone','Telefon',100,'tel')}{text('location','Ort')}{text('website','Website',2048)}{text('source','Gefunden über',2048)}
    <label>Zuständig<select value={draft.assignee} onChange={e=>setDraft({...draft,assignee:e.target.value})}><option value="">Noch niemand</option>{team.map(t=><option key={t}>{t}</option>)}</select></label>
    <label>Status<select value={draft.stage} onChange={e=>setDraft({...draft,stage:e.target.value})}>{stages.map(x=><option key={x}>{x}</option>)}</select></label>
    {!isClosed(draft.stage)&&<label>Nächster Kontakt<input type="date" value={draft.next_contact} onChange={e=>setDraft({...draft,next_contact:e.target.value})}/></label>}</div>
   <label className="prospect-check"><input type="checkbox" checked={draft.no_ads} onChange={e=>setDraft({...draft,no_ads:e.target.checked})}/>Wünscht keine Werbung (Vermerk im Telefonbuch)</label>
   <label>Notizen<textarea maxLength={4000} value={draft.notes} onChange={e=>setDraft({...draft,notes:e.target.value})}/></label>
   <div className="row-actions"><button disabled={busy}>{busy?'Speichern …':'Speichern'}</button><button type="button" className="secondary" disabled={busy} onClick={()=>setDraft(null)}>Abbrechen</button></div></form></section></div>}
 </section>;
}
