import {DoublesDetail} from './DoublesDetail';
import {isEmpty} from '../lyne';
import {createContext,memo,useContext,useEffect,useMemo,useRef,useState} from 'react';
import {Handle,NodeResizer,Position} from '@xyflow/react';
import {matchup} from '../engine';
import {switchInPrediction} from '../switchInAi';
import {trainers} from '../catalog';
import {ItemArt,Sprite,TrainerArt} from '../shared';
import {TurnDetail} from './TurnDetail';
import {markerStyle,MarkerLegend} from './sheets';

/** Actions of the planner page, shared with every node on the canvas. */
export const PlannerActions=createContext(null);
const useActions=()=>useContext(PlannerActions);

const monName=m=>m?.nickname||m?.species||'?';
function Hp({value}) {
  const v=Math.max(0,Math.min(100,Math.round(value??100)));
  return <span className="lyne-hp" title={v+'% HP'}><span style={{width:v+'%'}} data-tone={v>50?'high':v>20?'mid':'low'}/></span>;
}
const STATUS_TAG={par:'PAR',brn:'BRN',psn:'PSN',tox:'TOX',slp:'SLP',frz:'FRZ'};
function Side({mon,foe,empty,next}) {
  if(empty)return <div className={'lyne-side lyne-side-empty'+(foe?' foe':'')}><span className="lyne-empty-ball" aria-hidden>?</span><div><b>{next?'AI sends '+next:'Choose next'}</b><span className="muted">{monName(mon)} fainted</span></div></div>;
  return <div className={'lyne-side'+(foe?' foe':'')}>
    <span className="lyne-sprite"><Sprite name={mon?.species||'?'} size={34}/>
      {mon?.item && <span className="lyne-item" title={mon.item}><ItemArt name={mon.item}/></span>}</span>
    <div><b>{monName(mon)}</b><span className="muted">Lv {mon?.level}{mon?.status&&<span className="status-tag" data-status={mon.status}>{STATUS_TAG[mon.status]||mon.status}</span>}</span><Hp value={mon?.hp}/></div>
  </div>;
}
/** Speed and OHKO verdict for the active pair, like the R&B calculator's markers. */
function useVerdict(battle) {
  return useMemo(()=>{try{return matchup(battle);}catch{return null;}},[battle]);
}
const speedText={fast:'You move first',slow:'They move first',tie:'Speed tie'};
/** Double battles: both pairs, left slots on top. */
function DoublesMatchup({battle,children}) {
  const own=[battle.active,battle.active2], theirs=[battle.opponent,battle.opponent2];
  const empty=(side,slot)=>side==='player'?(slot?battle.emptyPlayer2:battle.emptyPlayer):(slot?battle.emptyFoe2:battle.emptyFoe);
  // Your two on the left, theirs on the right (like the side columns), so a row never reads as a team.
  return <div className="lyne-matchup lyne-matchup-doubles">
    <div className="lyne-team" aria-label="Your Pokémon">{[0,1].map(slot=>own[slot]!==undefined&&<Side key={slot} mon={battle.team[own[slot]]} empty={empty('player',slot)}/>)}</div>
    <span className="lyne-vs muted">vs</span>
    <div className="lyne-team" aria-label="Opponent's Pokémon">{[0,1].map(slot=>theirs[slot]!==undefined&&<Side key={slot} mon={battle.foes[theirs[slot]]} foe empty={empty('foe',slot)}/>)}</div>
    {children}
  </div>;
}
function Matchup({battle,children}) {
  if(battle.doubles)return <DoublesMatchup battle={battle}>{children}</DoublesMatchup>;
  return <SinglesMatchup battle={battle}>{children}</SinglesMatchup>;
}
function SinglesMatchup({battle,children}) {
  const found=useVerdict(battle), verdict=battle.emptyPlayer||battle.emptyFoe?null:found;
  const aiNext=useMemo(()=>{if(!battle.emptyFoe)return null;try{const p=switchInPrediction(battle);return p?.sure!==undefined?battle.foes[p.sure].species:null;}catch{return null;}},[battle]);
  return <div className="lyne-matchup" style={markerStyle(verdict)} data-marked={verdict?'':undefined}>
    <Side mon={battle.team[battle.active]} empty={battle.emptyPlayer}/>
    {verdict?<span className="lyne-vs" data-speed={verdict?.speed} title={verdict?speedText[verdict.speed]:''}>{verdict?.speed==='fast'?'▶':verdict?.speed==='slow'?'◀':'='}</span>:<span/>}
    <Side mon={battle.foes[battle.opponent]} foe empty={battle.emptyFoe} next={aiNext}/>
    {verdict && <span className="lyne-verdict">{verdict.label}</span>}
    {children}
  </div>;
}

/** Level 2 opens inside the card when the node is focused (clicked); the card grows and its neighbours make room. */
function Expandable({data,nodeId,battle}) {
  const a=useActions();
  return <div className="lyne-expand" data-open={data.expanded||undefined}>
    <div className="lyne-expand-inner nodrag nowheel">{data.expanded && battle.doubles && <DoublesDetail battle={battle} readOnly={data.lyne.readOnly}
      picks={a.picks} onPick={data.lyne.readOnly||isEmpty(battle,'player')||isEmpty(battle,'foe')?undefined:a.pick}
      onAssume={data.lyne.readOnly?undefined:a.assume} onSendIn={(side,i,slot)=>a.sendIn(data.lyne.id,nodeId,side,i,slot)}/>}
      {data.expanded && !battle.doubles && <TurnDetail battle={battle} readOnly={data.lyne.readOnly}
      picks={a.picks} onPick={data.lyne.readOnly||battle.emptyPlayer||battle.emptyFoe?undefined:a.pick} onChange={b=>a.editBattle(data.lyne.id,nodeId,b)}
      onAssume={data.lyne.readOnly?undefined:a.assume} onSendIn={(side,i)=>a.sendIn(data.lyne.id,nodeId,side,i)}/>}</div>
  </div>;
}
/** Buttons of a focused node. Turns are made by picking one action per side above; the ghost shows the result. */
function FocusBar({data,nodeId,battle,children}) {
  const a=useActions();
  if(!data.expanded)return null;
  const empty=battle&&(isEmpty(battle,'player')||isEmpty(battle,'foe'));
  return <footer className="nodrag lyne-focusbar">
    {a.ghostCount>0 && !empty && <button className="primary" onClick={()=>a.addGhosts()}>{a.ghostCount>1?`Add ${a.ghostCount} turns`:'Add turn'}</button>}
    {a.ghostError && !empty && <span className="lyne-pick-error" role="status">{a.ghostError.replace('Choose Manual and record its effects; they are not guessed.','Set what it does in the Full calculator (Manual).')}</span>}
    {a.ghostEffects?.length>0 && <ul className="lyne-effects" aria-label="What else happens">{a.ghostEffects.map(t=><li key={t}>{t}</li>)}</ul>}
    {empty && <span className="muted lyne-pick-hint">Choose who comes in first (here, on the right, or in Your Pokémon).</span>}
    {!a.ghostCount && !a.ghostError && !data.lyne.readOnly && !empty && <span className="muted lyne-pick-hint">{battle?.doubles?'Pick a move (and target) or a switch for each of the four to see the next turn.':'Pick a move (or switch) for each side to see the next turn.'}</span>}
    {!data.lyne.readOnly && <button title="Edit everything about this state in the calculator (IVs, EVs, moves, boosts, field); changes are saved to the plan" onClick={()=>a.planFrom(data.lyne,nodeId)}>Full calculator</button>}
    {children}
    <button onClick={()=>a.collapse(data.lyne,nodeId)}>Close</button>
  </footer>;
}

export const StartNode=memo(function StartNode({data}) {
  const {lyne}=data, a=useActions(), battle=lyne.start.battle;
  const [ready,setReady]=useState(null);
  const trainer=trainers.find(t=>t.id===lyne.trainerId);
  return <article className={'lyne-node lyne-start'+(data.selected?' selected':'')} data-expanded={data.expanded||undefined}>
    <header>
      {trainer && <TrainerArt name={trainer.name}/>}
      <input className="nodrag" aria-label="Lyne name" defaultValue={lyne.name} key={lyne.name} readOnly={lyne.readOnly}
        onBlur={e=>{const v=e.target.value.trim();if(v&&v!==lyne.name)a.rename(lyne.id,v);}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/>
      {lyne.readOnly ? <span className="tag">Recorded</span>
        : <button className="lyne-loaded nodrag" aria-pressed={!!data.loaded} title={data.loaded?'Used in the current attempt. Click to unload.':'Not used in the current attempt. Click to load.'} onClick={()=>a.toggleLoaded(lyne)}>{data.loaded?'Loaded':'Not loaded'}</button>}
    </header>
    <div className="lyne-teams">
      <div title="Your team">{battle.team.map((m,i)=><Sprite key={m.id||i} name={m.species} size={36}/>)}</div>
      <div title="Their team">{battle.foes.map((m,i)=><Sprite key={m.id||i} name={m.species} size={36}/>)}</div>
    </div>
    <Matchup battle={battle}/>
    <Expandable data={data} nodeId="start" battle={battle}/>
    {ready && data.expanded && <div className="nodrag">{ready.length?<ul className="ready-list" aria-label="Differences to your game team">{ready.map((d,i)=><li key={i}>{d.text}</li>)}</ul>:<p className="ready-ok">Your team matches this plan.</p>}</div>}
    <FocusBar data={data} nodeId="start" battle={battle}>
      {!lyne.readOnly && <button onClick={()=>setReady(ready?null:a.checkReady(lyne))} aria-pressed={!!ready}>{ready?'Hide check':'Check team'}</button>}
      {!lyne.readOnly && <button onClick={()=>a.useGameTeam(lyne.id)}>Use game team</button>}
      <MarkerLegend/>
      {!lyne.readOnly && <button onClick={()=>a.takeStateFrom(lyne)} title="Copy your team as it is after a turn of another lyne">Take state from…</button>}
      <button onClick={()=>a.exportLyne(lyne)}>{data.copied?'Copied':'Export'}</button>
      <button className="minimal danger-text" onClick={()=>a.removeLyne(lyne)}>Delete</button>
    </FocusBar>
    <Handle type="source" position={Position.Right}/>
  </article>;
});

export const TurnNode=memo(function TurnNode({data}) {
  const {lyne,node}=data, a=useActions();
  return <article className={'lyne-node lyne-turn'+(data.selected?' selected':'')} data-tag={node.tag} data-expanded={data.expanded||undefined}>
    <Handle type="target" position={Position.Left}/>
    <header><b>{node.title||'Turn '+(node.battle.turn??'')}</b>{node.tag && <span className="tag">{node.tag==='main'?'Main line':'Risk'}</span>}</header>
    {node.plan && <p className="lyne-plan"><span>You: {node.plan.player}</span><span>Them: {node.plan.foe}</span></p>}
    <Matchup battle={node.battle}/>
    {node.note && <p className="lyne-note muted">{node.note}</p>}
    <Expandable data={data} nodeId={node.id} battle={node.battle}/>
    <FocusBar data={data} nodeId={node.id} battle={node.battle}>
      {lyne.readOnly && <button className="primary" onClick={()=>a.planFrom(lyne,node.id)}>Plan from here</button>}
      {!lyne.readOnly && <button className="minimal danger-text" onClick={()=>a.removeTurn(lyne.id,node.id)}>Delete</button>}
    </FocusBar>
    <Handle type="source" position={Position.Right}/>
  </article>;
});

function useAnnotation(data) {
  const a=useActions();
  return {...data,save:patch=>a.saveAnnotation(data.lyne.id,{...data.annotation,...patch}),remove:()=>a.removeAnnotation(data.lyne.id,data.annotation.id)};
}
/** Typing only after a double-click (or "Edit" in the right-click menu), so a note or text can be dragged from anywhere on it. */
function useEditing(data) {
  const [editing,setEditing]=useState(false), box=useRef(null), a=useActions();
  // A brand-new node stays hidden until React Flow has measured it, so keep trying for a few frames.
  const begin=el=>{setEditing(true);let tries=0;const go=()=>{const f=el?.querySelector('textarea,input');f?.focus();
    if(f&&document.activeElement===f)f.setSelectionRange?.(f.value.length,f.value.length);else if(++tries<20)requestAnimationFrame(go);};requestAnimationFrame(go);};
  useEffect(()=>{if(data.editing){begin(box.current);a.doneEditing();}},[data.editing]);
  return {editing,box,start:e=>begin(e.currentTarget),stop:()=>setEditing(false)};
}
export const NoteNode=memo(function NoteNode({data,selected}) {
  const {annotation,save,remove}=useAnnotation(data), edit=useEditing(data);
  return <div ref={edit.box} className="lyne-annotation lyne-sticky" data-editing={edit.editing||undefined} onDoubleClick={edit.start} style={{width:annotation.size?.w??220,height:annotation.size?.h??140,...textStyle(annotation)}}>
    <NodeResizer isVisible={selected} minWidth={140} minHeight={80} onResizeEnd={(_,s)=>save({size:{w:Math.round(s.width),h:Math.round(s.height)}})}/>
    <textarea className={edit.editing?'nodrag nowheel':''} readOnly={!edit.editing} aria-label="Note (double-click to edit)" defaultValue={annotation.text} placeholder="Double-click to write"
      onBlur={e=>{edit.stop();if(e.target.value!==annotation.text)save({text:e.target.value});}}/>
    <button className="minimal lyne-remove nodrag" aria-label="Remove note" onClick={remove}>✕</button>
  </div>;
});
/**
 * Text on the canvas. Without a saved size the frame hugs the text; after a double-click the
 * frame can be resized, and the text then wraps inside it ("Fit frame to text" undoes that).
 */
export const TextNode=memo(function TextNode({data}) {
  const {annotation,save,remove}=useAnnotation(data), edit=useEditing(data);
  const [draft,setDraft]=useState(annotation.text||''), [framing,setFraming]=useState(false);
  useEffect(()=>{if(!edit.editing)setDraft(annotation.text||'');},[annotation.text]);
  useEffect(()=>{if(edit.editing)setFraming(true);},[edit.editing]);
  // The frame handles stay after typing ends, until a click somewhere else.
  useEffect(()=>{
    if(!framing)return;
    const away=e=>{if(!edit.box.current?.contains(e.target))setFraming(false);};
    window.addEventListener('pointerdown',away,true);
    return()=>window.removeEventListener('pointerdown',away,true);
  },[framing]);
  const sized=!!annotation.size;
  return <div ref={edit.box} className="lyne-annotation lyne-text" data-editing={edit.editing||undefined} data-sized={sized||undefined}
    onDoubleClick={edit.start} style={{...textStyle(annotation),...(sized?{width:annotation.size.w,height:annotation.size.h}:{})}}>
    <NodeResizer isVisible={framing} minWidth={40} minHeight={24} handleStyle={{width:11,height:11,borderRadius:3}} onResizeEnd={(_,r)=>save({size:{w:Math.round(r.width),h:Math.round(r.height)}})}/>
    <div className="lyne-text-shown" aria-hidden={edit.editing||undefined}>{draft||<span className="lyne-text-placeholder">Double-click to write</span>}{draft.endsWith('\n')?'\u00a0':''}</div>
    <textarea className={edit.editing?'nodrag nowheel':''} readOnly={!edit.editing} aria-label="Text (double-click to edit)" value={draft} tabIndex={edit.editing?0:-1}
      onChange={e=>setDraft(e.target.value)} onBlur={()=>{edit.stop();if(draft!==(annotation.text||''))save({text:draft});}}
      onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();e.currentTarget.blur();}}}/>
    <button className="minimal lyne-remove nodrag" aria-label="Remove text" onClick={remove}>✕</button>
  </div>;
});
/** Colour, font and size chosen in the right-click menu. */
export const textStyle=a=>({...(a.color?{'--anno-color':a.color}:{}),...(a.bg?{'--anno-bg':a.bg}:{}),...(a.font?{'--anno-font':a.font}:{}),...(a.fontSize?{'--anno-size':a.fontSize+'px'}:{})});

export const ImageNode=memo(function ImageNode({data,selected}) {
  const {annotation,save,remove}=useAnnotation(data), a=useActions();
  const [url,setUrl]=useState(undefined),[broken,setBroken]=useState(false);
  useEffect(()=>setBroken(false),[url]);
  useEffect(()=>{
    let live=true,made;
    a.pictureFor(annotation).then(u=>{if(u?.startsWith('blob:'))made=u;if(live)setUrl(u??null);else if(made)URL.revokeObjectURL(made);});
    return()=>{live=false;if(made)URL.revokeObjectURL(made);};
  },[annotation.file,annotation.url,a.folderVersion]);
  const size={width:annotation.size?.w??320,height:annotation.size?.h??220};
  return <div className="lyne-annotation lyne-image" style={size}>
    <NodeResizer isVisible={selected} keepAspectRatio minWidth={80} minHeight={60} onResizeEnd={(_,s)=>save({size:{w:Math.round(s.width),h:Math.round(s.height)}})}/>
    {url && !broken ? <img src={url} alt={annotation.text||'Picture'} draggable={false} onError={()=>setBroken(true)}/>
      : (url===null||broken) && <div className="lyne-image-missing">{annotation.url
        ? <span>The picture at this link could not be loaded.</span>
        : annotation.file?.startsWith('cache:') ? <span>This picture is missing from the app.</span>
        : <><span>Picture “{annotation.file}” not found.</span><button className="nodrag" onClick={a.chooseFolder}>Choose picture folder</button></>}</div>}
    <button className="minimal lyne-remove nodrag" aria-label="Remove picture" onClick={remove}>✕</button>
  </div>;
});

/** The next turn as it would start: see-through until you add it (click it or "Add turn"). */
export const GhostNode=memo(function GhostNode({data}) {
  const {node}=data;
  return <article className="lyne-node lyne-turn lyne-ghost" title="Click to add this turn">
    <Handle type="target" position={Position.Left}/>
    <header><b>Next turn</b><span className="tag">Click to add</span></header>
    {node.plan && <p className="lyne-plan"><span>You: {node.plan.player}</span><span>Them: {node.plan.foe}</span></p>}
    <Matchup battle={node.battle}/>
    <Handle type="source" position={Position.Right}/>
  </article>;
});
export const nodeTypes={start:StartNode,turn:TurnNode,note:NoteNode,text:TextNode,image:ImageNode,ghost:GhostNode};
