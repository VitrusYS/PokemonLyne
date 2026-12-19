import {createContext,memo,useCallback,useContext,useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {ReactFlow,ReactFlowProvider,useReactFlow} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './timeline.css';
import {areaFor,claimKey,leagueHidden,nextTrainer,rosterFor,speciesFor,trainers} from '../catalog';
import progression from '../data/progression.json';
import {METHOD_ICONS,EncounterNode,TrainerTile,encounterGroups,isDupe,typeBackground,withEncounterAreas} from '../run-pages';
import {Sprite,TrainerArt} from '../shared';
import {fieldBands,layoutEntries,progressX,splitMarks,totalWidth} from '../timelineLayout';
import {RNB_TRAINER_FIELDS,fieldSummary} from '../rnbFields';
import {TimelineBar} from './TimelineBar';
import {recall,remember} from '../trail';

const GAP=120, HEIGHT=186, FIELD_PAD=44, NO_EDGES=[], PRO={hideAttribution:false};
const WIDTH={trainer:312,open:400,done:260};
// Zoom levels: full cards close up, a simpler card further out, and just sprite + name far out.
const levelFor=zoom=>zoom>=0.6?'near':zoom>=0.3?'medium':'far';
// Cards only re-render when the zoom crosses into another level.
const Level=createContext('near');
// True far out when cards sit too close for names: most cards are just a dot then.
const Crowded=createContext(false);

/** Everything on the timeline in story order, with what each card needs. */
function buildEntries(run) {
  const next=nextTrainer(run), seen=new Set(), out=[];
  const deaths=Object.values(run.deaths??{}).filter(d=>!d.illegal);
  const lost=new Set((run.events??[]).filter(e=>e.kind==='fight'&&e.result==='lost').map(e=>e.trainerId));
  const list=withEncounterAreas(trainers.filter(t=>!leagueHidden(t,run)));
  list.forEach((item,i)=>{
    const encounter=(area,muted)=>{
      const claim=run.claims[claimKey(area)];
      out.push({key:'area-'+area.id,kind:'encounter',width:claim?.species?WIDTH.done:WIDTH.open,area,claim,muted,
        deaths:deaths.filter(d=>!d.trainerId&&d.areaKey===claimKey(area))});
    };
    if(item.area)return encounter(item.area,!run.claims[claimKey(item.area)]&&!run.visited[claimKey(item.area)]);
    const trainer=item.trainer, prev=list.slice(0,i).reverse().find(x=>x.trainer)?.trainer;
    const starts=prev?.location!==trainer.location||!!list[i-1]?.area;
    const area=areaFor(trainer.location), claim=area&&run.claims[claimKey(area)];
    if(area&&starts&&!seen.has(area.id)&&(area.methods.length||area.specials.length)&&(run.visited[claimKey(area)]||claim)){seen.add(area.id);encounter(area,false);}
    out.push({key:trainer.id,kind:'trainer',width:WIDTH.trainer,trainerIndex:trainers.indexOf(trainer),trainer,
      deaths:deaths.filter(d=>d.trainerId===trainer.id),
      label:trainer.optional?'Optional':run.wins[trainer.id]?'Won':lost.has(trainer.id)?'Lost':undefined,
      state:trainer===next&&!lost.has(trainer.id)?'current':run.wins[trainer.id]?'won':lost.has(trainer.id)?'lost':'future'});
  });
  return out;
}
/** Level-cap sections: the trainer that ends each one. */
const SPLITS=progression.subsplits.map(s=>{
  const last=trainers.reduce((found,t,i)=>t.subsplitId===s.id?i:found,-1);
  return last<0?null:{trainerIndex:last,name:s.name,cap:s.levelCap,trainerName:trainers[last].name};
}).filter(Boolean);

const EntryNode=memo(function EntryNode({data}) {
  const level=useContext(Level);
  const {entry,run}=data;
  const field=fieldOf(entry);
  const node=entryBody(level,entry,run);
  // Each trainer fighting under permanent area weather gets a small tag above its card.
  return field&&level!=='far'?<>{node}<span className="tl-field-tag" data-kind={field.kind} title={field.label}>{field.label}</span></>:node;
});
function entryBody(level,entry,run) {
  if(level==='near')return entry.kind==='trainer'
    ?<div className="tl-card event-row"><TrainerTile trainer={entry.trainer} deaths={entry.deaths} label={entry.label} state={entry.state}/></div>
    :<div className="tl-card event-row"><EncounterNode named area={entry.area} run={run} claim={entry.claim} deaths={entry.deaths} muted={entry.muted}/></div>;
  if(level==='medium')return entry.kind==='trainer'?<MediumTrainer entry={entry}/>:<MediumEncounter entry={entry} run={run}/>;
  return <FarLabel entry={entry}/>;
}
function MediumTrainer({entry}) {
  const team=rosterFor(entry.trainer);
  return <a className="tl-medium tile" data-tone={entry.state} href={'#/trainer/'+encodeURIComponent(entry.trainer.id)} style={{width:entry.width,height:HEIGHT}}>
    <b>{entry.trainer.name.replace(/^(Leader|Trainer|Youngster|Lass|Bug Catcher) /,'')}</b>
    <span className="tl-medium-body"><span className="tile-box tl-medium-art"><TrainerArt name={entry.trainer.name}/></span>
      <span className="tl-medium-team">{Array.from({length:6},(_,i)=><span key={i} className={'tile-box'+(team[i]?' typed':'')} data-empty={!team[i]||undefined} style={team[i]?typeBackground(team[i].species.trim()):undefined}>{team[i]&&<Sprite name={team[i].species.trim()} size={40}/>}</span>)}</span></span>
  </a>;
}
function MediumEncounter({entry,run}) {
  const {area,claim}=entry;
  return <a className="tl-medium tile" data-tone={claim?.outcome==='Failed'?'failed':claim?.species?'won':'open'} href={'#/route/'+encodeURIComponent(area.id)} style={{width:entry.width,height:HEIGHT}}>
    <b>{claim?.species?claim.nickname||claim.species:area.name}</b>
    {claim?.species?<span className="tile-box tl-medium-caught"><Sprite name={claim.species} battle size={110}/></span>
      :<span className="tl-medium-groups">{encounterGroups(area,run).map(g=><span key={g.id} className="encounter-group" data-kind={g.id} data-locked={g.locked||undefined}>{g.species.slice(0,8).map(n=><span key={n} className={isDupe(run,n)?'dupe':''}><Sprite name={n} size={34}/></span>)}<span className="method-icon">{METHOD_ICONS[g.id]}</span></span>)}</span>}
  </a>;
}
/** Far out: sprite and name only, kept readable by scaling against the zoom. */
function FarLabel({entry}) {
  const trainer=entry.kind==='trainer', crowded=useContext(Crowded);
  if(crowded&&!(trainer&&entry.state==='current'))
    return <a className="tl-far tl-dot" data-tone={trainer?entry.state:entry.claim?.species?'won':'open'} href={trainer?'#/trainer/'+encodeURIComponent(entry.trainer.id):'#/route/'+encodeURIComponent(entry.area.id)} style={{width:entry.width,height:HEIGHT}} title={trainer?entry.trainer.name:entry.area.name}/>;
  // Far out only split trainers and your current trainer keep their name; the rest become dots when crowded.
  const important=trainer&&(entry.state==='current'||SPLITS.some(sp=>sp.trainerIndex===entry.trainerIndex));
  return <a className="tl-far" data-kind={entry.kind} data-important={important||undefined} data-tone={trainer?entry.state:entry.claim?.species?'won':'open'} href={trainer?'#/trainer/'+encodeURIComponent(entry.trainer.id):'#/route/'+encodeURIComponent(entry.area.id)} style={{width:entry.width,height:HEIGHT}}>
    <span className="tl-far-inner">
      {trainer?<TrainerArt name={entry.trainer.name}/>:entry.claim?.species?<Sprite name={entry.claim.species} size={40}/>:<span className="tl-ball" aria-hidden="true"/>}
      <span>{trainer?entry.trainer.name:entry.area.name}</span>
    </span>
  </a>;
}
const SplitNode=memo(function SplitNode({data}) {
  return <div className="tl-split" data-alt={data.alt||undefined}><span className="tl-split-label">{data.name} · cap {data.cap}</span></div>;
});
/** The line running behind all cards, coloured up to your progress. */
const RailNode=memo(function RailNode({data}) {
  return <div className="tl-rail" style={{'--done':data.done+'%'}}/>;
});
/** A tinted band behind the trainers of an area with permanent weather (Run & Bun); each card names it. */
const FieldNode=memo(function FieldNode({data}) {
  return <div className="tl-field" data-kind={data.kind} title={data.label}/>;
});
const fieldOf=entry=>{const field=entry.trainer&&RNB_TRAINER_FIELDS[entry.trainer.id];return field?fieldSummary(field):undefined;};
const nodeTypes={entry:EntryNode,split:SplitNode,rail:RailNode,field:FieldNode};

/**
 * The visible part of the timeline, shared with the bar and the "back to current" cue. Kept out of
 * React state on purpose: moving the canvas must not re-render the cards (that made it lag).
 */
function createViewStore() {
  let view={x0:0,x1:1}, frame=0;
  const listeners=new Set();
  return {
    get:()=>view,
    subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},
    set:next=>{view=next;if(!frame)frame=requestAnimationFrame(()=>{frame=0;listeners.forEach(fn=>fn());});},
  };
}
function CurrentCue({store,progress,next,go}) {
  const view=useSyncExternalStore(store.subscribe,store.get);
  if(!next||(progress>=view.x0&&progress<=view.x1))return null;
  return <button className="tl-current-cue" onClick={()=>go(progress)}>{progress<view.x0?'← ':''}Back to {next.name}{progress>view.x1?' →':''}</button>;
}

function Canvas({run}) {
  const entries=useMemo(()=>buildEntries(run),[run]);
  const placed=useMemo(()=>layoutEntries(entries,GAP),[entries]);
  const total=totalWidth(placed);
  const next=nextTrainer(run), progress=progressX(placed,next?trainers.indexOf(next):-1);
  const marks=useMemo(()=>splitMarks(placed,SPLITS,GAP),[placed]);
  const bands=useMemo(()=>fieldBands(placed,fieldOf,GAP/3),[placed]);
  const nodes=useMemo(()=>[
    {id:'rail',type:'rail',position:{x:0,y:HEIGHT/2-3},data:{done:total?Math.min(100,progress/total*100):0},width:total,height:6,draggable:false,selectable:false,zIndex:-2},
    ...placed.map(({entry,x})=>({id:entry.key,type:'entry',position:{x,y:0},data:{entry,run},width:entry.width,height:HEIGHT,draggable:false,selectable:false,className:fieldOf(entry)?'has-field':undefined})),
    ...bands.map(band=>({id:'field-'+band.x,type:'field',position:{x:band.x,y:-FIELD_PAD},data:band,width:band.width,height:HEIGHT+2*FIELD_PAD,draggable:false,selectable:false,zIndex:-3})),
    ...marks.map((m,i)=>({id:'split-'+m.name,type:'split',position:{x:m.x,y:HEIGHT/2-20000},data:{...m,alt:i%2===1},width:2,height:40000,draggable:false,selectable:false,zIndex:-1})),
  ],[placed,marks,bands,run,progress,total]);
  const totalRef=useRef(0), countRef=useRef(1);
  totalRef.current=total;countRef.current=placed.length;
  const rf=useReactFlow(), wrap=useRef(), store=useMemo(createViewStore,[]), [level,setLevel]=useState('near'), [crowded,setCrowded]=useState(false);
  const saveTimer=useRef(), invRef=useRef(0), crowdRef=useRef(null);
  const update=useCallback(vp=>{
    const w=wrap.current?.clientWidth||1;
    clearTimeout(saveTimer.current);saveTimer.current=setTimeout(()=>remember('timeline',vp),200);
    store.set({x0:-vp.x/vp.zoom,x1:(w-vp.x)/vp.zoom});
    setLevel(levelFor(vp.zoom));
    // Far-out labels and split labels scale against the zoom so they stay readable.
    // Changed in ~12% steps: each change resizes every far-out label, so fewer changes = smoother zoom.
    const inv=Math.min(60,Math.pow(1.12,Math.round(Math.log(1/vp.zoom)/Math.log(1.12))));
    if(inv!==invRef.current){invRef.current=inv;wrap.current?.style.setProperty('--inv-zoom',inv.toFixed(3));}
    // Crowded when cards are closer than a name is wide.
    const crowded=vp.zoom*(totalRef.current/Math.max(1,countRef.current))<150;
    if(crowded!==crowdRef.current){crowdRef.current=crowded;setCrowded(crowded);}
  },[]);
  const go=useCallback((x,smooth=true)=>{
    const {zoom}=rf.getViewport(), w=wrap.current?.clientWidth||1, h=wrap.current?.clientHeight||1;
    rf.setViewport({x:-x*zoom+w/2,y:h/2-HEIGHT/2*zoom,zoom},{duration:smooth?350:0});
  },[rf]);
  // Start centred on the player's progress.
  // Coming back restores where you were; otherwise start centred on your progress.
  useEffect(()=>{const t=setTimeout(()=>{
    const saved=recall('timeline'), w=wrap.current?.clientWidth||1,h=wrap.current?.clientHeight||1,zoom=0.8;
    rf.setViewport(saved||{x:-progress*zoom+w/2,y:h/2-HEIGHT/2*zoom,zoom});update(rf.getViewport());
  },30);return()=>clearTimeout(t);},[]);
  // Stable props, so React Flow has nothing to update while you drag or zoom.
  const onMove=useCallback((_,vp)=>update(vp),[update]);
  const onInit=useCallback(i=>update(i.getViewport()),[update]);
  const onNodeClick=useCallback(e=>{const a=e.target.closest?.('a[href]');if(a){e.preventDefault();window.location.hash=a.getAttribute('href').slice(1);}},[]);
  const extent=useMemo(()=>[[-2000,-HEIGHT*4],[total+2000,HEIGHT*5]],[total]);
  return <div className="tl-view">
    <TimelineBar placed={placed} marks={marks} progress={progress} total={total} store={store} onGo={go} next={next}/>
    <div className="tl-canvas" ref={wrap} data-level={level}>
      <CurrentCue store={store} progress={progress} next={next} go={go}/>
      <Level.Provider value={level}><Crowded.Provider value={crowded}><ReactFlow nodes={nodes} edges={NO_EDGES} nodeTypes={nodeTypes} onMove={onMove}
        onNodeClick={onNodeClick} onInit={onInit}
        nodesDraggable={false} nodesConnectable={false} elementsSelectable={false} panOnDrag zoomOnScroll zoomOnPinch zoomOnDoubleClick={false}
        minZoom={0.04} maxZoom={1.4} onlyRenderVisibleElements={level!=="far"} className="dark"
        translateExtent={extent} proOptions={PRO}/></Crowded.Provider></Level.Provider>
    </div>
  </div>;
}
/** The full timeline: navigation bar on top, a canvas you drag and zoom below. */
export function TimelineView({run}) {
  return <ReactFlowProvider><Canvas run={run}/></ReactFlowProvider>;
}
export {SPLITS};
