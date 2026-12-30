// Kontostatus der Kursanbieter. Namen und Texte entsprechen dem Fenster «Mögliche Kontostatus»
// im Anbieterkonto (Website: sponti-provider-status.js). Bei Änderungen beide Orte anpassen.
export const providerStates:Array<{value:string;text:string}>=[
  {value:'Neu',text:'Deine Anmeldung ist eingegangen. Sponti prüft sie.'},
  {value:'Kontaktiert',text:'Sponti hat sich bei dir gemeldet.'},
  {value:'Gespräch',text:'Wir klären gemeinsam die Zusammenarbeit.'},
  {value:'Partner',text:'Du bist freigeschaltet. Du kannst dein Profil ausfüllen und Kurse als Entwurf speichern. Den Link zur Stripe-Einrichtung bekommst du per E-Mail.'},
  {value:'Live',text:'Alles ist bereit. Du kannst Kurse veröffentlichen, und Kunden können sie buchen und bezahlen.'},
  {value:'Abgelehnt',text:'Eine Zusammenarbeit ist zurzeit nicht möglich.'},
];
const approved=(status:string)=>status==='Partner'||status==='Live';

export type StatusContext={wasLive:boolean;approvedBefore:boolean;stripeReady:boolean;agbReady:boolean;tariffActive:boolean};
// Was ein Wechsel auslöst. Leer = der Wechsel hat keine weiteren Folgen und braucht keine Rückfrage.
export function statusConsequences(from:string,to:string,k:StatusContext):string[] {
  if(from===to)return [];
  const out:string[]=[];
  if(to==='Live'){
    const open=[...(k.stripeReady?[]:['Stripe ist noch nicht bereit']),...(k.agbReady?[]:['die aktuellen AGB sind noch nicht bestätigt'])];
    if(open.length)out.push('Achtung: '+open.join(' und ')+'.');
    out.push('Der Anbieter kann öffentlich erscheinen und Kurse veröffentlichen, sobald Stripe bereit ist.');
    out.push(k.wasLive?'Die Gratisphase beginnt nicht neu, sie zählt ab dem ersten Livegang.':'Die Gratisphase beginnt und endet automatisch nach 2 Monaten, ausser ihr verlängert sie vorher. Der Anbieter bekommt eine E-Mail.');
    return out;
  }
  if(to==='Partner'){
    if(from==='Live')out.push('Das Profil verschwindet von der Website und der Anbieter kann keine neuen Kurse veröffentlichen. Bereits veröffentlichte Kurse bleiben sichtbar.');
    else out.push('Der Anbieter wird freigeschaltet.'+(k.approvedBefore?'':' Er bekommt dazu eine E-Mail.'));
  } else {
    if(approved(from))out.push('Der Anbieter ist nicht mehr freigeschaltet. Sein Profil und seine Kurse verschwinden von der Website.','Bestehende Buchungen werden nicht storniert, der Anbieter bekommt aber keine Kurs-Mails mehr.');
    if(to==='Abgelehnt')out.push('Der Anbieter kann in seinem Konto keine Kurse mehr bearbeiten. Eine E-Mail geht nicht raus.');
  }
  if(from==='Live'&&k.tariffActive)out.push('Das Abo bei Stripe läuft weiter. Pausiere oder beende es separat unter «Monatsgebühr».');
  return out;
}
