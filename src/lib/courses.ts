export const courseCategories:Record<string,string>={'yoga-wellness':'Yoga & Wellness','kochen-geniessen':'Kochen & Geniessen','kunst-handwerk':'Kunst & Handwerk','fotografie-design':'Fotografie & Design','tanz-bewegung':'Tanz & Bewegung','natur-draussen':'Natur & Draussen'};
export const courseRegions:Record<string,string>={zug:'Zug',zuerich:'Zürich',luzern:'Luzern',schwyz:'Schwyz',aargau:'Aargau',andere:'Andere Region'};
export function toLocalInput(iso:string){const d=new Date(iso);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}T${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;}
/** Verschiebt das Kursende mit, wenn der Beginn geändert wird, damit die Dauer gleich bleibt. */
export function shiftedEnd(oldStart:string,oldEnd:string|null,newStart:string){
 if(!oldEnd)return null;
 const duration=new Date(oldEnd).getTime()-new Date(oldStart).getTime();
 return Number.isFinite(duration)&&duration>0?new Date(new Date(newStart).getTime()+duration).toISOString():null;
}
/** stored: bereits gespeicherte Werte. Anbieter können eigene Kategorien erfassen, die nicht in der Liste stehen. */
export function coursePayload(input:Record<string,unknown>,stored?:{category:string;region:string}){
 const text=(key:string,max:number,required=false)=>{const value=String(input[key]??'').trim();if(value.length>max||(required&&!value))throw new Error('Bitte Titel, Ort und gültige Kursangaben ausfüllen.');return value;};
 const title=text('title',200,true),description=text('description',4000),venue=text('venue',300,true),booking_url=text('booking_url',2048),payment_link=text('payment_link',2048);
 if(payment_link){let url:URL;try{url=new URL(payment_link);}catch{throw new Error('Bitte einen gültigen Zahlungslink angeben.');}if(url.protocol!=='https:'||!url.hostname||url.username||url.password||/\s/.test(payment_link))throw new Error('Der Zahlungslink muss mit https:// beginnen.');}
 if(booking_url){let url:URL;try{url=new URL(booking_url);}catch{throw new Error('Bitte einen gültigen Buchungslink angeben.');}if(!['https:','http:'].includes(url.protocol)||!url.hostname||url.username||url.password||/\s/.test(booking_url))throw new Error('Der Buchungslink muss mit https:// oder http:// beginnen.');}
 const category=String(input.category),region=String(input.region),status=String(input.status);
 if((!Object.hasOwn(courseCategories,category)&&category!==stored?.category)||(!Object.hasOwn(courseRegions,region)&&region!==stored?.region)||!['draft','published'].includes(status))throw new Error('Ungültige Kategorie, Region oder Sichtbarkeit.');
 const date=new Date(String(input.starts_at)),price=Number(input.price),seats=Number(input.seats);
 if(!Number.isFinite(date.getTime())||String(input.price).trim()===''||!Number.isFinite(price)||price<0||price>99999999.99||String(input.seats).trim()===''||!Number.isInteger(seats)||seats<0||seats>100000)throw new Error('Bitte einen gültigen Termin, Preis und freie Plätze angeben.');
 if(status==='published'&&(date.getTime()<=Date.now()||seats===0))throw new Error('Veröffentlichte Kurse brauchen einen zukünftigen Termin und freie Plätze.');
 const provider_id=String(input.provider_id||'')||null;
 if(provider_id&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(provider_id))throw new Error('Ungültiger Kursanbieter.');
 const extra={ticket_type:text('ticket_type',200),meeting_point:text('meeting_point',1000),cancellation_policy:text('cancellation_policy',3000),additional_info:text('additional_info',4000),accessibility:text('accessibility',3000),help_info:text('help_info',2000),similar_experiences:text('similar_experiences',2000)};
 return {title,description,venue,booking_url,payment_link,category,region,status,starts_at:date.toISOString(),price:Math.round(price*100)/100,seats,provider_id,...extra};
}

/** Plattformgebühr für genau einen Platz: 20 % bei Preis unter CHF 20.00, sonst 15 %. Beträge in Rappen gerechnet. */
export function platformFee(priceChf:number){
 if(!Number.isFinite(priceChf)||priceChf<=0)return null;
 const cents=Math.round(priceChf*100),percent=cents<2000?20:15,fee=Math.round(cents*percent/100);
 return {percent,feeChf:fee/100,providerChf:(cents-fee)/100};
}
