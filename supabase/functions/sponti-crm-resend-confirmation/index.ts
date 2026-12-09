import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.117.2";
// CRM: Bestätigungsmail (oder Link für ein neues Passwort) für ein Login nochmals senden.
// Nur für Mitarbeitende. Supabase verschickt die Mail selbst mit der normalen Vorlage.
const cors={"access-control-allow-origin":"*","access-control-allow-headers":"authorization,content-type,apikey,x-client-info","access-control-allow-methods":"POST,OPTIONS"};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"content-type":"application/json","cache-control":"no-store"}});
const SITE="https://www.sponti-switzerland.ch";

Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL")!;
 const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
 const user=createClient(url,Deno.env.get("SUPABASE_ANON_KEY")!,{global:{headers:{authorization:req.headers.get("authorization")||""}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:isEmployee}=await user.rpc("crm_is_employee");
 if(isEmployee!==true)return json({error:"Nicht berechtigt."},403);

 let body:any;try{body=await req.json()}catch{return json({error:"Ungültige Anfrage."},400)}
 const email=String(body?.email||"").trim().toLowerCase();
 const action=body?.action==="password"?"password":"confirm";
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)return json({error:"Ungültige E-Mail-Adresse."},400);

 const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 // Login zu dieser E-Mail suchen (wenige tausend Konten – seitenweise durchsuchen).
 let found:any=null;
 for(let page=1;page<=20&&!found;page++){
  const {data,error}=await db.auth.admin.listUsers({page,perPage:1000});
  if(error)return json({error:"Konten konnten nicht gelesen werden."},500);
  found=data.users.find(u=>String(u.email||"").toLowerCase()===email)||null;
  if(data.users.length<1000)break;
 }
 if(!found)return json({error:"Zu dieser E-Mail gibt es noch kein Login. Die Person muss sich zuerst auf der Website registrieren."},404);

 const {data:acc}=await db.schema("private").from("provider_accounts").select("user_id").eq("user_id",found.id).maybeSingle();
 const provider=!!acc||!!found.user_metadata?.provider_application;
 const redirect=SITE+(provider?"/anbieter.html":"/profil.html");

 if(action==="confirm"&&found.email_confirmed_at)
  return json({ok:true,already_confirmed:true,message:"Dieses Konto ist schon bestätigt. Die Person kann sich direkt anmelden. Falls sie das Passwort nicht mehr weiss: «Passwort-Link senden»."});

 // Mit dem Service-Schlüssel gilt der Captcha-Schutz der Website nicht.
 const path=action==="confirm"?"resend":"recover";
 const payload=action==="confirm"?{type:"signup",email}:{email};
 const r=await fetch(url+"/auth/v1/"+path+"?redirect_to="+encodeURIComponent(redirect),{
  method:"POST",headers:{"content-type":"application/json",apikey:service,authorization:"Bearer "+service},
  body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
 if(r.status===429)return json({error:"Für diese E-Mail wurde gerade erst eine Mail verschickt. Bitte etwa eine Minute warten und nochmals versuchen."},429);
 if(!r.ok){const t=await r.text().catch(()=>"");console.error("auth "+path+" failed",r.status,t.slice(0,200));return json({error:"Die Mail konnte nicht verschickt werden (Fehler "+r.status+")."},502);}
 return json({ok:true,sent:action,message:action==="confirm"
  ?"Bestätigungsmail an "+email+" verschickt. Der Link führt nach dem Klick "+(provider?"ins Anbieterkonto":"ins Kundenkonto")+"."
  :"Link für ein neues Passwort an "+email+" verschickt."});
});
