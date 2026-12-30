export type Prospect={id:string;company:string;contact_name:string;email:string;phone:string;location:string;website:string;stage:string;next_contact:string|null;notes:string;course:string;category:string;source:string;assignee:string;no_ads:boolean;provider_id:string|null;created_at:string;updated_at:string};
export type ProspectLog={id:string;prospect_id:string;kind:string;body:string;happened_on:string;author:string;created_at:string};
export const stages=['Neu','Kontaktiert','Interessiert','Gespräch','Gewonnen','Abgesagt'];
export const logKinds=['Anruf','E-Mail','WhatsApp','Treffen','Notiz'];
export const team=['Luca','David'];
export const isClosed=(stage:string)=>stage==='Gewonnen'||stage==='Abgesagt';
export const stageTone=(s:string)=>s==='Gewonnen'?'ok':s==='Neu'||s==='Abgesagt'?'neutral':'warn';
/** Heutiges Datum in der Schweiz als JJJJ-MM-TT, optional mit Abstand in Tagen. */
export function swissDay(offset=0,now=new Date()){
  const [y,m,d]=now.toLocaleDateString('en-CA',{timeZone:'Europe/Zurich'}).split('-').map(Number);
  return new Date(Date.UTC(y,m-1,d+offset)).toISOString().slice(0,10);
}
export const isDue=(p:Pick<Prospect,'next_contact'|'stage'>,today=swissDay())=>!!p.next_contact&&p.next_contact<=today&&!isClosed(p.stage);
/** Fällige zuerst nach Datum: Was am längsten wartet, steht oben. */
export const dueProspects=<T extends Pick<Prospect,'next_contact'|'stage'>>(list:T[],today=swissDay())=>list.filter(p=>isDue(p,today)).sort((a,b)=>a.next_contact!.localeCompare(b.next_contact!));
/** Vorschlag beim Festhalten: Nach dem ersten Kontakt ist jemand nicht mehr «Neu», abgeschlossene brauchen keinen Termin. */
export const suggestedStage=(stage:string,kind:string)=>stage==='Neu'&&kind!=='Notiz'?'Kontaktiert':stage;
export const showDay=(v:string)=>v.split('-').reverse().join('.');
export const webLink=(v:string)=>/^https?:\/\/\S+$/i.test(v)?v:'';
