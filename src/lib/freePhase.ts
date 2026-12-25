// Gratisphase eines Anbieters: mindestens 2 Monate ab Livegang, danach offen, bis Mitarbeitende sie beenden.
export type FreePhase={state:'none'|'running'|'overdue'|'ending'|'ended'|'tariff';text:string};
const day=(d:Date)=>d.toLocaleDateString('de-CH',{timeZone:'Europe/Zurich'});
const daysText=(n:number)=>n===1?'noch 1 Tag':`noch ${n} Tage`;
export function freePhase(k:{live_at?:string|null;free_phase_ends_at?:string|null;tariff_accepted_at?:string|null}|undefined,now=Date.now()):FreePhase {
  if(!k?.live_at)return {state:'none',text:'Startet mit dem Livegang (2 Monate)'};
  const minimum=new Date(k.live_at);minimum.setMonth(minimum.getMonth()+2);
  const end=k.free_phase_ends_at?new Date(k.free_phase_ends_at):minimum;
  const days=Math.ceil((end.getTime()-now)/86400000);
  if(k.tariff_accepted_at)return {state:'tariff',text:days>0?`Bis ${day(end)}, danach Standard-Tarif`:'Beendet, Standard-Tarif läuft'};
  if(k.free_phase_ends_at)return days>0?{state:'ending',text:`Endet am ${day(end)} (${daysText(days)})`}:{state:'ended',text:`Beendet am ${day(end)}`};
  return days>0?{state:'running',text:`Mindestens bis ${day(end)} (${daysText(days)})`}:{state:'overdue',text:`2 Monate abgelaufen am ${day(end)}, läuft weiter bis ihr sie beendet`};
}
