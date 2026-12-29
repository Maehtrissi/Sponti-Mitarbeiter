// Stand des Standard-Tarifs (CHF 15 pro Monat) eines Anbieters, so wie ihn das CRM anzeigt.
export type BillingRow={tariff_accepted_at?:string|null;billing_active?:boolean|null;billing_status?:string|null;billing_card_on_file?:boolean|null;billing_paused_at?:string|null;billing_cancel_at?:string|null;billing_next_at?:string|null};
export type BillingAction='gift_month'|'pause'|'resume'|'end'|'undo_end';
export type Billing={state:'none'|'setup'|'active'|'paused'|'ending'|'ended';label:string;tone:'ok'|'warn'|'bad'|'neutral';text:string;problem:string;next:string;actions:BillingAction[]};
export const day=(v?:string|null)=>v?new Date(v).toLocaleDateString('de-CH',{timeZone:'Europe/Zurich'}):'';
export function billing(k:BillingRow|undefined):Billing{
  const none={problem:'',next:'',actions:[] as BillingAction[]};
  if(!k?.billing_active){
    if(k?.tariff_accepted_at)return {...none,state:'setup',label:'Noch nicht eingerichtet',tone:'warn',text:'Der Anbieter hat zugestimmt, bei Stripe gibt es aber noch kein Abo.'};
    if(k?.billing_status==='cancelled')return {...none,state:'ended',label:'Beendet',tone:'neutral',text:'Das Abo ist beendet. Für einen Neustart muss der Anbieter im Anbieterkonto wieder zustimmen.'};
    return {...none,state:'none',label:'Kein Standard-Tarif',tone:'neutral',text:'Der Anbieter zahlt keine Monatsgebühr. Die Kurse sind trotzdem online und buchbar.'};
  }
  const problem=k.billing_status==='payment_failed'?'Die Kartenzahlung ist fehlgeschlagen. Stripe schickt dem Anbieter die Rechnung mit Zahlungslink.'
    :k.billing_status==='overdue'?'Eine Rechnung ist überfällig. Der Zahlungslink steht in Stripe.':'';
  const pay=k.billing_card_on_file?'Karte, automatische Abbuchung':'Rechnung per E-Mail';
  if(k.billing_cancel_at)return {state:'ending',label:'Endet am '+day(k.billing_cancel_at),tone:problem?'bad':'warn',text:'Das Abo endet am '+day(k.billing_cancel_at)+'. Danach kommt keine Rechnung mehr.',problem,next:'Keine mehr',actions:['undo_end']};
  if(k.billing_paused_at)return {state:'paused',label:'Pausiert',tone:problem?'bad':'warn',text:'Pausiert seit '+day(k.billing_paused_at)+'. Bis ihr das Abo fortsetzt, kommt keine neue Rechnung.',problem,next:'Erst nach dem Fortsetzen',actions:['resume','end']};
  return {state:'active',tone:problem?'bad':'ok',label:k.billing_status==='payment_failed'?'Zahlung fehlgeschlagen':k.billing_status==='overdue'?'Rechnung überfällig':k.billing_status==='scheduled'?'Gratis bis '+day(k.billing_next_at):'Aktiv',
    text:pay+(k.billing_status==='paid'?'. Die letzte Rechnung ist bezahlt.':k.billing_status==='open'?'. Eine Rechnung ist verschickt und noch nicht bezahlt.':'.'),problem,next:day(k.billing_next_at),actions:['gift_month','pause','end']};
}
