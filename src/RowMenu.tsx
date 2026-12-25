import {useId,useRef,type ReactNode} from 'react';
import {ChevronDown,MoreHorizontal} from 'lucide-react';

// Aktionsmenü für Tabellenzeilen. Nutzt die Popover-API: Das Menü liegt über allem und wird
// darum nicht von der scrollbaren Tabelle abgeschnitten. Esc und Klick daneben schliessen es.
export default function RowMenu({label,text,disabled=false,children}:{label:string;text?:string;disabled?:boolean;children:ReactNode}){
 const id=useId(),button=useRef<HTMLButtonElement>(null),menu=useRef<HTMLDivElement>(null);
 const close=()=>menu.current?.hidePopover();
 function toggled(open:boolean){
  window.removeEventListener('scroll',close,true);window.removeEventListener('resize',close);
  if(!open||!button.current||!menu.current)return;
  const at=button.current.getBoundingClientRect(),box=menu.current.getBoundingClientRect();
  const below=at.bottom+6+box.height<=window.innerHeight-8;
  menu.current.style.top=Math.max(8,below?at.bottom+6:at.top-6-box.height)+'px';
  menu.current.style.left=Math.max(8,Math.min(at.right-box.width,window.innerWidth-box.width-8))+'px';
  window.addEventListener('scroll',close,true);window.addEventListener('resize',close);
 }
 return <>
  <button ref={button} type="button" className={'secondary row-menu-button'+(text?'':' icon-only')} aria-label={label} disabled={disabled} popoverTarget={id}>{text?<>{text}<ChevronDown size={15} aria-hidden="true"/></>:<MoreHorizontal size={18} aria-hidden="true"/>}</button>
  <div ref={menu} id={id} popover="auto" className="row-menu" onToggle={e=>toggled(e.newState==='open')} onClick={e=>{if((e.target as HTMLElement).closest('button'))close();}}>{children}</div>
 </>;
}
