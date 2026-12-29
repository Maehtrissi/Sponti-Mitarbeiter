// Gratisphase eines Anbieters: 2 Monate ab Livegang, endet automatisch. Verlängern oder «ohne Enddatum» geht im CRM.
export type FreePhase={state:'none'|'running'|'ending'|'ended'|'open'|'tariff';text:string};
// Ab hier bekommt der Anbieter die Ankündigung per E-Mail (Datenbank: private.free_phase_notice).
export const NOTICE_DAYS=15;
const day=(d:Date)=>d.toLocaleDateString('de-CH',{timeZone:'Europe/Zurich'});
const daysText=(n:number)=>n===1?'noch 1 Tag':`noch ${n} Tage`;
export function freePhase(k:{live_at?:string|null;free_phase_ends_at?:string|null;tariff_accepted_at?:string|null}|undefined,now=Date.now()):FreePhase {
  if(!k?.live_at)return {state:'none',text:'Startet mit dem Livegang (2 Monate)'};
  const end=k.free_phase_ends_at?new Date(k.free_phase_ends_at):null;
  const days=end?Math.ceil((end.getTime()-now)/86400000):0;
  if(k.tariff_accepted_at)return {state:'tariff',text:end&&days>0?`Bis ${day(end)}, danach Standard-Tarif`:'Beendet, Standard-Tarif läuft'};
  if(!end)return {state:'open',text:'Läuft ohne Enddatum, bis ihr sie beendet'};
  if(days<=0)return {state:'ended',text:`Abgelaufen am ${day(end)}`};
  return {state:days>NOTICE_DAYS?'running':'ending',text:`Endet automatisch am ${day(end)} (${daysText(days)})`};
}
