import {useEffect, useRef, useState, type FormEvent, type ReactNode} from 'react';
import {House,UsersRound,Store,Target,Archive,CalendarDays,CalendarRange,Ticket,Star,Newspaper,ChartColumn,Mail,ListTodo,LogOut,Menu,X} from 'lucide-react';
import './crm.css';
import PasswordInput from './PasswordInput';
import {supabase} from './lib/supabase';
import {categories,isApprovedProvider,isProviderRequest,mapProvider} from './lib/crmMapping';
import {freePhase} from './lib/freePhase';
import {providerStates,statusConsequences} from './lib/providerStatus';
import {billing,day,type BillingAction} from './lib/billing';
import CRMProfileEditor from './CRMProfileEditor';
import WaitlistCRM from './WaitlistCRM';
import DeletionRequestsCRM from './DeletionRequestsCRM';
import DashboardHome from './DashboardHome';
import {dueProspects,showDay,type Prospect} from './lib/prospects';

const tabDescriptions:Record<string,string>={Kunden:'Kundenkontakte, Interessen und Kontaktkanäle.',Kursanbieter:'Neue Anmeldungen bestätigen, Partner begleiten und live schalten.',Anfragen:'Neue Anbieter kennenlernen und die Zusammenarbeit vorbereiten.',Kurse:'Kurse erfassen, veröffentlichen und freie Plätze verwalten.',Buchungen:'Alle Buchungen über Sponti, mit Rückerstattung und Stornierung.',Kurskalender:'Alle geplanten Kurse nach Datum. Klicke auf einen Kurs für die Details.',Akquise:'Mögliche neue Anbieter: wen ihr kontaktiert habt, was herauskam und wann ihr euch wieder meldet. Nur intern sichtbar.',Kennzahlen:'Kurse, Buchungen und Hinweise im Blick.',Aufgaben:'Deine nächsten Schritte und Fälligkeiten.','E-Mail-Protokoll':'Alle automatisch versendeten E-Mails mit Status. Von Hand verschickte Mails erscheinen hier nicht.',Archiv:'Archivierte Kontakte wiederherstellen oder endgültig löschen.',Bewertungen:'Erfahrungsberichte prüfen, veröffentlichen und beantworten.','News-Board':'Meldungen auf der Startseite von sponti-switzerland.ch.','Startseiten-Kurs':'Wähle den hervorgehobenen Kurs auf der Startseite.',Datenexport:'CRM-Daten exportieren.',Datenübernahme:'Bestehende Kontakte in das CRM übernehmen.'};
const tabTitles:Record<string,string>={'News-Board':'News',Kurskalender:'Kalender'};

type Contact = {id: string; kind: 'customer'|'provider'; name: string; email: string; phone: string; company: string; interest: string; channel: string; offer_type: string; status: string; message: string; source: string; created_at: string; archived_at?:string|null; website_url?:string;location?:string;agb_accepted?:boolean|null;agb_accepted_at?:string|null;agb_version?:string|null;media_consent?:boolean|null;media_consent_at?:string|null;commission_override_percent?:number|null;approved_at?:string|null;stripe_onboarding_complete?:boolean|null;stripe_transfers_enabled?:boolean|null;stripe_requirements_due?:number|null;stripe_checked_at?:string|null; stripe_account_id?:string|null; stripe_mode?:string|null; hidden_at?:string|null};
type ProviderCourse={id:string;title:string;starts_at:string;venue:string;status:string};
type CourseContext={providerId?:string;create?:boolean;assign?:boolean;view?:'courses'|'bookings'};
type Note = {id:string; body:string; author:string; created_at:string};
type Task = {id:string; title:string; due_date:string; done:number; contact_name:string|null; contact_id:string|null};
type Session = {email:string; csrf:string};
const statuses = {customer:['Aktiv','Pausiert'], provider:providerStates.map(s=>s.value)};
const contactFilterFields:Record<'customer'|'provider',Array<{key:keyof Contact;label:string}>>={
 customer:[{key:'name',label:'Name'},{key:'email',label:'E-Mail'},{key:'phone',label:'Telefon'},{key:'interest',label:'Interessen'},{key:'channel',label:'Kontaktkanal'},{key:'status',label:'Status'},{key:'source',label:'Quelle'},{key:'location',label:'Standort'},{key:'company',label:'Unternehmen'},{key:'message',label:'Notiz / Nachricht'},{key:'created_at',label:'Erstellt am'},{key:'id',label:'Kontakt-ID'}],
 provider:[{key:'company',label:'Unternehmen'},{key:'name',label:'Kontaktperson'},{key:'email',label:'E-Mail'},{key:'phone',label:'Telefon'},{key:'location',label:'Standort'},{key:'website_url',label:'Website'},{key:'offer_type',label:'Kursangebot'},{key:'interest',label:'Kategorie / Interesse'},{key:'status',label:'Status'},{key:'channel',label:'Kontaktkanal'},{key:'source',label:'Quelle'},{key:'message',label:'Notiz / Nachricht'},{key:'created_at',label:'Erstellt am'},{key:'id',label:'Kontakt-ID'}]
};
const dateOnly=(v?:string|null)=>v?new Date(v).toLocaleDateString('de-CH'):'';
const stripeDashboardUrl=(c:Contact):string=>{const id=c.stripe_account_id||'';if(!/^acct_[A-Za-z0-9]+$/.test(id))return '';return 'https://dashboard.stripe.com/'+(c.stripe_mode==='live'?'':'test/')+'connect/accounts/'+id;};
const stripeState=(c:Contact):{label:string;tone:'ok'|'warn'|'neutral'}=>{
 if(c.stripe_checked_at==null&&c.stripe_onboarding_complete==null)return {label:'Nicht gestartet',tone:'neutral'};
 if(c.stripe_mode==='test')return {label:'Nur Testkonto',tone:'warn'};
 if(c.stripe_onboarding_complete&&c.stripe_transfers_enabled&&!(c.stripe_requirements_due&&c.stripe_requirements_due>0))return {label:'Bereit',tone:'ok'};
 return {label:'Unvollständig',tone:'warn'};
};
const CURRENT_AGB='2026-11-29';
const agbCurrent=(c:Contact)=>c.agb_accepted===true&&c.agb_version===CURRENT_AGB;
const providerReady=(c:Contact)=>stripeState(c).tone==='ok'&&agbCurrent(c);
type Consent={provider_id:string;commission_consented_at:string|null;commission_policy_version:string|null;tariff_accepted_at:string|null;live_at:string|null;billing_status?:string|null;billing_card_on_file?:boolean|null;billing_active?:boolean|null;stripe_customer_id?:string|null;free_phase_ends_at?:string|null;billing_paused_at?:string|null;billing_cancel_at?:string|null;billing_next_at?:string|null};
const agbLabel=(c:Contact)=>c.agb_accepted===true?`Ja${c.agb_accepted_at?' · '+new Date(c.agb_accepted_at).toLocaleDateString('de-CH'):''}${c.agb_version?' · Version '+c.agb_version:''}${c.agb_version!==CURRENT_AGB?' · alte Fassung, neue Bestätigung nötig':''}`:c.agb_accepted===false?'Nein':'Nicht erfasst – Bestätigung im Anbieterboard ausstehend';
const blank = (kind:Contact['kind']):Contact => ({id:'',kind,name:'',email:'',phone:'',company:'',interest:'',channel:'',offer_type:'',status:statuses[kind][0],message:'',source:'CRM',created_at:''});
export type CRMRequest = <T>(path:string, csrf?:string, method?:string, data?:unknown)=>Promise<T>;
async function serverApi<T>(path:string, csrf='', method='GET', data?:unknown):Promise<T> {
  const response = await fetch(`/api/${path}`, {method, credentials:'same-origin', headers:{...(data ? {'Content-Type':'application/json'} : {}), ...(csrf ? {'X-CSRF-Token':csrf} : {})}, body:data ? JSON.stringify(data):undefined});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Verbindung fehlgeschlagen.');
  return result;
}
const date = (value:string) => new Date(value).toLocaleDateString('de-CH');
function download(data:unknown, name:string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const link = document.createElement('a'); link.href=url; link.download=name; link.click(); URL.revokeObjectURL(url);
}
export default function IndependentCRM({request=serverApi,allowImport=true,coursesSection,newsSection,reviewsSection,featuredCourseSection,acquisitionSection,operationsSection,calendarSection,emailLogSection}:{request?:CRMRequest;allowImport?:boolean;coursesSection?:ReactNode|((context:CourseContext)=>ReactNode);newsSection?:ReactNode;reviewsSection?:ReactNode;featuredCourseSection?:ReactNode;acquisitionSection?:(context:{openId?:string;onChanged:()=>void;onConverted:(providerId:string,existing:boolean)=>void})=>ReactNode;operationsSection?:ReactNode;calendarSection?:ReactNode;emailLogSection?:ReactNode}) {
  const api = request;
  const [session,setSession] = useState<Session|null>(null);
  const [checking,setChecking] = useState(true);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);
  const [contacts,setContacts] = useState<Contact[]>([]);
  const [tasks,setTasks] = useState<Task[]>([]);
  const [tab,setTab] = useState('Übersicht');
  // Meldungen gehören zum Bereich, in dem sie entstanden sind: beim Tab-Wechsel ausblenden.
  const nextNotice=useRef('');
  useEffect(()=>{setError('');setNotice(nextNotice.current);nextNotice.current='';},[tab]);
  const [sortMode,setSortMode] = useState<'new'|'name'>('new');
  const [menuOpen,setMenuOpen] = useState(false);
  useEffect(()=>{if(!menuOpen)return;const esc=(e:KeyboardEvent)=>{if(e.key==='Escape')setMenuOpen(false);};document.addEventListener('keydown',esc);return ()=>document.removeEventListener('keydown',esc);},[menuOpen]);
  const [courseContext,setCourseContext]=useState<CourseContext>({});
  const [providerCourses,setProviderCourses]=useState<ProviderCourse[]>([]),[providerCoursesLoading,setProviderCoursesLoading]=useState(false),[providerCoursesError,setProviderCoursesError]=useState('');
  // Akquise auf dem Dashboard: fällige Kontakte und wie viele noch auf den ersten Kontakt warten.
  const [prospects,setProspects]=useState<Pick<Prospect,'id'|'company'|'course'|'stage'|'next_contact'|'assignee'|'no_ads'>[]>([]),[openProspect,setOpenProspect]=useState('');
  async function loadProspects(){const {data,error:prospectError}=await supabase.from('crm_prospects').select('id,company,course,stage,next_contact,assignee,no_ads').not('stage','in','("Gewonnen","Abgesagt")').limit(1000);if(!prospectError)setProspects((data||[]) as typeof prospects);}
  useEffect(()=>{if(session&&acquisitionSection&&(tab==='Übersicht'||tab==='Akquise'))void loadProspects();},[session,tab]);
  const [query,setQuery] = useState('');
  const [filter,setFilter] = useState('');
  const [customerFilters,setCustomerFilters] = useState<Record<string,string>>({});
  const [providerFilters,setProviderFilters] = useState<Record<string,string>>({});
  const [selected,setSelected] = useState<Contact|null>(null);
  const [detailTab,setDetailTab] = useState('overview');
  const nextTab=useRef('overview');
  useEffect(()=>{setDetailTab(nextTab.current);nextTab.current='overview'},[selected?.id]);
  const [notes,setNotes] = useState<Note[]>([]);
  const [noteBody,setNoteBody] = useState('');
  const [emailDraft,setEmailDraft]=useState<{subject:string;message:string;request_id:string}|null>(null);
  const [editor,setEditor] = useState<Contact|null>(null);
  const [taskForm,setTaskForm] = useState(false);
  const [importKind,setImportKind] = useState<Contact['kind']>('customer');
  useEffect(()=> {api<Session>('session').then(setSession).catch(e=>setError(e.message)).finally(()=>setChecking(false));},[]);
  async function syncStripe(providerId?:string) {
    const {error}=await supabase.functions.invoke('sponti-crm-stripe-sync',{body:providerId?{provider_id:providerId}:{}});
    if(error)throw new Error('Stripe-Status konnte nicht geladen werden.');
  }
  async function saveStripeAccount(c:Contact,form:HTMLFormElement) {
    const input=form.elements.namedItem('stripe_account_id') as HTMLInputElement;
    const value=input.value.trim();
    setBusy(true);setError('');setNotice('');
    try {
      const {data,error}=await supabase.functions.invoke('sponti-crm-stripe-sync',{body:{provider_id:c.id.replace(/^provider:/,''),set_account_id:value}});
      if(error){
        let message='Die Stripe-Konto-ID konnte nicht gespeichert werden.';
        try{const body=await (error as {context?:Response}).context?.json();if(body?.error)message=String(body.error);}catch{/* Standardtext */}
        throw new Error(message);
      }
      await reload();
      setSelected(prev=>prev&&prev.id===c.id?{...prev,stripe_account_id:value||null}:prev);
      setNotice(value?'Stripe-Konto gespeichert und Status abgeglichen.':'Stripe-Konto entfernt.');
    } catch(e) {setError(e instanceof Error?e.message:'Die Stripe-Konto-ID konnte nicht gespeichert werden.');}
    finally {setBusy(false);}
  }
  useEffect(()=>{if(session)syncStripe().then(()=>reload()).catch(()=>{/* Status bleibt wie zuletzt gespeichert. */});},[session]);
  const [consents,setConsents]=useState<Record<string,Consent>>({});
  async function loadConsents(){const {data,error}=await supabase.rpc('crm_provider_consents');if(!error)setConsents(Object.fromEntries(((data||[]) as Consent[]).map(r=>[r.provider_id,r])));}
  useEffect(()=>{if(session)void loadConsents();},[session]);
  async function setTariff(c:Contact,accepted:boolean){if(accepted&&!window.confirm('Bestätigen, dass '+(c.company||c.name)+' dem Standard-Tarif (CHF 15 pro Monat) ausdrücklich zugestimmt hat?'))return;setError('');const {error}=await supabase.rpc('crm_set_provider_tariff',{p_provider_id:c.id.replace(/^provider:/,''),p_accepted:accepted});if(error){setError(error.message);return;}if(accepted){const {error:billError}=await supabase.functions.invoke('sponti-billing',{body:{action:'start',provider_id:c.id.replace(/^provider:/,'')}});if(billError){await loadConsents();setError('Zustimmung erfasst, aber die Abrechnung bei Stripe konnte nicht eingerichtet werden. Bitte später nochmals «Abrechnung einrichten» klicken.');return;}}await loadConsents();setNotice(accepted?'Zustimmung zum Standard-Tarif erfasst, Abrechnung bei Stripe eingerichtet.':'Tarif-Zustimmung entfernt.');}
  // Übersicht im Kontaktfenster: oben Status und nächster Schritt, darunter Kontakt, alles Weitere aufklappbar.
  // Die Gratisphase zählt ab dem ersten Livegang (live_at) und beginnt bei erneutem Livegang nicht neu.
  const [statusDraft,setStatusDraft]=useState('');
  const [statusSaved,setStatusSaved]=useState(''),[statusFailed,setStatusFailed]=useState('');
  useEffect(()=>{setStatusDraft('');setStatusSaved('');setStatusFailed('');},[selected?.id]);
  const statusEffects=(c:Contact,to:string)=>{const k=consents[c.id.replace(/^provider:/,'')];return statusConsequences(c.status,to,{wasLive:!!k?.live_at,approvedBefore:!!c.approved_at,stripeReady:stripeState(c).tone==='ok',agbReady:agbCurrent(c),tariffActive:!!k?.billing_active});};
  const changeStatus=(c:Contact,to:string)=>{
    const name=c.company||c.name,effects=statusEffects(c,to);
    if(effects.length&&!window.confirm('Kontostatus von '+name+' auf «'+to+'» setzen?\n\n'+effects.join('\n\n')))return;
    setStatusSaved('');setStatusFailed('');
    void perform(async()=>{
      // Nur ändern, wenn der angezeigte Status noch stimmt, damit niemand die Änderung einer anderen Person überschreibt.
      const {data,error:statusError}=await supabase.from('Kursanbieter').update({crm_status:to}).eq('id',c.id.replace(/^provider:/,'')).eq('crm_status',c.status).is('archived_at',null).select('*').maybeSingle();
      if(statusError){setStatusFailed('Nicht gespeichert: '+statusError.message);throw new Error(statusError.message);}
      if(!data){await reload();setSelected(null);throw new Error('Der Status von '+name+' wurde inzwischen geändert. Öffne den Anbieter nochmals und prüfe den aktuellen Stand.');}
      setSelected(prev=>prev&&prev.id===c.id?mapProvider(data):prev);
      setStatusDraft('');setStatusSaved('Gespeichert. Der Kontostatus ist jetzt «'+to+'».');setNotice('Kontostatus von '+name+' ist jetzt «'+to+'».');
      await reload();await loadConsents();
    });
  };
  function renderStatus(c:Contact){
   const value=statusDraft||c.status,changed=value!==c.status,effects=statusEffects(c,value);
   return <section className="ov-card"><h3>Kontostatus</h3>
    <form className="status-form" onSubmit={e=>{e.preventDefault();if(changed)changeStatus(c,value);}}>
     <label>Status im Anbieterkonto<select value={value} disabled={busy} aria-describedby="status-help" onChange={e=>{setStatusDraft(e.target.value);setStatusSaved('');}}>{statuses.provider.map(s=><option key={s} value={s}>{s}</option>)}</select></label>
     <button disabled={busy||!changed}>{busy&&changed?'Speichern …':'Status speichern'}</button>
    </form>
    <div id="status-help"><p>Das liest der Anbieter: «{providerStates.find(s=>s.value===value)?.text}»</p>
    {changed&&effects.length>0&&<ul className="status-effects">{effects.map(t=><li key={t}>{t}</li>)}</ul>}</div>
    {statusSaved&&<p className="notice" role="status">{statusSaved}</p>}
    {statusFailed&&<p className="error" role="alert">{statusFailed}</p>}
   </section>;
  }
  // «Beenden» legt das Ende 14 Tage in die Zukunft (AGB 7.5) und schickt dem Anbieter die Mail dazu.
  const endFreePhase=(c:Contact)=>{const name=c.company||c.name;if(!window.confirm('Gratisphase von '+name+' beenden?\n\nSie endet in 14 Tagen. '+name+' bekommt jetzt eine E-Mail mit dem Enddatum und kann den Standard-Tarif (CHF 15 pro Monat, zusätzliche Werbung) wählen. Die Kurse bleiben in jedem Fall buchbar.'))return;void perform(async()=>{const {data,error:endError}=await supabase.rpc('crm_end_free_phase',{p_provider_id:c.id.replace(/^provider:/,'')});if(endError)throw new Error(endError.message);await loadConsents();setNotice('Die Gratisphase endet am '+dateOnly(data)+'. Der Anbieter wird per E-Mail informiert.');});};
  const resumeFreePhase=(c:Contact)=>{if(!window.confirm('Gratisphase von '+(c.company||c.name)+' ohne Enddatum weiterlaufen lassen?\n\nSie endet dann erst, wenn ihr sie beendet. Falls die E-Mail mit dem Enddatum schon verschickt ist, gib dem Anbieter bitte kurz Bescheid.'))return;void perform(async()=>{const {error:resumeError}=await supabase.rpc('crm_resume_free_phase',{p_provider_id:c.id.replace(/^provider:/,'')});if(resumeError)throw new Error(resumeError.message);await loadConsents();setNotice('Die Gratisphase läuft weiter, bis ihr sie beendet.');});};
  const extendFreePhase=(c:Contact)=>{const name=c.company||c.name,end=consents[c.id.replace(/^provider:/,'')]?.free_phase_ends_at;if(!window.confirm('Einen Gratismonat für '+name+' dranhängen?\n\n'+(end&&new Date(end).getTime()>Date.now()?'Die Gratisphase endet dann statt am '+day(end)+' einen Monat später.':'Die Gratisphase läuft dann ab heute einen Monat weiter.')+' '+name+' sieht das neue Datum im Anbieterkonto und bekommt gut 14 Tage vor dem Ende automatisch eine E-Mail.'))return;void perform(async()=>{const {data,error:extendError}=await supabase.rpc('crm_extend_free_phase',{p_provider_id:c.id.replace(/^provider:/,'')});if(extendError)throw new Error(extendError.message);await loadConsents();setNotice('Ein Gratismonat ist dazugekommen. Die Gratisphase endet neu am '+day(data)+'.');});};
  // Standard-Tarif: Stripe ist massgebend. sponti-billing ändert das Abo dort und schreibt den Stand an den Anbieter zurück.
  async function callBilling(c:Contact,action:BillingAction|'start'|'status',from?:string|null){
    const {error:fnError}=await supabase.functions.invoke('sponti-billing',{body:{action,provider_id:c.id.replace(/^provider:/,''),...(from?{from}:{})}});
    if(!fnError)return;
    let message='Die Abrechnung bei Stripe ist gerade nicht erreichbar.';
    try{const body=await (fnError as {context?:Response}).context?.json();if(body?.error)message=String(body.error);}catch{/* Standardtext */}
    throw new Error(message);
  }
  const billingTexts:Record<BillingAction,{button:string;ask:(name:string,next:string)=>string;done:string}>={
    gift_month:{button:'Gratismonat schenken',ask:(n,next)=>'Einen Gratismonat an '+n+' schenken?\n\nDie nächste Rechnung kommt '+(next?'statt am '+next+' ':'')+'einen Monat später. Eine bereits verschickte Rechnung bleibt offen.',done:'Gratismonat ist eingetragen.'},
    pause:{button:'Pausieren',ask:n=>'Standard-Tarif von '+n+' pausieren?\n\nEs kommt keine neue Rechnung, bis ihr das Abo fortsetzt. Eine bereits verschickte Rechnung bleibt offen. Die Kurse bleiben online und buchbar.',done:'Das Abo ist pausiert.'},
    resume:{button:'Fortsetzen',ask:n=>'Standard-Tarif von '+n+' fortsetzen?\n\nAb der nächsten Abrechnungsperiode kommt wieder jeden Monat eine Rechnung über CHF 15.',done:'Das Abo läuft weiter.'},
    end:{button:'Tarif beenden',ask:n=>'Standard-Tarif von '+n+' beenden?\n\nDas Abo läuft bis zum Ende der laufenden Abrechnungsperiode, danach kommt keine Rechnung mehr. Die Kurse bleiben online und buchbar, nur die zusätzliche Werbung entfällt.',done:'Das Abo ist auf das Ende der Abrechnungsperiode gekündigt.'},
    undo_end:{button:'Kündigung zurücknehmen',ask:n=>'Kündigung zurücknehmen?\n\nDer Standard-Tarif von '+n+' läuft dann normal weiter und die CHF 15 werden wieder monatlich verrechnet.',done:'Die Kündigung ist zurückgenommen.'},
  };
  const changeBilling=(c:Contact,action:BillingAction)=>{const texts=billingTexts[action],next=consents[c.id.replace(/^provider:/,'')]?.billing_next_at;if(!window.confirm(texts.ask(c.company||c.name,day(next))+'\n\nDer Anbieter sieht das in seinem Konto, eine E-Mail von Sponti geht nicht raus.'))return;void perform(async()=>{try{await callBilling(c,action,action==='gift_month'?next:null);}finally{await loadConsents();}setNotice(texts.done);});};
  const setupBilling=(c:Contact)=>perform(async()=>{await callBilling(c,'start');await loadConsents();setNotice('Abrechnung bei Stripe eingerichtet.');});
  // Beim Öffnen eines Anbieters mit Abo den Stand frisch bei Stripe holen, z. B. überfällige Rechnungen.
  const [billingCheck,setBillingCheck]=useState<'loading'|'failed'|''>('');
  const billingTarget=selected?.kind==='provider'&&consents[selected.id.replace(/^provider:/,'')]?.billing_active?selected.id:'';
  useEffect(()=>{
    setBillingCheck('');
    if(!billingTarget||!selected)return;
    let active=true;setBillingCheck('loading');
    callBilling(selected,'status').then(()=>loadConsents()).then(()=>{if(active)setBillingCheck('');}).catch(()=>{if(active)setBillingCheck('failed');});
    return ()=>{active=false;};
  },[billingTarget]);
  // Versteckte Anbieter bleiben live: Profil und Kurse fehlen nur in den öffentlichen Listen, über den direkten Link sind sie weiter erreichbar.
  const setHidden=(c:Contact,hidden:boolean)=>{const name=c.company||c.name;if(hidden&&!window.confirm(name+' auf der Website verstecken?\n\nDer Anbieter und seine Kurse erscheinen dann nicht mehr auf der Website und nicht in den Kurstipps per E-Mail. Über den direkten Link kann man sie weiterhin öffnen und buchen. Bestehende Buchungen bleiben gültig.'))return;void perform(async()=>{const {data,error:hideError}=await supabase.rpc('crm_set_provider_hidden',{p_provider_id:c.id.replace(/^provider:/,''),p_hidden:hidden});if(hideError)throw new Error(hideError.message);setSelected(prev=>prev&&prev.id===c.id?{...prev,hidden_at:data}:prev);await reload();setNotice(hidden?name+' ist jetzt auf der Website versteckt.':name+' ist wieder auf der Website sichtbar.');});};
  // Login-Mails über Supabase nochmals verschicken (Bestätigung der E-Mail oder neues Passwort).
  const resendLogin=(c:Contact,action:'confirm'|'password')=>{if(action==='password'&&!window.confirm('Link für ein neues Passwort an '+c.email+' senden?'))return;void perform(async()=>{const {data,error:fnError}=await supabase.functions.invoke('sponti-crm-resend-confirmation',{body:{email:c.email,action}});if(fnError){let message='Die Mail konnte nicht verschickt werden.';try{const body=await (fnError as {context?:Response}).context?.json();if(body?.error)message=String(body.error);}catch{/* Standardtext */}throw new Error(message);}setNotice(String(data?.message||'Mail verschickt.'));});};
  const refreshStripe=(c:Contact)=>perform(async()=>{await syncStripe(c.id.split(':')[1]);await reload();setNotice('Stripe-Status aktualisiert.');});
  const rowsList=(rows:Array<[string,string|null|undefined]>)=><dl className="ov-rows">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||'Nicht angegeben'}</dd></div>)}</dl>;
  function renderTariff(c:Contact,k:Consent|undefined,free:ReturnType<typeof freePhase>,bill:ReturnType<typeof billing>){
   const over=free.state==='ended';
   const stripeLink=k?.stripe_customer_id&&<a className="ov-link" href={'https://dashboard.stripe.com/customers/'+k.stripe_customer_id} target="_blank" rel="noopener noreferrer">Rechnungen in Stripe</a>;
   if(bill.state==='none'||bill.state==='ended'){
    return <section className="ov-card"><h3>Monatsgebühr</h3>
     <div className="ov-pills"><span className={'status-pill '+(over?'neutral':free.state==='ending'?'warn':'ok')}>{over?bill.label:free.state==='ending'?'Gratisphase endet bald':'Gratisphase läuft'}</span></div>
     <p>{over?(bill.state==='ended'?'':'Gratisphase: '+free.text+'. ')+bill.text:free.text+(free.state==='open'?'.':free.state==='ending'?'. Der Anbieter wird automatisch per E-Mail informiert.':'. Gut 14 Tage vorher bekommt der Anbieter automatisch eine E-Mail.')}</p>
     <div className="row-actions">
      {free.state==='open'&&<button type="button" disabled={busy} onClick={()=>endFreePhase(c)}>Gratisphase beenden</button>}
      {free.state!=='open'&&<button type="button" className="secondary" disabled={busy} onClick={()=>extendFreePhase(c)}>Gratismonat dranhängen</button>}
      {free.state!=='open'&&<button type="button" className="secondary" disabled={busy} onClick={()=>resumeFreePhase(c)}>Ohne Enddatum weiterlaufen lassen</button>}
      <button type="button" className="secondary" disabled={busy} onClick={()=>void setTariff(c,true)}>Tarif-Zustimmung erfassen</button>
      {stripeLink}
     </div>
    </section>;
   }
   return <section className="ov-card"><h3>Monatsgebühr</h3>
    <div className="ov-pills"><span className={'status-pill '+bill.tone}>{bill.label}</span></div>
    {bill.problem&&<p className="ov-problem" role="alert">{bill.problem} Die Kurse bleiben online und buchbar.</p>}
    <p>{bill.text}</p>
    {rowsList([['Tarif','CHF 15 pro Monat'],['Zugestimmt am',day(k?.tariff_accepted_at)||'Nicht erfasst'],...(bill.next?[['Nächste Rechnung',bill.next] as [string,string]]:[])])}
    {billingCheck&&<p className="muted" role="status">{billingCheck==='loading'?'Stand wird bei Stripe geprüft …':'Stripe war nicht erreichbar. Du siehst den zuletzt gespeicherten Stand.'}</p>}
    <div className="row-actions">
     {bill.state==='setup'&&<><button type="button" disabled={busy} onClick={()=>void setupBilling(c)}>Abrechnung einrichten</button><button type="button" className="secondary" disabled={busy} onClick={()=>void setTariff(c,false)}>Zustimmung entfernen</button></>}
     {bill.actions.map(a=><button key={a} type="button" className={a==='resume'?undefined:'secondary'} disabled={busy||billingCheck==='loading'} onClick={()=>changeBilling(c,a)}>{billingTexts[a].button}</button>)}
     {stripeLink}
    </div>
   </section>;
  }
  function renderOverview(c:Contact){
   const provider=c.kind==='provider';
   const pid=c.id.replace(/^provider:/,'');
   const k=consents[pid];
   const stripe=stripeState(c);
   const free=freePhase(k);
   const bill=billing(k);
   const media=c.media_consent===true?'Zugestimmt'+(c.media_consent_at?' · '+dateOnly(c.media_consent_at):''):c.media_consent===false&&c.media_consent_at?'Abgelehnt · '+dateOnly(c.media_consent_at)+' – nicht für Werbung verwenden':'Noch offen – nicht für Werbung verwenden';
   // Nächster Schritt für Anbieter
   let step:{text:string;tone:'ok'|'warn'|'neutral';action?:ReactNode}|null=null;
   if(provider&&!c.archived_at){
    if(c.status==='Abgelehnt')step={text:'Abgelehnt. Für eine neue Zusammenarbeit unten den Kontostatus ändern.',tone:'neutral'};
    else if(isProviderRequest(c))step={text:'Neue Anfrage: Angaben prüfen und den Anbieter bestätigen.',tone:'warn',action:<button type="button" disabled={busy} onClick={()=>approveProvider(c)}>Als Kursanbieter bestätigen</button>};
    else if(c.status==='Live')step={text:'Live'+(k?.live_at?' seit '+dateOnly(k.live_at):'')+(k?.live_at&&free.state!=='tariff'?' · Gratisphase: '+free.text:''),tone:free.state==='ending'||free.state==='ended'&&bill.state==='none'?'warn':'ok'};
    else if(!c.stripe_account_id||c.stripe_mode==='test')step={text:'Nächster Schritt: In Stripe (live) ein verbundenes Konto anlegen, dem Anbieter den Onboarding-Link schicken und die acct_-Nummer unter «Stripe & Auszahlung» eintragen.',tone:'warn'};
    else if(stripe.tone!=='ok')step={text:'Wartet auf den Anbieter: Das Stripe-Onboarding ist noch nicht abgeschlossen.',tone:'warn',action:<button type="button" className="secondary" disabled={busy} onClick={()=>refreshStripe(c)}>Stripe-Status aktualisieren</button>};
    else if(!agbCurrent(c))step={text:'Wartet auf den Anbieter: Die aktuellen AGB sind noch nicht bestätigt (Hinweis im Anbieterboard).',tone:'warn',action:<button type="button" className="secondary" onClick={()=>setDetailTab('internal')}>Per E-Mail erinnern</button>};
    else step={text:'Alles bereit: Stripe ist eingerichtet und die aktuellen AGB sind bestätigt.',tone:'ok',action:<button type="button" disabled={busy} onClick={()=>changeStatus(c,'Live')}>{k?.live_at?'Wieder live schalten':'Live schalten & 2 Gratismonate starten'}</button>};
   }
   const openStripe=provider&&isApprovedProvider(c)&&c.status!=='Live'&&stripe.tone!=='ok';
   return <>
    {provider&&<section className={'ov-status '+(step?.tone||'neutral')}>
     <div className="ov-pills"><span className={'status-pill '+(c.status==='Live'?'ok':c.status==='Neu'?'warn':'neutral')}>{c.status||'Ohne Status'}</span><span className={'status-pill '+stripe.tone}>Stripe: {stripe.label}</span><span className={'status-pill '+(agbCurrent(c)?'ok':'warn')}>{agbCurrent(c)?'AGB aktuell':'AGB offen'}</span>{bill.problem&&<span className="status-pill bad">{bill.label}</span>}{c.hidden_at&&<span className="status-pill warn">Versteckt</span>}</div>
     {step&&<p>{step.text}</p>}
     {step?.action&&<div className="row-actions">{step.action}</div>}
    </section>}
    {provider&&!c.archived_at&&renderStatus(c)}
    {provider&&!c.archived_at&&(c.status==='Live'||c.hidden_at)&&<section className="ov-card"><h3>Auf der Website</h3><p>{c.hidden_at?'Versteckt seit '+dateOnly(c.hidden_at)+'. Der Anbieter und seine Kurse sind nur über den direkten Link erreichbar.':'Sichtbar. Der Anbieter und seine veröffentlichten Kurse erscheinen auf der Website.'}</p><div className="row-actions"><button type="button" className="secondary" disabled={busy} onClick={()=>setHidden(c,!c.hidden_at)}>{c.hidden_at?'Wieder anzeigen':'Auf der Website verstecken'}</button></div></section>}
    {provider&&!c.archived_at&&(k?.live_at||k?.billing_active)&&renderTariff(c,k,free,bill)}
    <section className="ov-card"><h3>Kontakt</h3>{rowsList([...(provider?[['Ansprechperson',c.name] as [string,string]]:[]),['E-Mail',c.email],['Telefon',c.phone],...(provider?[['Standort',c.location||''] as [string,string]]:[[ 'Interessen',c.interest] as [string,string],['Kursinfos über',c.channel] as [string,string]])])}{c.email&&!c.archived_at&&<div className="row-actions"><button type="button" className="secondary" disabled={busy} onClick={()=>resendLogin(c,'confirm')}>Bestätigungsmail nochmals senden</button><button type="button" className="secondary" disabled={busy} onClick={()=>resendLogin(c,'password')}>Passwort-Link senden</button></div>}</section>
    {provider&&<details className="ov-more" open={openStripe}><summary><span>Stripe &amp; Auszahlung</span><small>{stripe.label}{c.stripe_mode==='live'?' · live':c.stripe_mode==='test'?' · Testmodus':''}</small></summary>
     {rowsList([['Status',stripe.label],['Angaben bei Stripe',c.stripe_requirements_due?c.stripe_requirements_due+' offen':c.stripe_checked_at?'Vollständig':''],['Zuletzt geprüft',c.stripe_checked_at?new Date(c.stripe_checked_at).toLocaleString('de-CH'):'']])}
     <form className="stripe-account-form" onSubmit={e=>{e.preventDefault();saveStripeAccount(c,e.currentTarget);}}><label>Stripe-Konto-ID<input name="stripe_account_id" key={c.id+(c.stripe_account_id||'')} defaultValue={c.stripe_account_id||''} placeholder="acct_…" autoComplete="off" spellCheck={false} /></label><small>In Stripe unter Connect → Verbundene Konten kopieren. Leer lassen und speichern, um die Zuordnung zu entfernen.</small><div className="row-actions"><button type="submit" disabled={busy}>Speichern</button><button type="button" className="secondary" disabled={busy} onClick={()=>refreshStripe(c)}>Status aktualisieren</button>{stripeDashboardUrl(c)&&<a className="ov-link" href={stripeDashboardUrl(c)} target="_blank" rel="noopener noreferrer">Im Stripe-Dashboard öffnen{c.stripe_mode==='live'?'':' (Testmodus)'}</a>}</div></form>
    </details>}
    {provider&&<details className="ov-more"><summary><span>Provision</span><small>{c.commission_override_percent!=null?c.commission_override_percent+' % Sonderkondition':'Standard 20 % / 15 %'}</small></summary>
     {rowsList([['Provision',c.commission_override_percent!=null?c.commission_override_percent+' % (Sonderkondition)':'Standard (20 % / 15 %)'],['Zustimmung Staffel',k?.commission_consented_at?'Ja · '+dateOnly(k.commission_consented_at):'Über AGB Ziffer 7.1'],['Live seit',k?.live_at?dateOnly(k.live_at):'Noch nicht live']])}
    </details>}
    <details className="ov-more"><summary><span>{provider?'Angebot, Zustimmungen & Verwaltung':'Verwaltung'}</span><small>Erfasst am {date(c.created_at)}{c.source?' · '+c.source:''}</small></summary>
     {rowsList([...(provider?[['Kategorie',c.interest] as [string,string],['Kursangebot',c.offer_type] as [string,string]]:[]),['Status',c.status],['Quelle',c.source],['Erfasst am',date(c.created_at)],...(provider?[['AGB',agbLabel(c)] as [string,string],['Werbenutzung',media] as [string,string],['Freigeschaltet am',dateOnly(c.approved_at)] as [string,string]]:[])])}
    </details>
    {c.message&&<details className="ov-more"><summary><span>Nachricht aus der Anmeldung</span><small>{c.message.slice(0,60)}{c.message.length>60?' …':''}</small></summary><p className="ov-message">{c.message}</p></details>}
   </>;
  }
  async function reload() {
    const [c,t] = await Promise.all([api<Contact[]>('contacts'),api<Task[]>('tasks')]);
    setContacts(c); setTasks(t);
  }
  useEffect(()=> {if(session) reload().catch(e=>setError(e.message));},[session]);
  useEffect(()=> {
    setNotes([]); setNoteBody(''); setEmailDraft(null);
    if(!selected) return;
    let active=true;
    api<Note[]>(`contacts/${selected.id}/notes`).then(n=>{if(active) setNotes(n);}).catch(e=>{if(active) setError(e.message);});
    return ()=>{active=false;};
  },[selected?.id]);
  useEffect(()=>{
    setProviderCourses([]);setProviderCoursesError('');setProviderCoursesLoading(false);
    if(selected?.kind!=='provider'||!coursesSection)return;
    let active=true;setProviderCoursesLoading(true);
    api<ProviderCourse[]>(`contacts/${selected.id}/courses`).then(rows=>{if(active)setProviderCourses(rows);}).catch(e=>{if(active)setProviderCoursesError(e.message);}).finally(()=>{if(active)setProviderCoursesLoading(false);});
    return ()=>{active=false;};
  },[selected?.id,!!coursesSection]);
  useEffect(()=> {
    if(!selected && !editor && !taskForm) return;
    const previous = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(()=>document.querySelector<HTMLElement>('[role="dialog"] input, [role="dialog"] textarea, [role="dialog"] button')?.focus(),0);
    function keyboard(e:KeyboardEvent) {
      if(e.key==='Escape' && !busy) {setSelected(null);setEditor(null);setTaskForm(false);}
      if(e.key==='Tab') {
        const elements = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"] button:not(:disabled), [role="dialog"] input:not(:disabled), [role="dialog"] select:not(:disabled), [role="dialog"] textarea:not(:disabled)'));
        const first=elements[0], last=elements[elements.length-1];
        if(e.shiftKey && document.activeElement===first) {e.preventDefault();last?.focus();}
        else if(!e.shiftKey && document.activeElement===last) {e.preventDefault();first?.focus();}
      }
    }
    document.addEventListener('keydown',keyboard);
    return ()=>{clearTimeout(timer);document.removeEventListener('keydown',keyboard);previous?.focus();};
  },[!!selected,!!editor,taskForm,busy]);
  async function perform(action:()=>Promise<void>) {
    setBusy(true); setError(''); setNotice('');
    try {await action();} catch(e) {setError(e instanceof Error ? e.message:'Vorgang fehlgeschlagen.');} finally {setBusy(false);}
  }
  function chooseTab(value:string) {setTab(value);setOpenProspect('');setQuery('');setFilter('');setCourseContext({});setMenuOpen(false);window.scrollTo(0,0);}
  function openProviderCourses(contact:Contact,create=false,assign=false){chooseTab('Kurse');setCourseContext({providerId:contact.id.slice('provider:'.length),create,assign});setSelected(null);}
  async function login(e:FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form = new FormData(e.currentTarget);
    await perform(async()=>setSession(await api<Session>('login','','POST',{email:form.get('email'),password:form.get('password')})));
  }
  if(checking) return <div className="crm login"><p>Sponti wird geladen …</p></div>;
  if(!session) return <div className="crm login"><form onSubmit={login} className="login-card"><span className="brand">sponti<span>↗</span></span><p className="eyebrow">Dein Arbeitsplatz</p><h1>Alles an einem Ort.</h1><p>Kunden betreuen. Anbieter begleiten. Gemeinsam mehr ermöglichen.</p><label>E-Mail<input name="email" type="email" autoComplete="username" required /></label><label>Passwort<PasswordInput name="password" autoComplete="current-password" required /></label>{error && <p role="alert" className="error">{error}</p>}<button disabled={busy}>{busy?'Anmelden …':'Anmelden →'}</button></form></div>;
  const customers=contacts.filter(c=>c.kind==='customer'&&!c.archived_at), providers=contacts.filter(isApprovedProvider);
  const requests=contacts.filter(isProviderRequest);
  const pendingRequests=requests.filter(c=>c.status!=='Abgelehnt');
  const openTasks=tasks.filter(t=>!t.done);
  const due=dueProspects(prospects),untouched=prospects.filter(p=>p.stage==='Neu').length;
  const showProspect=(id:string)=>{chooseTab('Akquise');setOpenProspect(id);};
  const afterConversion=(providerId:string,existing:boolean)=>{void perform(async()=>{
    const {data,error:loadError}=await supabase.from('Kursanbieter').select('*').eq('id',providerId).single();
    if(loadError)throw new Error(loadError.message);
    await reload();const contact=mapProvider(data);
    nextNotice.current=existing?contact.company+' war mit dieser E-Mail schon erfasst. Der Interessent ist jetzt damit verknüpft.':contact.company+' ist als Kursanbieter angelegt. Nächster Schritt: Angaben prüfen und bestätigen.';
    chooseTab('Kursanbieter');setSelected(contact);
  });};
  const kind = tab==='Kursanbieter'||tab==='Anfragen'?'provider':'customer';
  const customFilterMode=false; // einfache Listen: Suche + Statusfilter
  const fieldFilters=tab==='Kursanbieter'?providerFilters:customerFilters;
  const setFieldFilters=tab==='Kursanbieter'?setProviderFilters:setCustomerFilters;
  const visible=contacts.filter(c=>(tab==='Archiv'?!!c.archived_at:tab==='Kursanbieter'?(c.kind==='provider'&&!c.archived_at):c.kind===kind&&!c.archived_at)
    && (customFilterMode?Object.entries(fieldFilters).every(([key,value])=>!value||String(c[key as keyof Contact]??'').toLocaleLowerCase('de-CH').includes(value.trim().toLocaleLowerCase('de-CH'))):(!filter||c.status===filter||c.channel===filter||(c.channel==='Beides'&&(filter==='WhatsApp'||filter==='E-Mail'))))
    && Object.values(c).join(' ').toLocaleLowerCase('de-CH').includes(query.toLocaleLowerCase('de-CH')));
  async function saveContact(e:FormEvent) {
    e.preventDefault(); if(!editor) return;
    await perform(async()=> {
      await api(editor.id?`contacts/${editor.id}`:'contacts',session!.csrf,editor.id?'PUT':'POST',editor);
      await reload();
      if(editor.kind==='provider') chooseTab('Kursanbieter');
      setEditor(null);setSelected(null);setNotice('Kontakt gespeichert.');
    });
  }
  async function approveProvider(contact:Contact) {
    if(!window.confirm(`${contact.company||contact.name} als Kursanbieter bestätigen? Das Unternehmen wird danach unter Kursanbieter geführt.`)) return;
    await perform(async()=> {
      await api(`contacts/${contact.id}/approve`,session!.csrf,'POST',{});
      await reload();setSelected(null);setEditor(null);
      setNotice(`${contact.company||contact.name} wurde bestätigt und zu den Kursanbietern verschoben.`);
    });
  }
  async function archiveContact(contact:Contact,restore=false) {
    if(!restore && !window.confirm(`${contact.company||contact.name} löschen? Der Kontakt wird ins Archiv verschoben und kann wiederhergestellt werden.`)) return;
    await perform(async()=> {
      await api(`contacts/${contact.id}${restore?'/restore':''}`,session!.csrf,restore?'POST':'DELETE',{});
      await reload();setSelected(null);setEditor(null);
      setNotice(restore?'Kontakt wiederhergestellt.':'Kontakt gelöscht und ins Archiv verschoben.');
    });
  }
  async function permanentlyDeleteContact(contact:Contact) {
    if(!contact.archived_at) {
      setError('Nur bereits archivierte Kontakte können endgültig gelöscht werden.');
      return;
    }
    const name=contact.company||contact.name;
    if(!window.confirm(`„${name}“ endgültig aus dem CRM löschen?\n\nDer Kontakt sowie zugehörige CRM-Notizen und Aufgaben werden unwiderruflich gelöscht. Ein eventuell bestehendes Kundenkonto wird damit nicht gelöscht.\n\nDiese Aktion kann nicht rückgängig gemacht werden.`))return;
    await perform(async()=> {
      await api(`contacts/${contact.id}/permanent`,session!.csrf,'DELETE',{});
      await reload();
      setSelected(null);setEditor(null);
      setNotice(`„${name}“ wurde endgültig aus dem CRM gelöscht.`);
    });
  }
  const input = (key:keyof Contact,label:string,type='text',required=false) => <label>{label}<input type={type} value={String(editor?.[key] || '')} required={required} maxLength={key==='website_url'?2048:key==='location'?300:500} onChange={e=>setEditor(v=>v?{...v,[key]:e.target.value}:v)} /></label>;
  const select = (key:keyof Contact,label:string,options:string[]) => <label>{label}<select value={String(editor?.[key]||'')} onChange={e=>setEditor(v=>v?{...v,[key]:e.target.value}:v)}>{options.map(o=><option key={o} value={o}>{o||'Keine Angabe'}</option>)}</select></label>;
  type NavItem={value:string;label:string;Icon:typeof House;count?:number;alert?:number};
  const navGroups:Array<{label:string;items:NavItem[]}>=[
    {label:'',items:[{value:'Übersicht',label:'Dashboard',Icon:House},{value:'Aufgaben',label:'Aufgaben',Icon:ListTodo,alert:openTasks.length}]},
    {label:'Kontakte',items:[{value:'Kunden',label:'Kunden',Icon:UsersRound,count:customers.length},{value:'Kursanbieter',label:'Kursanbieter',Icon:Store,count:providers.length,alert:pendingRequests.length},...(acquisitionSection?[{value:'Akquise',label:'Akquise',Icon:Target,alert:due.length}]:[]),{value:'Archiv',label:'Archiv',Icon:Archive}]},
    {label:'Kurse',items:coursesSection?[{value:'Kurse',label:'Alle Kurse',Icon:CalendarDays},{value:'Buchungen',label:'Buchungen',Icon:Ticket},...(calendarSection?[{value:'Kurskalender',label:'Kalender',Icon:CalendarRange}]:[])]:[]},
    {label:'Website',items:[...(reviewsSection?[{value:'Bewertungen',label:'Bewertungen',Icon:Star}]:[]),...(newsSection?[{value:'News-Board',label:'News',Icon:Newspaper}]:[])]},
    {label:'Auswertung',items:[...(operationsSection?[{value:'Kennzahlen',label:'Kennzahlen',Icon:ChartColumn}]:[]),...(emailLogSection?[{value:'E-Mail-Protokoll',label:'E-Mail-Protokoll',Icon:Mail}]:[])]}
  ].filter(group=>group.items.length>0);
  return <div className="crm workspace">
    <div className="crm-mobile-bar">
      <a className="brand brand-logo" href="#" aria-label="Sponti CRM – Dashboard" onClick={e=>{e.preventDefault();chooseTab('Übersicht');}}><img src="https://www.sponti-switzerland.ch/logo.png" alt="" width="32" height="32"/><span>Sponti</span></a>
      <button type="button" className="crm-menu-button" aria-expanded={menuOpen} aria-controls="crm-sidebar" onClick={()=>setMenuOpen(!menuOpen)}>{menuOpen?<X size={20} aria-hidden="true"/>:<Menu size={20} aria-hidden="true"/>}Menü</button>
    </div>
    {menuOpen&&<div className="crm-sidebar-shade" onClick={()=>setMenuOpen(false)}/>}
    <aside id="crm-sidebar" className={'sponti-crm-sidebar'+(menuOpen?' open':'')}>
      <a className="brand brand-logo" href="#" aria-label="Sponti CRM – Dashboard" onClick={e=>{e.preventDefault();chooseTab('Übersicht');}}><img src="https://www.sponti-switzerland.ch/logo.png" alt="" width="36" height="36"/><span>Sponti</span></a>
      <nav aria-label="CRM-Hauptnavigation">{navGroups.map(group=><div className="nav-group" key={group.label||'start'}>
        {group.label&&<p className="nav-heading">{group.label}</p>}
        {group.items.map(({value,label,Icon,count,alert})=><button type="button" key={value} className={tab===value?'nav-item active':'nav-item'} aria-current={tab===value?'page':undefined} onClick={()=>chooseTab(value)}>
          <Icon size={18} strokeWidth={1.8} aria-hidden="true"/><span className="nav-label">{label}</span>
          {!!count&&<span className="nav-count">{count}</span>}
          {!!alert&&<span className="nav-count nav-count-alert" title={alert+' offen'}>{alert}</span>}
        </button>)}
      </div>)}</nav>
      <div className="account">
        <small title={session.email}>{session.email}</small>
        <button className="crm-sidebar-logout" disabled={busy} onClick={()=>perform(async()=>{await api('logout',session.csrf,'POST',{});setSession(null);setContacts([]);setTasks([]);setSelected(null);setEditor(null);})}><LogOut size={16} strokeWidth={1.8} aria-hidden="true"/> Abmelden</button>
      </div>
    </aside>
    <main className={tab==='Übersicht'?'dash-main':undefined}>{tab!=='Übersicht'&&<header><h1>{tabTitles[tab]||tab}</h1><p className="workspace-description">{tabDescriptions[tab]}</p></header>}
      {error && <div role="alert" className="error">{error}</div>}{notice && <div role="status" className="notice">{notice}</div>}
      {tab==='Übersicht' && <DashboardHome people={contacts} analytics={Boolean(operationsSection)} onTab={chooseTab} onOpen={c=>setSelected(contacts.find(x=>x.id===c.id)||null)} todo={<><DeletionRequestsCRM />{(openTasks.length>0||pendingRequests.length>0||due.length>0||untouched>0)&&<div className="split">
        {(due.length>0||untouched>0)&&<section className="panel"><div className="toolbar"><h2>Heute nachfassen {due.length>0&&<span className="nav-count-alert badge">{due.length}</span>}</h2><button type="button" className="text-button" onClick={()=>chooseTab('Akquise')}>Alle anzeigen</button></div>{due.slice(0,6).map(p=><button className="contact-row" key={p.id} onClick={()=>showProspect(p.id)}><span><strong>{p.company}</strong><small>{[p.course,p.assignee||'Noch niemand zuständig','fällig am '+showDay(p.next_contact!)].filter(Boolean).join(' · ')}</small></span><span className={'status-pill '+(p.no_ads?'bad':'warn')}>{p.no_ads?'Keine Werbung':p.stage}</span></button>)}{due.length>6&&<p className="muted">und {due.length-6} weitere</p>}{due.length===0&&<p className="muted">Heute ist niemand fällig.</p>}{untouched>0&&<p className="muted">{untouched} {untouched===1?'Interessent wartet':'Interessenten warten'} noch auf den ersten Kontakt.</p>}</section>}
        {pendingRequests.length>0&&<section className="panel"><div className="toolbar"><h2>Anbieter zur Prüfung <span className="nav-count-alert badge">{pendingRequests.length}</span></h2><button type="button" className="text-button" onClick={()=>chooseTab('Kursanbieter')}>Alle anzeigen</button></div>{pendingRequests.slice(0,4).map(c=><button className="contact-row" key={c.id} onClick={()=>setSelected(c)}><span><strong>{c.company||c.name}</strong><small>{c.name} · {c.interest||'Keine Kategorie'}</small></span><span className={'status-pill '+(c.status==='Neu'?'warn':'neutral')}>{c.status}</span></button>)}</section>}
        {openTasks.length>0&&<section className="panel"><div className="toolbar"><h2>Offene Aufgaben <span className="nav-count-alert badge">{openTasks.length}</span></h2><button type="button" className="text-button" onClick={()=>chooseTab('Aufgaben')}>Alle anzeigen</button></div>{openTasks.slice(0,4).map(t=><button className="contact-row" key={t.id} onClick={()=>chooseTab('Aufgaben')}><span><strong>{t.title}</strong><small>{t.contact_name||'Allgemein'} · fällig am {date(t.due_date)}</small></span>{t.due_date<new Date().toLocaleDateString('en-CA')&&<span className="status-pill bad">Überfällig</span>}</button>)}</section>}
      </div>}</>}><WaitlistCRM/></DashboardHome>}
      {(tab==='Kunden'||tab==='Kursanbieter'||tab==='Anfragen'||tab==='Archiv') && (()=>{
        const base=contacts.filter(c=>tab==='Archiv'?!!c.archived_at:tab==='Kursanbieter'?(c.kind==='provider'&&!c.archived_at):c.kind===kind&&!c.archived_at);
        const chips=tab==='Archiv'?[]:(tab==='Anfragen'?statuses.provider:statuses[kind]).filter(s=>base.some(c=>c.status===s));
        const title=(c:Contact)=>c.kind==='provider'?(c.company||c.name||c.email):(c.name||c.email);
        const initials=(c:Contact)=>title(c).split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase()||'?';
        const rows=[...visible].sort((a,b)=>sortMode==='name'?title(a).localeCompare(title(b),'de-CH'):String(b.created_at||'').localeCompare(String(a.created_at||'')));
        return <section className="panel crm-simple-list">
          <div className="crm-list-bar">
            <input type="search" aria-label="Kontakte suchen" placeholder={kind==='customer'&&tab!=='Archiv'?'Name, E-Mail oder Telefon suchen …':'Unternehmen, Name, Ort oder E-Mail suchen …'} value={query} onChange={e=>setQuery(e.target.value)} />
            <select aria-label="Sortierung" value={sortMode} onChange={e=>setSortMode(e.target.value==='name'?'name':'new')}><option value="new">Neueste zuerst</option><option value="name">Name A–Z</option></select>
            {tab!=='Archiv'&&<button onClick={()=>setEditor(blank(kind))}>+ {kind==='customer'?'Kunde':'Anbieter'}</button>}
          </div>
          {chips.length>0&&<div className="crm-chips" role="group" aria-label="Nach Status filtern">
            <button type="button" aria-pressed={!filter} onClick={()=>setFilter('')}>Alle<span>{base.length}</span></button>
            {chips.map(s=><button type="button" key={s} aria-pressed={filter===s} onClick={()=>setFilter(filter===s?'':s)}>{s}<span>{base.filter(c=>c.status===s).length}</span></button>)}
          </div>}
          {rows.length>0&&<ul className="crm-contact-list">{rows.map(c=><li key={c.id}>
            <button type="button" className="crm-contact-main" onClick={()=>setSelected(c)}>
              <span className={'crm-avatar '+c.kind} aria-hidden="true">{initials(c)}</span>
              <span className="crm-contact-text"><strong>{title(c)}</strong><small>{c.kind==='provider'?[c.company?c.name:'',c.email].filter(Boolean).join(' · '):[c.email,c.phone].filter(Boolean).join(' · ')}</small></span>
              <span className="crm-contact-meta">{c.kind==='provider'?(c.location||'Ort fehlt'):(c.interest||c.channel||'–')}<small>{c.created_at?'seit '+dateOnly(c.created_at):''}</small></span>
              <span className="crm-contact-status"><span className={'status-pill '+(['Partner','Live','Aktiv'].includes(c.status)?'ok':c.status==='Neu'?'warn':'neutral')}>{c.status}</span>{c.hidden_at&&<span className="status-pill warn">Versteckt</span>}{c.kind==='provider'&&isApprovedProvider(c)&&<small className={'crm-stripe '+stripeState(c).tone}>Stripe: {stripeState(c).label}</small>}</span>
            </button>
            {(c.archived_at||isProviderRequest(c))&&<div className="crm-contact-actions">{c.archived_at?<><button className="secondary" disabled={busy} onClick={()=>archiveContact(c,true)}>Wiederherstellen</button><button className="danger" disabled={busy} onClick={()=>permanentlyDeleteContact(c)}>Endgültig löschen</button></>:<button disabled={busy} onClick={()=>approveProvider(c)}>Bestätigen</button>}</div>}
          </li>)}</ul>}
          {rows.length===0&&<div className="empty"><h2>{tab==='Archiv'?'Dein Archiv ist leer':'Keine passenden Kontakte'}</h2><p>{tab==='Archiv'?'Archivierte Kontakte erscheinen hier.':'Passe die Suche oder den Statusfilter an.'}</p></div>}
          <p className="muted crm-list-count">{rows.length} von {base.length} {kind==='customer'&&tab!=='Archiv'?'Kunden':tab==='Archiv'?'Kontakten':'Anbietern'} · Zum Öffnen auf eine Zeile klicken</p>
        </section>;
      })()}
      {tab==='Kurse'&&(typeof coursesSection==='function'?coursesSection(courseContext):coursesSection)}
      {tab==='Buchungen'&&(typeof coursesSection==='function'?coursesSection({view:'bookings'}):coursesSection)}
      {tab==='Akquise'&&acquisitionSection?.({openId:openProspect,onChanged:()=>void loadProspects(),onConverted:afterConversion})}{tab==='Kennzahlen'&&operationsSection}{tab==='E-Mail-Protokoll'&&emailLogSection}{tab==='Kurskalender'&&calendarSection}{tab==='Bewertungen'&&reviewsSection}{tab==='News-Board'&&newsSection}{tab==='Startseiten-Kurs'&&featuredCourseSection}
      {tab==='Aufgaben'&&<section className="panel"><div className="toolbar end"><button onClick={()=>setTaskForm(true)}>+ Aufgabe</button></div>{tasks.length===0&&<p className="empty">Noch keine Aufgaben.</p>}{tasks.map(t=><div className={`task ${t.done?'completed':''}`} key={t.id}><label className="task-check"><input type="checkbox" checked={!!t.done} disabled={busy} onChange={()=>perform(async()=>{await api(`tasks/${t.id}`,session.csrf,'PUT',{done:!t.done});await reload();})}/><span><strong>{t.title}</strong><small>{t.contact_name||'Allgemein'} · fällig am {date(t.due_date)}</small></span></label>{!t.done&&t.due_date<new Date().toLocaleDateString('en-CA')&&<span className="status-pill bad">Überfällig</span>}</div>)}</section>}
      {(tab==='Datenübernahme'||tab==='Datenexport')&&<section className="panel import">{allowImport&&<><h2>Bestehende Kontakte übernehmen</h2><p>Exportiere die Tabelle „Kunden - Users“ oder „Kursanbieter“ aus Supabase als CSV. Vorhandene E-Mail-Adressen werden innerhalb desselben Kontakttyps übersprungen.</p><label>Kontakttyp<select value={importKind} onChange={e=>setImportKind(e.target.value as Contact['kind'])}><option value="customer">Kunden</option><option value="provider">Kursanbieter</option></select></label><label className="file-label">CSV auswählen<input type="file" accept=".csv,text/csv" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file) perform(async()=>{if(file.size>1500000) throw new Error('Die Datei darf höchstens 1,5 MB gross sein.');const csv=await file.text();const result=await api<{added:number;skipped:number}>('import',session.csrf,'POST',{kind:importKind,csv});await reload();setNotice(`${result.added} Kontakte übernommen, ${result.skipped} bereits vorhanden.`);});}}/></label><p className="muted">Alle Zeilen werden geprüft. Bei ungültigen Angaben wird der Import vollständig abgebrochen.</p><hr/></>}<h2>Daten exportieren</h2><p>Der JSON-Export enthält Kontakte, Notizen und Aufgaben. Bewahre die Datei sicher auf.</p><button className="secondary" disabled={busy} onClick={()=>perform(async()=>download(await api('export'),`sponti-crm-${new Date().toISOString().slice(0,10)}.json`))}>Daten herunterladen</button></section>}
    </main>
    {selected&&!editor&&<div className="overlay overlay-side" onClick={()=>setSelected(null)}><section role="dialog" aria-modal="true" aria-labelledby="contact-title" className="dialog" onClick={e=>e.stopPropagation()}><button className="close" aria-label="Schliessen" onClick={()=>setSelected(null)}>×</button><div className="detail-head"><span className={'crm-avatar '+selected.kind} aria-hidden="true">{(selected.company||selected.name||'?').split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase()}</span><div><h2 id="contact-title">{selected.company||selected.name}</h2><p className="detail-contact-person">{selected.kind==='customer'?'Kunde':'Kursanbieter'}{selected.location?' · '+selected.location:''}{selected.created_at?' · seit '+date(selected.created_at):''}</p></div></div>
<nav className="detail-tabs" aria-label="Kontaktbereiche">{[
 ['overview','Übersicht'],['profile',selected.kind==='customer'?'Profil & Interessen':'Anbieterprofil'],
 ...(selected.kind==='provider'&&coursesSection?[['courses','Kurse']]:[]),
 ['internal','Notizen & E-Mail']
].map(([key,label])=><button type="button" key={key} className={detailTab===key?'active':''} aria-pressed={detailTab===key} onClick={()=>setDetailTab(key)}>{label}</button>)}</nav>
<div hidden={detailTab!=='overview'} className="detail-section">{renderOverview(selected)}</div>
<div hidden={detailTab!=='courses'} className="detail-section">{selected.kind==='provider'&&coursesSection&&<section className="provider-courses"><h3>Zugeordnete Kurse</h3>{providerCoursesError?<p className="error" role="alert">{providerCoursesError}</p>:providerCoursesLoading?<p role="status">Kurse werden geladen …</p>:providerCourses.length===0?<p className="muted">Diesem Anbieter sind noch keine Kurse zugeordnet.</p>:<ul>{providerCourses.map(c=><li key={c.id}><strong>{c.title}</strong><small>{date(c.starts_at)} · {c.venue} · {c.status==='draft'?'Entwurf':'Veröffentlicht'}</small></li>)}</ul>}<div className="row-actions"><button className="secondary" onClick={()=>openProviderCourses(selected)}>Kurse verwalten</button>{isApprovedProvider(selected)&&<><button onClick={()=>openProviderCourses(selected,true)}>+ Kurs hinzufügen</button><button className="secondary" onClick={()=>openProviderCourses(selected,false,true)}>Bestehenden Kurs zuordnen</button></>}</div>{!isApprovedProvider(selected)&&<p className="muted">Bestätige zuerst den Anbieter, um ihm neue Kurse zuzuordnen.</p>}</section>}</div><div hidden={detailTab!=='profile'} className="detail-section"><p className="detail-intro">Hier bearbeitest du die Angaben des verknüpften Profils. Speichere Änderungen, bevor du den Kontakt schliesst.</p><CRMProfileEditor key={selected.id} contactId={selected.id} kind={selected.kind} onSaved={reload}/></div><div hidden={detailTab!=='overview'} className="detail-actions">{selected.archived_at?<div className="row-actions"><button className="secondary" disabled={busy} onClick={()=>archiveContact(selected,true)}>Wiederherstellen</button><button className="danger" disabled={busy} onClick={()=>permanentlyDeleteContact(selected)}>Endgültig löschen</button></div>:<div className="row-actions">{isProviderRequest(selected)&&<button disabled={busy} onClick={()=>approveProvider(selected)}>Als Kursanbieter bestätigen</button>}{isApprovedProvider(selected)&&<button disabled={busy} onClick={()=>perform(async()=>{await api(`contacts/${selected.id}/invite`,session!.csrf,'POST',{});setNotice(`Zugangslink an ${selected.email} wurde zum Versand angenommen.`);})}>Anbieter-Zugang senden</button>}<button className="secondary" onClick={()=>setEditor({...selected})}>Kontakt bearbeiten</button><button className="danger" disabled={busy} onClick={()=>archiveContact(selected)}>Kontakt löschen</button></div>}</div><div hidden={detailTab!=='internal'} className="detail-section"><p className="detail-intro">Interne Notizen bleiben im CRM. Eine E-Mail wird erst über den Button «E-Mail senden» verschickt.</p>{request!==serverApi&&!selected.archived_at&&selected.email&&<section><h3>E-Mail an diesen Kontakt</h3><p>Empfänger: {selected.email}</p>{selected.kind==='provider'&&<button type="button" className="secondary" disabled={busy} onClick={()=>setEmailDraft({subject:'Aktualisierte AGB von Sponti – gültig ab 29. Januar 2027',message:'Guten Tag\n\nWir haben unsere Allgemeinen Geschäftsbedingungen (AGB) angepasst. Die Fassung vom 29. Dezember 2026 findest du unter https://www.sponti-switzerland.ch/agb#anbieter.\n\nFür dich als bereits registrierten Kursanbieter gelten die Änderungen ab dem 29. Januar 2027:\n\n• Standard-Tarif (Ziffer 7.5): Wir können die zwei Gratismonate nach eigenem Ermessen verlängern, so oft und so lange wir möchten. Das Ende kündigen wir dir mindestens 14 Tage im Voraus an. Danach ist der Standard-Tarif von CHF 15 pro Monat freiwillig. Mit ihm bewerben wir deine Angebote zusätzlich. Ohne ihn zahlst du keine Monatsgebühr, und deine Kurse bleiben sichtbar und buchbar.\n• Zahlungsverzug (Ziffer 7.6): Ist die Monatsgebühr offen, setzen wir nur die zusätzliche Werbung aus. Deine Kurse bleiben sichtbar und buchbar.\n• Bewertungen (Ziffer 5.3): Neu können alle einen Kurs bewerten, die ihn besucht haben. Wer über Sponti gebucht hat, ist mit «Über Sponti gebucht» markiert. Wir prüfen jede Bewertung vor der Veröffentlichung.\n\nDie Provision pro Buchung ändert sich nicht. Du musst nichts unternehmen. Bist du mit der neuen Fassung nicht einverstanden, kannst du uns bis zum 29. Januar 2027 widersprechen (Ziffer 11.1).\n\nBei Fragen melde dich jederzeit per Antwort auf diese E-Mail.\n\nFreundliche Grüsse\nLuca Tresch\nSponti Switzerland',request_id:crypto.randomUUID()})}>Über aktualisierte AGB informieren</button>}{!emailDraft?<button className="secondary" disabled={busy} onClick={()=>setEmailDraft({subject:'',message:'',request_id:crypto.randomUUID()})}>E-Mail schreiben</button>:<form onSubmit={e=>{e.preventDefault();if(busy)return;perform(async()=>{await api('email',session!.csrf,'POST',{to:selected.email,...emailDraft});setEmailDraft(null);setNotice(`E-Mail an ${selected.email} wurde zum Versand angenommen.`);});}}><label>Betreff<input required maxLength={180} disabled={busy} value={emailDraft.subject} onChange={e=>setEmailDraft({...emailDraft,subject:e.target.value,request_id:crypto.randomUUID()})}/></label><label>Nachricht<textarea required maxLength={10000} rows={6} disabled={busy} value={emailDraft.message} onChange={e=>setEmailDraft({...emailDraft,message:e.target.value,request_id:crypto.randomUUID()})}/></label><p className="muted">Persönliche Nachricht an den angezeigten Kontakt. Antworten gehen an info@sponti-switzerland.ch.</p><div className="row-actions"><button disabled={busy}>{busy?'Wird gesendet …':'E-Mail senden'}</button><button type="button" className="secondary" disabled={busy} onClick={()=>setEmailDraft(null)}>Abbrechen</button></div></form>}</section>}{error&&<p role="alert" className="error">{error}</p>}{notice&&<p role="status" className="notice">{notice}</p>}<h3>Notizen</h3><form onSubmit={e=>{e.preventDefault();perform(async()=>{await api(`contacts/${selected.id}/notes`,session.csrf,'POST',{body:noteBody});setNotes(await api(`contacts/${selected.id}/notes`));setNoteBody('');});}}><label>Neue Notiz<textarea value={noteBody} onChange={e=>setNoteBody(e.target.value)} required maxLength={4000}/></label><button disabled={busy}>Notiz speichern</button></form>{notes.map(n=><article className="note" key={n.id}><p>{n.body}</p><small>{n.author} · {date(n.created_at)}</small></article>)}</div></section></div>}
    {editor&&<div className="overlay"><form role="dialog" aria-modal="true" aria-labelledby="editor-title" className="dialog" onSubmit={saveContact}><button type="button" className="close" aria-label="Schliessen" onClick={()=>setEditor(null)}>×</button><h2 id="editor-title">{editor.id?'Kontakt bearbeiten':'Neuer Kontakt'}</h2><div className="form-grid">{input('name','Name / Kontaktperson','text',true)}{editor.kind==='provider'&&input('company','Unternehmen','text',true)}{editor.kind==='provider'&&coursesSection&&input('location','Standort / Adresse')}{input('email','E-Mail','email',true)}{input('phone',editor.kind==='provider'?'Telefonnummer (optional)':'Telefon','tel')}{editor.kind==='provider'?select('interest','Kategorie',['',...new Set([...categories,...(editor.interest?[editor.interest]:[])])]):input('interest','Interessen')}{editor.kind==='provider'?!editor.id&&select('status','Status',statuses.provider.filter(s=>s!=='Partner')):select('status','Status',statuses.customer)}{editor.kind==='customer'?select('channel','Gewünschter Kontaktkanal',['','WhatsApp','E-Mail','Beides']):select('offer_type','Kursangebot',['','Einzelne Kurse','Mehrere Kurse','Beides'])}</div><label>Nachricht<textarea value={editor.message} maxLength={4000} onChange={e=>setEditor({...editor,message:e.target.value})}/></label>{error&&<p className="error" role="alert">{error}</p>}<button disabled={busy}>{busy?'Speichern …':'Kontakt speichern'}</button></form></div>}
    {taskForm&&<div className="overlay"><form role="dialog" aria-modal="true" aria-labelledby="task-title" className="dialog" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);perform(async()=>{await api('tasks',session.csrf,'POST',{title:f.get('title'),due_date:f.get('due_date'),contact_id:f.get('contact_id')});await reload();setTaskForm(false);setNotice('Aufgabe gespeichert.');});}}><button type="button" className="close" aria-label="Schliessen" onClick={()=>setTaskForm(false)}>×</button><h2 id="task-title">Neue Aufgabe</h2><label>Was steht an?<input name="title" required maxLength={500}/></label><label>Fällig am<input name="due_date" type="date" required/></label><label>Kontakt<select name="contact_id"><option value="">Allgemeine Aufgabe</option>{contacts.filter(c=>!c.archived_at).map(c=><option key={c.id} value={c.id}>{c.company||c.name} · {c.email}</option>)}</select></label>{error&&<p role="alert" className="error">{error}</p>}<button disabled={busy}>Aufgabe speichern</button></form></div>}
  </div>;
}

