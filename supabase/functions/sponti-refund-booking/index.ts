import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.117.2";
// Test- und Livemodus: Modus aus STRIPE_SECRET_KEY. Es werden nur Buchungen aus demselben Modus erstattet.
// Mitarbeitende dürfen jederzeit voll erstatten, auch weniger als 24 Stunden vor Kursbeginn (Kulanz).
// Die 24-Stunden-Regel für Kunden gilt nur beim Online-Stornieren (sponti_cancel_booking).
const cors={"access-control-allow-origin":"*","access-control-allow-headers":"authorization,content-type,apikey,x-client-info","access-control-allow-methods":"POST,OPTIONS"};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"content-type":"application/json","cache-control":"no-store"}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const secret=Deno.env.get("STRIPE_SECRET_KEY")||"";
 const live=secret.startsWith("sk_live_");
 if(!live&&!secret.startsWith("sk_test_"))return json({error:"Stripe ist nicht konfiguriert."},503);
 const prefix=live?"cs_live_":"cs_test_";
 const auth=req.headers.get("authorization")||"";
 const url=Deno.env.get("SUPABASE_URL")!;
 // Nur Mitarbeitende: die Berechtigung wird mit dem Login der anfragenden Person geprüft.
 const user=createClient(url,Deno.env.get("SUPABASE_ANON_KEY")!,{global:{headers:{authorization:auth}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:isEmployee}=await user.rpc("crm_is_employee");
 if(isEmployee!==true)return json({error:"Nicht berechtigt."},403);
 let body:any;try{body=await req.json()}catch{return json({error:"Ungültige Anfrage."},400)}
 if(!body||typeof body.booking_id!=="string"||!uuid.test(body.booking_id))return json({error:"Ungültige Buchungsnummer."},400);
 const db=createClient(url,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:b}=await db.from("course_checkout_bookings").select("id,course_id,booking_status,payment_status,payment_reference,total_chf,payout_mode").eq("id",body.booking_id).maybeSingle();
 if(!b)return json({error:"Buchung nicht gefunden."},404);
 if(b.booking_status==="refunded")return json({ok:true,already:true});
 if(b.booking_status!=="confirmed"||b.payment_status!=="paid")return json({error:"Nur bezahlte, bestätigte Buchungen können zurückerstattet werden."},409);
 if(!String(b.payment_reference||"").startsWith(prefix))return json({error:live?"Diese Buchung stammt aus dem Testmodus und kann im Livebetrieb nicht erstattet werden.":"Diese Buchung stammt aus dem Livebetrieb. Bitte direkt in Stripe prüfen."},409);
 const markOnly=body.mode==="mark_only";
 if(b.payout_mode!=="stripe_split")return json({error:"Diese Buchung nutzt die spätere Auszahlung. Bitte direkt in Stripe prüfen."},409);
 const stripe=async(path:string,params?:URLSearchParams,idem?:string)=>{
  const headers:Record<string,string>={authorization:"Bearer "+secret};
  if(params)headers["content-type"]="application/x-www-form-urlencoded";
  if(idem)headers["idempotency-key"]=idem;
  const r=await fetch("https://api.stripe.com/v1/"+path,{method:params?"POST":"GET",headers,body:params?.toString(),signal:AbortSignal.timeout(15000)});
  const obj=await r.json().catch(()=>({}));
  if(!r.ok)throw Error("Stripe "+r.status+" "+String(obj?.error?.code||"error"));
  return obj;
 };
 let warning="";
 try{
  const session=await stripe("checkout/sessions/"+encodeURIComponent(b.payment_reference));
  if(session.payment_status!=="paid"||session.livemode!==live||session.amount_total!==Math.round(Number(b.total_chf)*100)||!session.payment_intent)throw Error("Zahlung stimmt nicht mit der Buchung überein.");
  const intent=await stripe("payment_intents/"+encodeURIComponent(session.payment_intent));
  if(intent.status!=="succeeded"||!intent.transfer_data?.destination)throw Error("Zahlung wurde nicht mit Aufteilung erstellt.");
  if(markOnly){
   // Rückerstattung wurde schon direkt bei Stripe gemacht: nur prüfen, ob sie dort wirklich voll erfolgt ist, und die Buchung nachziehen.
   if(!intent.latest_charge)throw Error("Zahlung bei Stripe nicht gefunden.");
   const charge=await stripe("charges/"+encodeURIComponent(intent.latest_charge)+"?expand[]=transfer");
   if(charge.refunded!==true||charge.amount_refunded!==charge.amount)throw Error("Bei Stripe ist diese Zahlung noch nicht voll zurückerstattet.");
   const tr=charge.transfer;
   if(tr&&typeof tr==="object"&&Number(tr.amount_reversed||0)<Number(tr.amount||0))warning="Der Anbieteranteil wurde bei Stripe noch nicht zurückgebucht. Bitte dort die Überweisung an den Anbieter rückgängig machen.";
  }else{
 // Volle Rückerstattung an den Kunden. Der Anbieteranteil wird beim Anbieter zurückgebucht, auch Sponti gibt die eigene Gebühr zurück.
  const params=new URLSearchParams({payment_intent:intent.id,reverse_transfer:"true",refund_application_fee:"true","metadata[sponti_booking_id]":b.id});
  const refund=await stripe("refunds",params,"sponti-refund-"+b.id);
  if(!refund.id||!["succeeded","pending"].includes(refund.status))throw Error("Rückerstattung wurde von Stripe nicht angenommen.");
  }
 }catch(e){
  return json({error:e instanceof Error?e.message:"Rückerstattung fehlgeschlagen."},502);
 }
 const {error}=await db.rpc("sponti_mark_booking_refunded",{p_booking_id:b.id});
 if(error)return json({error:"Stripe hat zurückgezahlt, aber die Buchung konnte nicht aktualisiert werden. Bitte nochmals auf «Rückerstatten» klicken."},500);
 return json(warning?{ok:true,warning}:{ok:true});
});
