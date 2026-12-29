import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.117.2";
import {addMonth,billingFields,coveredUntil,currentCard,isCancelling,isEnded,portalChange} from "./state.ts";
// Standard-Tarif (CHF 15/Monat) über Stripe Billing.
// Standard: monatliche Rechnung per E-Mail (zahlbar in 10 Tagen). Optional: Karte hinterlegen → automatische Abbuchung.
// Anbieter und CRM: start (Abo anlegen, beginnt nach der Gratisphase), card (Checkout zum Hinterlegen einer Karte), card_remove.
//                   status (Stand von Stripe holen, auch Änderungen aus dem Kundenportal).
// Nur Anbieter: portal (Stripe-Kundenportal: Abo, Rechnungen, Zahlungsmittel, Kündigung).
// Nur CRM: gift_month (nächste Rechnung einen Monat später), pause, resume,
//          end (auf Ende der laufenden Periode, AGB 7.7), undo_end.
const ORIGINS=new Set(["https://sponti-switzerland.ch","https://www.sponti-switzerland.ch","https://maehtrissi.github.io","http://localhost:5173"]);
const SITE="https://www.sponti-switzerland.ch";
const PRICE_KEY="sponti_standard_chf15_monthly";
const PROVIDER_ACTIONS=["start","card","card_remove","status","portal"];
const STAFF_ACTIONS=["gift_month","pause","resume","end","undo_end"];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cors=(o:string)=>({"access-control-allow-origin":ORIGINS.has(o)?o:SITE,"access-control-allow-headers":"authorization,apikey,content-type,x-client-info","access-control-allow-methods":"POST, OPTIONS","vary":"Origin"});
const respond=(d:unknown,s=200,o="")=>new Response(JSON.stringify(d),{status:s,headers:{...cors(o),"content-type":"application/json","cache-control":"no-store"}});
async function stripe(key:string,path:string,form?:URLSearchParams,idem?:string){
 const h:Record<string,string>={authorization:"Bearer "+key};
 if(form)h["content-type"]="application/x-www-form-urlencoded";
 if(idem)h["idempotency-key"]=idem;
 const r=await fetch("https://api.stripe.com/v1/"+path,{method:form?"POST":"GET",headers:h,body:form?.toString(),signal:AbortSignal.timeout(15000)});
 const d=await r.json().catch(()=>({}));
 if(!r.ok)throw new Error("Stripe "+r.status+" "+String(d?.error?.code||d?.error?.message||"error").slice(0,120));
 return d;
}
// Einstellungen des Kundenportals. Sie entstehen beim ersten Aufruf über die API, im Stripe-Dashboard ist nichts nötig.
// Nur ein Tarif, deshalb kein Wechsel. Kündigen auf das Ende der bezahlten Periode (AGB 7.7).
const PORTAL_VERSION="sponti_anbieter_v1";
async function portalConfiguration(key:string):Promise<string>{
 const list=await stripe(key,"billing_portal/configurations?active=true&limit=100");
 // deno-lint-ignore no-explicit-any
 const found=list?.data?.find((c:any)=>c.metadata?.sponti===PORTAL_VERSION);
 if(found)return found.id;
 const c=await stripe(key,"billing_portal/configurations",new URLSearchParams({
  "metadata[sponti]":PORTAL_VERSION,
  "business_profile[headline]":"Dein Standard-Tarif bei Sponti",
  "business_profile[privacy_policy_url]":SITE+"/datenschutz",
  "business_profile[terms_of_service_url]":SITE+"/agb",
  default_return_url:SITE+"/anbieter.html",
  "features[invoice_history][enabled]":"true",
  "features[payment_method_update][enabled]":"true",
  "features[customer_update][enabled]":"true",
  "features[customer_update][allowed_updates][0]":"address",
  "features[subscription_cancel][enabled]":"true",
  "features[subscription_cancel][mode]":"at_period_end",
  "features[subscription_update][enabled]":"false",
 }),"sponti-billing-portal-"+PORTAL_VERSION);
 return c.id;
}
Deno.serve(async req=>{
 const origin=req.headers.get("origin")||"";
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors(origin)});
 if(req.method!=="POST")return respond({error:"Method not allowed"},405,origin);
 if(origin&&!ORIGINS.has(origin))return respond({error:"Forbidden origin"},403,origin);
 const key=Deno.env.get("STRIPE_SECRET_KEY")||"";
 if(!/^sk_(live|test)_/.test(key))return respond({error:"Stripe ist nicht konfiguriert."},503,origin);
 const bearer=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"").trim();
 if(!bearer)return respond({error:"Anmeldung erforderlich"},401,origin);
 const url=Deno.env.get("SUPABASE_URL")!;
 const db=createClient(url,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error:userError}=await db.auth.getUser(bearer);
 if(userError||!user)return respond({error:"Anmeldung ungültig"},401,origin);
 const body=await req.json().catch(()=>({}));
 const action=body?.action;
 const staffAction=STAFF_ACTIONS.includes(action);
 if(!staffAction&&!PROVIDER_ACTIONS.includes(action))return respond({error:"Ungültige Aktion"},400,origin);
 // Wer darf für welchen Anbieter handeln?
 let providerId="";
 if(typeof body.provider_id==="string"&&uuid.test(body.provider_id)){
  if(action==="portal")return respond({error:"Das Kundenportal öffnet nur der Anbieter selbst."},403,origin);
  const asUser=createClient(url,Deno.env.get("SUPABASE_ANON_KEY")!,{global:{headers:{authorization:"Bearer "+bearer}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:isEmployee}=await asUser.rpc("crm_is_employee");
  if(isEmployee!==true)return respond({error:"Nicht berechtigt"},403,origin);
  providerId=body.provider_id;
 }else{
  if(staffAction)return respond({error:"Nicht berechtigt"},403,origin);
  const {data:acc}=await db.schema("private").from("provider_accounts").select("provider_id").eq("user_id",user.id).order("provider_id").limit(1).maybeSingle();
  if(!acc?.provider_id)return respond({error:"Kein Anbieterkonto gefunden"},403,origin);
  providerId=acc.provider_id;
 }
 const {data:p,error:pErr}=await db.from("Kursanbieter").select("id,company,contact,email,crm_status,live_at,free_phase_ends_at,tariff_accepted_at,archived_at,stripe_customer_id,billing_subscription_id,billing_card_on_file,billing_status,billing_paused_at").eq("id",providerId).maybeSingle();
 if(pErr||!p)return respond({error:"Anbieter nicht gefunden"},404,origin);
 const save=async(fields:Record<string,unknown>)=>{const {error}=await db.from("Kursanbieter").update({...fields,billing_updated_at:new Date().toISOString()}).eq("id",p.id);if(error)throw new Error("DB "+error.message);};
 // Schreibt den aktuellen Stand von Stripe an den Anbieter. Stripe ist massgebend, auch wenn dort von Hand etwas geändert wurde.
 // deno-lint-ignore no-explicit-any
 const store=async(sub:any)=>{
  const inv=await stripe(key,"invoices?limit=20&subscription="+encodeURIComponent(sub.id));
  const fields=billingFields(sub,inv?.data||[],p);
  await save(fields);
  return fields;
 };
 try{
  if(action==="portal"){
   if(!p.stripe_customer_id)return respond({error:"Es gibt noch kein Abo."},409,origin);
   if(p.billing_subscription_id){
    const path="subscriptions/"+encodeURIComponent(p.billing_subscription_id);
    const sub=await stripe(key,path+"?expand[]=customer");
    if(!isEnded(sub))await stripe(key,path,new URLSearchParams({"metadata[sponti_portal_pm]":currentCard(sub,sub.customer)||"none"}));
   }
   const session=await stripe(key,"billing_portal/sessions",new URLSearchParams({customer:p.stripe_customer_id,configuration:await portalConfiguration(key),return_url:SITE+"/anbieter.html?portal=zurueck",locale:"de"}));
   if(!session.url)throw new Error("Keine Portal-URL");
   return respond({url:session.url},200,origin);
  }
  if(staffAction||action==="status"){
   if(!p.billing_subscription_id)return respond({error:"Für diesen Anbieter läuft kein Abo."},409,origin);
   const path="subscriptions/"+encodeURIComponent(p.billing_subscription_id);
   let sub=await stripe(key,path+"?expand[]=customer");
   const change=portalChange(sub,sub.customer);
   if(change)sub=await stripe(key,path,new URLSearchParams(change));
   if(action==="status"||isEnded(sub)){
    const fields=await store(sub);
    return action==="status"?respond({ok:true,...fields},200,origin):respond({error:"Das Abo ist bei Stripe bereits beendet."},409,origin);
   }
   const cancelling=isCancelling(sub),paused=Boolean(sub.pause_collection);
   if(action==="gift_month"){
    if(cancelling)return respond({error:"Das Abo ist gekündigt. Bitte zuerst die Kündigung zurücknehmen."},409,origin);
    if(paused)return respond({error:"Das Abo ist pausiert. Bitte zuerst fortsetzen."},409,origin);
    const from=coveredUntil(sub);
    if(!from)throw new Error("Periodenende fehlt");
    // Die CRM-Ansicht schickt das Datum mit, das sie anzeigt: ein Doppelklick verschenkt so keine zwei Monate.
    if(body.from&&Math.floor(Date.parse(String(body.from))/1000)!==from){await store(sub);return respond({error:"Der Stand hat sich inzwischen geändert. Bitte das neue Datum prüfen."},409,origin);}
    sub=await stripe(key,path,new URLSearchParams({trial_end:String(addMonth(from)),proration_behavior:"none"}),"sponti-billing-gift-"+sub.id+"-"+from);
   }else if(action==="pause"){
    if(cancelling)return respond({error:"Das Abo ist gekündigt und muss nicht pausiert werden."},409,origin);
    if(!paused)sub=await stripe(key,path,new URLSearchParams({"pause_collection[behavior]":"void"}));
   }else if(action==="resume"){
    if(paused)sub=await stripe(key,path,new URLSearchParams({pause_collection:""}));
   }else if(action==="end"){
    if(!cancelling)sub=await stripe(key,path,new URLSearchParams({cancel_at_period_end:"true"}));
   }else if(cancelling){
    sub=await stripe(key,path,new URLSearchParams(sub.cancel_at_period_end?{cancel_at_period_end:"false"}:{cancel_at:""}));
   }
   return respond({ok:true,...await store(sub)},200,origin);
  }
  if(p.archived_at)return respond({error:"Anbieter nicht gefunden"},404,origin);
  if(!p.tariff_accepted_at)return respond({error:"Es liegt noch keine Zustimmung zum Standard-Tarif vor."},409,origin);
  if(p.crm_status!=="Live"||!p.live_at)return respond({error:"Der Standard-Tarif gilt erst nach dem Livegang."},409,origin);
  // 1) Kunde und Abo sicherstellen
  let customer=p.stripe_customer_id||"";
  if(!customer){
   const f=new URLSearchParams({email:String(p.email||""),name:String(p.company||p.contact||"Sponti-Anbieter"),"preferred_locales[0]":"de-CH","metadata[sponti_provider_id]":p.id,description:"Sponti-Kursanbieter (Standard-Tarif)"});
   const c=await stripe(key,"customers",f,"sponti-billing-customer-"+p.id);
   customer=c.id;
   await save({stripe_customer_id:customer});
  }
  let sub=p.billing_subscription_id||"";
  if(!sub){
   const list=await stripe(key,"prices?active=true&lookup_keys[]="+PRICE_KEY);
   let price=list?.data?.[0]?.id;
   if(!price){
    const pr=await stripe(key,"prices",new URLSearchParams({currency:"chf",unit_amount:"1500","recurring[interval]":"month","product_data[name]":"Sponti Standard-Tarif",lookup_key:PRICE_KEY,nickname:"Standard-Tarif CHF 15/Monat"}),"sponti-billing-price-v1");
    price=pr.id;
   }
   // Ende der Gratisphase: im CRM festgelegt (free_phase_ends_at), sonst 2 Monate nach dem Livegang.
   const freeUntil=new Date(p.free_phase_ends_at||p.live_at);if(!p.free_phase_ends_at)freeUntil.setMonth(freeUntil.getMonth()+2);
   const f=new URLSearchParams({customer,"items[0][price]":price,collection_method:"send_invoice",days_until_due:"10",description:"Sponti Standard-Tarif (CHF 15 pro Monat, zusätzlich zur Provision pro Buchung)","metadata[sponti_provider_id]":p.id,proration_behavior:"none"});
   if(freeUntil.getTime()>Date.now()+3600000)f.set("trial_end",String(Math.floor(freeUntil.getTime()/1000)));
   // Der Zeitpunkt der Zustimmung gehört zum Schlüssel: nach Ende und neuer Zustimmung entsteht wirklich ein neues Abo.
   const s=await stripe(key,"subscriptions",f,"sponti-billing-sub-"+p.id+"-"+Date.parse(p.tariff_accepted_at));
   sub=s.id;
   await save({billing_subscription_id:sub,billing_status:s.status==="trialing"?"scheduled":"invoice",billing_next_at:coveredUntil(s)?new Date(coveredUntil(s)*1000).toISOString():null,billing_paused_at:null,billing_cancel_at:null});
  }
  if(action==="start")return respond({ok:true,subscription:true},200,origin);
  if(action==="card"){
   const f=new URLSearchParams({mode:"setup",customer,currency:"chf","payment_method_types[0]":"card",success_url:SITE+"/anbieter.html?karte=gespeichert",cancel_url:SITE+"/anbieter.html?karte=abgebrochen","metadata[sponti_billing_provider]":p.id,"setup_intent_data[metadata][sponti_billing_provider]":p.id,locale:"de"});
   const cs=await stripe(key,"checkout/sessions",f);
   if(!cs.url)throw new Error("Keine Checkout-URL");
   return respond({url:cs.url},200,origin);
  }
  // card_remove: zurück zur Rechnung
  await stripe(key,"subscriptions/"+encodeURIComponent(sub),new URLSearchParams({collection_method:"send_invoice",days_until_due:"10",default_payment_method:""}));
  await stripe(key,"customers/"+encodeURIComponent(customer),new URLSearchParams({"invoice_settings[default_payment_method]":""}));
  await save({billing_card_on_file:false});
  return respond({ok:true},200,origin);
 }catch(e){
  console.error("Billing",action,e instanceof Error?e.message:"unknown");
  return respond({error:staffAction?"Stripe hat die Anfrage nicht angenommen. Bitte später nochmals versuchen.":"Die Abrechnung konnte gerade nicht eingerichtet werden. Bitte später erneut versuchen."},502,origin);
 }
});
