// Reine Logik zum Standard-Tarif: übersetzt den Stand bei Stripe in die Felder am Kursanbieter.
// deno-lint-ignore-file no-explicit-any
export type BillingFields={billing_status:string;billing_card_on_file:boolean;billing_paused_at:string|null;billing_cancel_at:string|null;billing_next_at:string|null;billing_subscription_id?:null};
const iso=(s?:number|null)=>s?new Date(s*1000).toISOString():null;
// Neuere Stripe-Versionen führen die Periode an der Position statt am Abo.
export const periodEnd=(sub:any):number=>Number(sub?.current_period_end||sub?.items?.data?.[0]?.current_period_end||0);
export const isEnded=(sub:any)=>sub?.status==="canceled"||sub?.status==="incomplete_expired";
export const isCancelling=(sub:any)=>Boolean(sub?.cancel_at_period_end||sub?.cancel_at);
// Bis hierhin ist bezahlt oder gratis. Danach käme die nächste Rechnung.
export const coveredUntil=(sub:any):number=>sub?.status==="trialing"&&sub?.trial_end?Number(sub.trial_end):periodEnd(sub);
// Gleicher Tag im Folgemonat, am Monatsende gekürzt (31.1. → 28.2.).
export function addMonth(seconds:number):number{
 const d=new Date(seconds*1000),day=d.getUTCDate();
 d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+1);
 d.setUTCDate(Math.min(day,new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate()));
 return Math.floor(d.getTime()/1000);
}
export function billingFields(sub:any,invoices:any[],before:{billing_status?:string|null;billing_paused_at?:string|null},now=Date.now()):BillingFields{
 if(isEnded(sub))return {billing_status:"cancelled",billing_card_on_file:false,billing_paused_at:null,billing_cancel_at:null,billing_next_at:null,billing_subscription_id:null};
 const due=invoices.filter(i=>Number(i.amount_due||0)>0);
 const open=due.filter(i=>i.status==="open");
 const latest=[...due].sort((a,b)=>Number(b.created||0)-Number(a.created||0))[0];
 let status:string;
 if(open.length){
  // Eine gescheiterte Kartenzahlung bleibt sichtbar, bis die Rechnung bezahlt ist (der Webhook stellt auf Rechnung um).
  if(before.billing_status==="payment_failed"||open.some(i=>i.collection_method==="charge_automatically"&&i.attempted))status="payment_failed";
  else status=open.some(i=>i.due_date&&i.due_date*1000<now)?"overdue":"open";
 }else if(latest?.status==="paid")status="paid";
 else status=sub.status==="trialing"?"scheduled":"invoice";
 const paused=Boolean(sub.pause_collection),cancelling=isCancelling(sub);
 return {
  billing_status:status,
  billing_card_on_file:sub.collection_method==="charge_automatically",
  billing_paused_at:paused?before.billing_paused_at||new Date(now).toISOString():null,
  billing_cancel_at:cancelling?iso(sub.cancel_at||coveredUntil(sub)):null,
  billing_next_at:paused||cancelling?null:iso(coveredUntil(sub)),
 };
}
// Zahlungsmittel aus dem Kundenportal übernehmen. Vor dem Wechsel ins Portal merkt sich das Abo das bisherige
// Zahlungsmittel (metadata.sponti_portal_pm). Danach gilt: ein neues wird künftig automatisch belastet (AGB 7.5),
// ohne Zahlungsmittel kommt wieder eine Rechnung. null = nichts zu ändern.
const pmId=(v:any):string=>typeof v==="string"?v:v?.id||"";
export const currentCard=(sub:any,customer:any):string=>pmId(sub?.default_payment_method)||pmId(customer?.invoice_settings?.default_payment_method);
export function portalChange(sub:any,customer:any):Record<string,string>|null{
 if(isEnded(sub))return null;
 const own=pmId(sub.default_payment_method),general=pmId(customer?.invoice_settings?.default_payment_method),before=sub.metadata?.sponti_portal_pm;
 const done:Record<string,string>=before?{"metadata[sponti_portal_pm]":""}:{};
 if(!own&&!general)return sub.collection_method==="charge_automatically"?{...done,collection_method:"send_invoice",days_until_due:"10"}:before?done:null;
 if(!before)return null;
 const fresh=[own,general].find(id=>id&&id!==before);
 return fresh?{...done,collection_method:"charge_automatically",default_payment_method:fresh}:done;
}
