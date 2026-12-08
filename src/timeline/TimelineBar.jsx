import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {trainers} from '../catalog';
import {TrainerArt} from '../shared';

/**
 * Navigation for the whole run: coloured up to your progress, a dot that brings you back there,
 * split marks (hover for picture and level cap) that grow in as the view gets near them, and a
 * handle for the part you're looking at. Click or drag anywhere on the line to move.
 */
export function TimelineBar({marks,progress,total,store,onGo,next}) {
  const view=useSyncExternalStore(store.subscribe,store.get);
  const track=useRef(), [hover,setHover]=useState(null), drag=useRef(null), [width,setWidth]=useState(1000);
  useEffect(()=>{const o=new ResizeObserver(([e])=>setWidth(e.contentRect.width));o.observe(track.current);return()=>o.disconnect();},[]);
  const pct=x=>`${Math.max(0,Math.min(100,x/Math.max(1,total)*100))}%`;
  const xAt=clientX=>{const r=track.current.getBoundingClientRect();return Math.max(0,Math.min(1,(clientX-r.left)/r.width))*total;};
  const center=(view.x0+view.x1)/2, span=Math.max(1,view.x1-view.x0);
  const down=e=>{
    if(e.target.closest('.tl-bar-you'))return;
    e.preventDefault();
    const onWindow=e.target.closest('.tl-bar-window');
    drag.current={offset:onWindow?xAt(e.clientX)-center:0};
    track.current.setPointerCapture(e.pointerId);
    onGo(xAt(e.clientX)-drag.current.offset,!onWindow);
  };
  const move=e=>{if(drag.current)onGo(xAt(e.clientX)-drag.current.offset,false);};
  const up=()=>{drag.current=null;};
  return <div className="tl-bar">
    <div className="tl-bar-labels" aria-hidden="true">{shownLabels(marks,center,span,total,width,hover).map(({m,near})=>
      // The closer the view is to a split, the bigger and clearer its picture and cap.
      <span key={m.name} className="tl-bar-label" style={{left:pct(m.x),opacity:near,'--grow':near}}>
        <TrainerArt name={m.trainerName}/><b>{m.name.split(' · ')[0]}</b><small>cap {m.cap}</small>
      </span>)}</div>
    <div className="tl-bar-track" ref={track} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} role="slider"
      aria-label="Move through the run" aria-valuemin={0} aria-valuemax={Math.round(total)} aria-valuenow={Math.round(center)} tabIndex={0}
      onKeyDown={e=>{if(e.key==='ArrowRight')onGo(center+span/2);if(e.key==='ArrowLeft')onGo(center-span/2);if(e.key==='Home')onGo(0);if(e.key==='End')onGo(total);}}>
      <span className="tl-bar-line"/>
      <span className="tl-bar-done" style={{width:pct(progress)}}/>
      {marks.map(m=><span key={m.name} className="tl-bar-mark" style={{left:pct(m.x)}} data-done={m.x<=progress||undefined}
        onPointerEnter={()=>setHover(m.name)} onPointerLeave={()=>setHover(h=>h===m.name?null:h)} title={`${m.name} · level cap ${m.cap}`}/>)}
      <span className="tl-bar-window" style={{left:pct(view.x0),width:`calc(${pct(view.x1)} - ${pct(view.x0)})`}}/>
      <button className="tl-bar-you" style={{left:pct(progress)}} onClick={()=>onGo(progress)} aria-label="Back to my progress"
        title={next?`You are here: ${next.name}`:'Run finished'}/>
    </div>
    <div className="tl-bar-ends" aria-hidden="true"><span>Start</span><span>{next?`Next: ${next.name}`:'Finished'}</span><span>Finish</span></div>
  </div>;
}

/** Split labels near the view (plus the hovered one), skipping any that would overlap a closer one. */
function shownLabels(marks,center,span,total,width,hover) {
  const scored=marks.map(m=>({m,near:m.name===hover?1:Math.max(0,Math.min(1,1-Math.abs(m.x-center)/(Math.max(span,total*0.04)*1.6)))}))
    .filter(x=>x.near>0.12).sort((a,b)=>b.near-a.near);
  const taken=[], out=[];
  for(const x of scored){
    const px=x.m.x/Math.max(1,total)*width;
    if(taken.some(t=>Math.abs(t-px)<78))continue;
    taken.push(px);out.push(x);
  }
  return out;
}
