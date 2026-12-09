import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.117.2";
// Automatische Vollrückerstattung bei Kursabsage (Anbieter oder Sponti) und bei fristgerechtem Kundenstorno.
// Wird von private.dispatch_sponti_auto_refunds() per pg_net aufgerufen (sofort bei der Absage und jede Minute per Cron).
// Gleiche Prüfungen und gleicher Idempotency-Key wie sponti-refund-booking: ein gleichzeitiger Klick im CRM erstattet nie doppelt.
const tokenHash="75d5d822f75aaefe45cd34b1f119fbae8d8f35a3cd0c7fcb49e67f0a460021ed";
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
async function sha256(s:string){return [...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)))].map(b=>b.toString(16).padStart(2,"0")).join("");}
class Final extends Error{constructor(public outcome:"manual"|"skipped",msg:string){super(msg);}}

Deno.serve(async req=>{
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const token=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"").trim();
 if(!/^[a-f0-9]{64}$/.test(token)||await sha256(token)!==tokenHash)return reply({error:"Unauthorized"},401);
 const secret=Deno.env.get("STRIPE_SECRET_KEY")||"";
 const live=secret.startsWith("sk_live_");
 if(!live&&!secret.startsWith("sk_test_"))return reply({error:"Stripe not configured"},503);
 const prefix=live?"cs_live_":"cs_test_";
 const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
 const stripe=async(path:string,params?:URLSearchParams,idem?:string)=>{
  const headers:Record<string,string>={authorization:"Bearer "+secret};
  if(params)headers["content-type"]="application/x-www-form-urlencoded";
  if(idem)headers["idempotency-key"]=idem;
  const r=await fetch("https://api.stripe.com/v1/"+path,{method:params?"POST":"GET",headers,body:params?.toString(),signal:AbortSignal.timeout(15000)});
  const obj=await r.json().catch(()=>({}));
  if(!r.ok){
   const code=String(obj?.error?.code||"error");
   if(code==="charge_already_refunded")return {already:true};
   // 4xx ausser Rate-Limit/Konflikt: Wiederholen bringt nichts, Mitarbeitende müssen schauen.
   if(r.status>=400&&r.status<500&&![409,429].includes(r.status))throw new Final("manual","Stripe "+r.status+" "+code);
   throw Error("Stripe "+r.status+" "+code);
  }
  return obj;
 };
 const {data:jobs,error:claimError}=await db.rpc("sponti_claim_auto_refunds");
 if(claimError)return reply({error:"Claim failed"},503);
 const result={processed:0,refunded:0,retry:0,manual:0,skipped:0};
 for(const job of (Array.isArray(jobs)?jobs:[])){
  result.processed++;
  let outcome:"refunded"|"retry"|"manual"|"skipped"="retry",note="";
  try{
   const {data:b,error:bErr}=await db.from("course_checkout_bookings")
    .select("id,course_id,booking_status,payment_status,payment_reference,total_chf,payout_mode").eq("id",job.booking_id).maybeSingle();
   if(bErr)throw Error("Buchung konnte nicht gelesen werden");
   if(!b)throw new Final("skipped","Buchung nicht gefunden");
   if(b.booking_status==="refunded"){outcome="refunded";}
   else{
    if(b.booking_status!=="confirmed"||b.payment_status!=="paid")throw new Final("skipped","Buchung ist nicht mehr bezahlt und bestätigt");
    const {data:c,error:cErr}=await db.from("courses").select("status,archived_at,starts_at").eq("id",b.course_id).maybeSingle();
    if(cErr)throw Error("Kurs konnte nicht gelesen werden");
    // Kursabsage: wurde der Kurs inzwischen wieder veröffentlicht (z. B. versehentlich deaktiviert), nicht erstatten.
    // Kundenstorno: Frist wurde schon beim Stornieren geprüft (massgebend ist der Eingang bei Sponti).
    if(job.reason!=="customer_cancelled"&&c&&c.archived_at===null&&c.status==="published")throw new Final("skipped","Kurs ist wieder veröffentlicht");
    if(b.payout_mode!=="stripe_split")throw new Final("manual","Buchung ohne Stripe-Aufteilung, bitte direkt in Stripe erstatten");
    if(!String(b.payment_reference||"").startsWith(prefix))throw new Final("manual",live?"Testbuchung, im Livebetrieb nicht erstattbar":"Livebuchung, im Testmodus nicht erstattbar");
    const session=await stripe("checkout/sessions/"+encodeURIComponent(b.payment_reference));
    if(session.payment_status!=="paid"||session.livemode!==live||session.amount_total!==Math.round(Number(b.total_chf)*100)||!session.payment_intent)
     throw new Final("manual","Zahlung bei Stripe stimmt nicht mit der Buchung überein");
    const intent=await stripe("payment_intents/"+encodeURIComponent(session.payment_intent));
    if(intent.status!=="succeeded"||!intent.transfer_data?.destination)throw new Final("manual","Zahlung wurde nicht mit Aufteilung erstellt");
    if(intent.latest_charge){
     const charge=await stripe("charges/"+encodeURIComponent(intent.latest_charge));
     if(charge.refunded===true&&charge.amount_refunded===charge.amount){outcome="refunded";}
     else if(Number(charge.amount_refunded||0)>0)throw new Final("manual","Bei Stripe schon teilweise erstattet, bitte dort prüfen");
    }
    if(outcome!=="refunded"){
     // Voller Betrag an den Kunden; Anbieteranteil wird zurückgebucht, Sponti gibt die eigene Gebühr zurück.
     const params=new URLSearchParams({payment_intent:intent.id,reverse_transfer:"true",refund_application_fee:"true","metadata[sponti_booking_id]":b.id});
     const refund=await stripe("refunds",params,"sponti-refund-"+b.id);
     if(!(refund as any).already&&(!refund.id||!["succeeded","pending"].includes(refund.status)))throw Error("Rückerstattung von Stripe nicht angenommen ("+String(refund.status)+")");
     outcome="refunded";
    }
   }
  }catch(e){
   if(e instanceof Final){outcome=e.outcome;note=e.message;}
   else{outcome="retry";note=e instanceof Error?e.message:"Unbekannter Fehler";}
  }
  const {error:finErr}=await db.rpc("sponti_finish_auto_refund",{p_booking_id:job.booking_id,p_outcome:outcome,p_error:note||null});
  if(finErr){console.error("finish failed",job.booking_id,finErr.code);continue;}
  result[outcome]++;
 }
 return reply({ok:true,...result});
});
