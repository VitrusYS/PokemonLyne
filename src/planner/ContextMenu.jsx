import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';

// Colours, fonts and sizes offered for notes and text. `null` = the default look.
export const TEXT_COLORS=[null,'#ffffff','#f4ecc4','#ffd84d','#8fe36a','#6cc8ff','#ff7a7a','#f08cff','#111512'];
export const NOTE_COLORS=[null,'#2f4a33','#24425c','#5a2f4c','#5c3b22','#3a3f45','#151a16'];
export const FONTS=[[null,'Default'],['Georgia, "Times New Roman", serif','Serif'],['ui-monospace, Consolas, monospace','Mono'],['"Comic Sans MS", "Segoe Print", cursive','Hand'],['Impact, "Arial Black", sans-serif','Bold']];
export const SIZES=[12,14,16,20,24,32,48];

/**
 * Right-click menu at the pointer. `items` are {label, onSelect, checked?, danger?, disabled?},
 * 'divider', or {custom: element}. Closes on a pick, Escape, scroll or a click outside.
 */
export function ContextMenu({x,y,items,onClose}) {
  const ref=useRef(null);
  const [pos,setPos]=useState({left:x,top:y});
  // Keep the menu on screen when it opens near an edge.
  useLayoutEffect(()=>{
    const r=ref.current?.getBoundingClientRect();
    if(!r)return;
    setPos({left:Math.max(6,Math.min(x,window.innerWidth-r.width-6)),top:Math.max(6,Math.min(y,window.innerHeight-r.height-6))});
  },[x,y]);
  useEffect(()=>{
    const down=e=>{if(!ref.current?.contains(e.target))onClose();};
    const key=e=>{if(e.key==='Escape')onClose();};
    window.addEventListener('pointerdown',down,true);
    window.addEventListener('keydown',key);
    window.addEventListener('wheel',onClose,{passive:true});
    window.addEventListener('blur',onClose);
    ref.current?.querySelector('button:not([disabled])')?.focus({preventScroll:true});
    return()=>{window.removeEventListener('pointerdown',down,true);window.removeEventListener('keydown',key);window.removeEventListener('wheel',onClose);window.removeEventListener('blur',onClose);};
  },[onClose]);
  // Arrow keys move between entries.
  const onKeyDown=e=>{
    if(!['ArrowDown','ArrowUp'].includes(e.key))return;
    e.preventDefault();
    const all=[...ref.current.querySelectorAll('button:not([disabled])')], i=all.indexOf(document.activeElement);
    all[(i+(e.key==='ArrowDown'?1:-1)+all.length)%all.length]?.focus();
  };
  return createPortal(<div ref={ref} className="context-menu" role="menu" style={pos} onKeyDown={onKeyDown} onContextMenu={e=>e.preventDefault()}>
    {items.filter(Boolean).map((item,i)=>item==='divider'?<hr key={i}/>
      :item.custom?<div key={i} className="context-menu-custom">{item.custom}</div>
      :item.heading?<div key={i} className="context-menu-heading">{item.heading}</div>
      :<button key={i} role={item.checked!==undefined?'menuitemcheckbox':'menuitem'} aria-checked={item.checked} disabled={item.disabled}
        className={item.danger?'danger-text':undefined} onClick={()=>{onClose();item.onSelect();}}>
        <span className="context-menu-check" aria-hidden>{item.checked?'✓':''}</span>{item.label}{item.hint&&<kbd>{item.hint}</kbd>}
      </button>)}
  </div>,document.body);
}

/** A row of colour dots; the first (null) means "default". */
export function Swatches({label,colors,value,onPick}) {
  return <div className="swatches" role="group" aria-label={label}>
    <span className="muted">{label}</span>
    {colors.map(c=><button key={c??'default'} type="button" className="swatch" data-default={c?undefined:''} aria-pressed={(value??null)===c}
      title={c?c:'Default'} style={c?{background:c}:undefined} onClick={()=>onPick(c)}/>)}
  </div>;
}
