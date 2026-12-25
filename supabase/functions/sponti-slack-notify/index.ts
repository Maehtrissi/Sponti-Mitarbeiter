import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.117.2";
// Schickt vorgemerkte interne Meldungen (private.sponti_slack_outbox) in den Slack-Kanal #sponti.
// Wird von private.dispatch_sponti_slack() per pg_net aufgerufen (Cron alle 5 Minuten).
// Die Webhook-Adresse ist geheim und steht nur als Secret SLACK_WEBHOOK_URL in Supabase, nie im Code.
// Solange das Secret fehlt, bleibt alles vorgemerkt und wird danach nachgeschickt.
const tokenHash="75d5d822f75aaefe45cd34b1f119fbae8d8f35a3cd0c7fcb49e67f0a460021ed";
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
async function sha256(s:string){return [...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)))].map(b=>b.toString(16).padStart(2,"0")).join("");}

Deno.serve(async req=>{
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const token=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"").trim();
 if(!/^[a-f0-9]{64}$/.test(token)||await sha256(token)!==tokenHash)return reply({error:"Unauthorized"},401);
 const webhook=(Deno.env.get("SLACK_WEBHOOK_URL")||"").trim();
 if(!webhook)return reply({waiting:"SLACK_WEBHOOK_URL fehlt"});
 if(!/^https:\/\/hooks\.slack\.com\/services\/[\w/]+$/.test(webhook))return reply({error:"SLACK_WEBHOOK_URL ist keine Slack-Webhook-Adresse"},503);
 const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await db.rpc("claim_sponti_slack_messages");
 if(error)return reply({error:"Claim failed"},500);
 let sent=0,failed=0;
 for(const m of (data||[]) as {id:string;message:string}[]){
  let problem:string|null=null;
  try{
   const r=await fetch(webhook,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({text:m.message,unfurl_links:false}),signal:AbortSignal.timeout(10000)});
   const body=await r.text();
   if(!r.ok)problem=("Slack "+r.status+" "+body).slice(0,200);
  }catch{problem="Slack nicht erreichbar";}
  const done=await db.rpc("finish_sponti_slack_message",{p_id:m.id,p_error:problem});
  if(done.error)console.error("finish failed",m.id);
  if(problem)failed++;else sent++;
 }
 return reply({sent,failed});
});
