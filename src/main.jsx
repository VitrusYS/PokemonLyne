import {lazy,Suspense,useEffect,useMemo,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {effectiveness,familyFor,natureTitle,natureTone,areas,areaFor,choices,claimKey,fields,gen,keyOf,nextTrainer,rosterFor,rosterMon,speciesFor,statLabels,trainers} from './catalog';
import {useBridge,useWorkspace} from './state';
import {recordVisit,remember,usePrevious} from './trail';
import {setNodeBattle} from './lyne';
import {activeProfile,attemptForSave,correctionOf,currentAttempt,findAttempt,observe,trackEncounters,undoCorrection,updateLynes,updateRun} from './workspace';
import {RuleNotices,UndoToast} from './rule-notices';
import {ConnectionNotice,useConnectionWatch} from './connection-notice';
import {recordBattle,recordLevelUps,revive} from './runEvents';
import {looksLikeCrit} from './critEstimate';
import {ProfileChip,ProfilesPage,RunNotices,useConfirm} from './profile-pages';
import {StatsPage} from './stats-page';
import {TeamPage} from './team-page';
import {addLyne,appendTurns,lyneEditor,lyneForKey,lyneUpdater} from './planner/ops';
import {planFor} from './planner/planFor';
import {Overview,Timeline} from './run-pages';
import {AreaIndex,RoutePage,TrainerPage} from './place-pages';
import {Calculator,MovePicker,NumberField,safePokemon} from './calculator';
import {BattleLine,LivePage,Planner,observedEvents} from './battle-pages';
import {Heading,pathFor,Sprite,Tags} from './shared';
// Planner styles stay in the main stylesheet, before the app styles, so the cascade is the same as before the split.
import '@xyflow/react/dist/style.css';
import './planner/planner.css';
import './style.css';

// The planner canvas (React Flow, learnsets) loads only when its tab is opened.
const PlannerPage=lazy(()=>import('./planner/PlannerPage').then(m=>({default:m.PlannerPage})));

// Menu groups (shown with space between them, no headings): the run, battles, your Pokémon and results, profiles.
const menuGroups=[[['overview','Run overview'],['timeline','Timelyne'],['routes','Routes']],[['live','Live'],['calculator','Calculator'],['planner','Lyne planner']],[['team','Team & Box'],['stats','Run Stats']],[['profiles','Profiles']]];
const menu=menuGroups.flat();
const location=()=>{try{const [page,id,sub]=window.location.hash.slice(2).split('/');return {page:page||'overview',id:decodeURIComponent(id||''),sub:decodeURIComponent(sub||'')};}catch{return {page:'overview',id:'',sub:''};}};
const go=(page,id)=>{window.location.hash=pathFor(page,id);};
const navIndex=[...menu.map(([page,name])=>({page,name,kind:'Page'})),
  ...trainers.map(t=>({page:'trainer',name:t.name,id:t.id,kind:t.location})),
  ...areas.map(a=>({page:'route',name:a.name,id:a.id,kind:'Route'})),
  ...choices.species.map(s=>({page:'pokemon',name:s,id:s,kind:'Pokémon'})),
  ...choices.items.map(s=>({page:'item',name:s,id:s,kind:'Item'}))];
function Navigation({page}) {
  const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[active,setActive]=useState(0);
  const drawer=useRef(),handle=useRef(),palette=useRef(),input=useRef();
  const results=useMemo(()=>{
    const words=query.trim().toLowerCase().split(/\s+/);
    return navIndex.filter(v=>words.every(w=>(v.name+' '+v.kind).toLowerCase().includes(w))).slice(0,12);
  },[query]);
  function search() {
    setOpen(false);setQuery('');setActive(0);
    if(!palette.current.open)palette.current.showModal();
    input.current.focus();
  }
  useEffect(()=>{
    const keyboard=e=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();if(palette.current.open)palette.current.close();else search();}
      if(e.key==='Escape'&&open){setOpen(false);handle.current.focus();}
    };
    document.addEventListener('keydown',keyboard);
    return()=>document.removeEventListener('keydown',keyboard);
  },[open]);
  // The drawer takes the left side of the window and pushes the page to the right.
  useEffect(()=>{document.body.toggleAttribute('data-nav-open',open);},[open]);
  function pick(result){if(result){palette.current.close();go(result.page,result.id);}}
  return <><button type="button" className="shelf-handle" ref={handle} aria-expanded={open} aria-label={open?'Close navigation':'Open navigation'} onClick={()=>setOpen(v=>!v)}><span aria-hidden="true">☰</span></button>
    <aside className="drawer" data-open={open||undefined} inert={!open} ref={drawer}><nav aria-label="Main navigation">
      <button className="drawer-search" onClick={search}>Search <kbd>Ctrl K</kbd></button>
      {menuGroups.map((group,i)=><div className="drawer-group" key={i}>{group.map(([key,label])=><a key={key} href={pathFor(key)} aria-current={key===page?'page':undefined} onClick={()=>setOpen(false)}>{label}</a>)}</div>)}
      <a href={pathFor('credits')} className="drawer-credits" onClick={()=>setOpen(false)}>Credits</a></nav></aside>
    <dialog ref={palette} aria-label="Search Pokémon Lyne" className="palette" onClick={e=>{if(e.currentTarget===e.target)e.currentTarget.close();}}>
      <div><input type="search" ref={input} placeholder="Search anything" aria-label="Search anything" value={query} onChange={e=>{setQuery(e.target.value);setActive(0);}}
        onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();pick(results[active]);}if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setActive(i=>Math.max(0,Math.min(results.length-1,i+(e.key==='ArrowDown'?1:-1))));}}}/>
        <div className="search-results">{results.map((r,i)=><button key={r.page+':'+(r.id||'')} data-highlight={i===active||undefined} onMouseEnter={()=>setActive(i)} onClick={()=>pick(r)}>{r.name}<small>{r.kind}</small></button>)}
        {!results.length&&<p className="muted">No results</p>}</div></div>
    </dialog></>;
}

/** Name of a page from its address, for "Back to …". */
function pageLabel(hash) {
  const [page,id]=hash.replace(/^#\//,'').split('/').map(decodeURIComponent);
  if(page==='trainer')return trainers.find(t=>t.id===id)?.name||'trainer';
  if(page==='route')return areas.find(a=>a.id===id)?.name||'route';
  if(id&&['pokemon','item'].includes(page))return id;
  return menu.find(([key])=>key===page)?.[1]||(page==='credits'?'Credits':'Run overview');
}
function BackButton({page}) {
  const prev=usePrevious(page);
  if(!prev)return null;
  return <button type="button" className="back-button" onClick={()=>window.history.back()} title={'Back to '+pageLabel(prev.hash)+' (where you left off)'}>
    <span aria-hidden="true">←</span> <span className="back-to">{pageLabel(prev.hash)}</span></button>;
}
function ReferencePage({page,name}) {
  const isPokemon=page==='pokemon', spec=isPokemon?speciesFor(name):null;
  const links=areas.filter(a=>isPokemon ? a.methods.some(m=>m.slots.some(s=>keyOf(speciesFor(s.species)?.name||s.species)===keyOf(name)))||a.specials.some(s=>keyOf(s.species)===keyOf(name)) : a.items.some(item=>keyOf(item.name)===keyOf(name)));
  return <><Heading title={name}/>{spec&&<div className="row reference-mon"><Sprite name={name} battle/><Tags items={spec.types}/></div>}
    <div className="route-index">{links.map(a=><a className="tile" href={pathFor('route',a.id)} key={a.id}>{a.name}</a>)}</div>{!links.length&&<span className="muted">No locations listed</span>}</>;
}
function Credits() {
  return <><Heading title="Credits"/><ul className="credits"><li><a href="https://rnbcalc.sylmar.dev/">PrincessSylmar and contributors</a> · Run &amp; Bun mechanics and AI</li>
    <li><a href="https://github.com/smogon/damage-calc">Smogon calculator contributors</a> · Damage calculation</li>
    <li>dekzeh and documentation contributors · Run &amp; Bun trainer and route catalogs, learnsets, abilities and evolutions</li>
    <li><a href="https://github.com/May8th1995/RBDex">RBDex</a> · Base PP data</li>
    <li>PokéAPI and Pokémon Showdown · Pokémon and trainer sprite references</li>
    <li><a href="https://github.com/smogon/pokemon-showdown">Pokémon Showdown</a> · Gender ratios</li></ul></>;
}
function App() {
  const store=useWorkspace();
  if(!store.ws)return <main className="loading" aria-busy="true"/>;
  return <Main store={store}/>;
}
function Main({store}) {
  const {ws,update}=store;
  const [{page,id,sub},setPage]=useState(location);
  const attempt=currentAttempt(ws), run=attempt.run, feed=useBridge(!ws.settings.livePaused);
  const connection=useConnectionWatch(feed,!ws.settings.livePaused);
  const [undo,setUndo]=useState(null);
  /** With a label, the change is a manual correction the player can undo for a few seconds. */
  const change=(fn,label)=>update(w=>{
    const attemptId=currentAttempt(w).id, before=currentAttempt(w).run, next=updateRun(w,attemptId,fn);
    const after=currentAttempt(next).run;
    if(label&&after!==before)setUndo({label,attemptId,correction:correctionOf(before,after)});
    return next;
  });
  const revert=()=>{if(undo?.restore)update(undo.restore);else if(undo)update(w=>findAttempt(w,undo.attemptId)?updateRun(w,undo.attemptId,r=>undoCorrection(r,undo.correction)):w);setUndo(null);};
  const updateLyne=lyneUpdater(update,setUndo);
  const [confirm,confirmDialog]=useConfirm();
  const setLive=on=>update(w=>({...w,settings:{...w.settings,livePaused:!on}}));
  const [crit,setCrit]=useState(false),[actions,setActions]=useState({}),[draft,setDraft]=useState(null);
  const [calcTarget,setCalcTarget]=useState(null);
  const [lineKey,setLineKey]=useState('free'),[selected,setSelected]=useState(null),[observed,setObserved]=useState([]);
  const liveLine=useRef({attemptId:null,nodes:[]});
  const live=feed.state, battle=live?.battle, next=nextTrainer(run);
  const matchTrainer=name=>trainers.find(t=>t.name===name||t.calculatorNames.some(n=>n.trim()===name));
  const keyFor=b=>matchTrainer(b?.trainerName)?.id || (b?.liveInfo?.battleType==='wild'?'wild:'+keyOf(b?.foes[b.opponent]?.species||''):'live');
  const liveKey=keyFor(battle);
  const activeLyne=lyneForKey(ws,lineKey), liveLyne=lyneForKey(ws,liveKey);
  const planned=activeLyne?.nodes||[];
  useEffect(()=>{
    const listener=()=>{
      const back=recordVisit();
      setPage(location());
      // Coming back restores where you were; a new page starts at the top.
      const y=back?back.scroll:0;
      requestAnimationFrame(()=>requestAnimationFrame(()=>window.scrollTo(0,y)));
    };
    recordVisit();
    let timer;
    const onScroll=()=>{clearTimeout(timer);timer=setTimeout(()=>remember('scroll',window.scrollY),150);};
    window.addEventListener('scroll',onScroll,{passive:true});
    window.addEventListener('hashchange',listener);return()=>{window.removeEventListener('hashchange',listener);window.removeEventListener('scroll',onScroll);};
  },[]);
  useEffect(()=>{setActions({});},[crit]);
  useEffect(()=>{
    const observations=feed.drainObservations();
    if(!observations.length)return;
    const playerName=feed.state?.saveIdentity?.playerName;
    let {attemptId:lineAttempt,nodes:line}=liveLine.current;
    update(w=>{
      let next=w;
      const finish=()=>{
        if(line.length&&lineAttempt)next=updateRun(next,lineAttempt,r=>({...r,recorded:{...r.recorded,[line[0].id]:line}}));
        line=[];
      };
      for(const observation of observations){
        const b=observation.battle;
        const before=b.liveInfo?.saveKey?attemptForSave(next,b.liveInfo.saveKey)?.attempt.run:currentAttempt(next).run;
        const routed=observe(next,b,Date.now(),playerName);
        next=routed.ws;
        if(!routed.recording||!routed.attemptId){finish();lineAttempt=null;continue;}
        if(lineAttempt!==routed.attemptId){finish();lineAttempt=routed.attemptId;}
        const area=areaFor(b.liveInfo?.location?.areaName || b.liveInfo?.observedArea || '');
        if(area)next=updateRun(next,lineAttempt,r=>r.visited[claimKey(area)]?r:{...r,visited:{...r.visited,[claimKey(area)]:true}});
        const owned=run=>[...run.party,...run.box,...Object.values(run.claims).filter(c=>c.outcome==='Caught')];
        if(before)next=trackEncounters(next,lineAttempt,before,b,area&&claimKey(area),Date.now(),species=>owned(before).some(m=>familyFor(m.species)===familyFor(species)));
        if(before)next=updateRun(next,lineAttempt,r=>recordLevelUps(r,before.party,{areaKey:area&&claimKey(area)}));
        const trainer=matchTrainer(b.trainerName);
        next=updateRun(next,lineAttempt,r=>recordBattle(r,b,{
          areaKey:area&&claimKey(area),trainerId:trainer?.id,trainerName:trainer?.name||b.trainerName,
          trainerIndex:id=>trainers.findIndex(t=>t.id===id),
          effectiveness,
          isCrit:looksLikeCrit,
          isDupe:species=>owned(r).some(m=>familyFor(m.species)===familyFor(species)),
        }));
        if(observation.phase==='outside'){finish();continue;}
        if(observation.phase!=='active'||b.emptyPlayer||b.emptyFoe||b.liveInfo?.updating)continue;
        const key=keyFor(b);
        const last=line.at(-1);
        if(last&&(last.battle.liveInfo?.session!==observation.session||last.key!==key||(last.battle.turn||1)>(b.turn||1)))finish();
        else if(last&&(last.battle.turn||1)===(b.turn||1))continue;
        const {box,pc,entryReport,...snapshot}=b;
        line=[...line,{id:'obs-'+observation.session+'-'+observation.sequence,key,at:Date.now(),battle:snapshot,events:line.length?observedEvents(line.at(-1).battle,b):[]}];
      }
      return next;
    });
    if(liveLine.current.nodes!==line||liveLine.current.attemptId!==lineAttempt){liveLine.current={attemptId:lineAttempt,nodes:line};setObserved(line);}
  },[feed.state,feed.label]);
  const following=!!battle && attempt.status==='active' && (!battle.liveInfo?.saveKey || battle.liveInfo.saveKey===attempt.saveKey);
  const displayRun=following&&battle.team.length ? {...run,party:battle.team,box:battle.pc?.status==='complete'?battle.box??[]:run.box}:run;
  function openTrainer(trainer) {
    setCalcTarget(null);setDraft(planFor(trainer,displayRun.party));setLineKey(trainer?.id||'free');setSelected(null);setActions({});go('calculator');
  }
  function openLive(state) {
    setCalcTarget(null);setDraft(structuredClone(state));setLineKey(liveKey);setSelected(observed.at(-1)?.id||null);setActions({});go('calculator');
  }
  function load(node,key=lineKey) {
    setCalcTarget(null);setDraft(structuredClone(node.battle));setLineKey(key);setSelected(node.id);setActions({});go('calculator');
  }
  /** Planned turns go into the lyne for this fight; the first one creates (and loads) that lyne. */
  function add(nodes) {
    if(activeLyne?.readOnly){
      // Planning from a recorded fight starts a new lyne at that moment; the recording stays as it was.
      const from=activeLyne.nodes.find(n=>n.id===selected);
      let created;
      update(w=>{
        const r=addLyne(w,{name:activeLyne.name.replace(/ \(recorded\)$/,'')+(from?' from '+(from.title||'a recorded turn').toLowerCase():''),trainerId:activeLyne.trainerId,battle:structuredClone(draft)});
        created=r.lyne;
        return updateLynes(r.ws,activeProfile(r.ws).id,ls=>ls.map(l=>l.id===r.lyne.id?appendTurns(l,nodes.map(n=>({...n,parent:'start'}))):l));
      });
      if(created){setLineKey(created.id);setSelected(null);}
    }
    else if(activeLyne)updateLyne(activeLyne.id,l=>appendTurns(l,nodes));
    else update(w=>{
      const name=trainers.find(t=>t.id===lineKey)?.name||(lineKey.startsWith('wild:')?'Wild '+lineKey.slice(5):draft?.trainerName||'Battle plan');
      const r=addLyne(w,{name,trainerId:lineKey,battle:structuredClone(draft)});
      return updateLynes(r.ws,activeProfile(r.ws).id,ls=>ls.map(l=>l.id===r.lyne.id?appendTurns(l,nodes):l));
    });
    setActions({});
  }
  function planFrom(lyne,nodeId) {
    const node=nodeId==='start'?null:lyne.nodes.find(n=>n.id===nodeId);
    setCalcTarget(lyne.readOnly?null:{lyneId:lyne.id,nodeId:node?node.id:'start',title:node?.title||(node?'Turn '+(node.battle.turn??''):'Start')});
    setDraft(structuredClone(node?node.battle:lyne.start.battle));setLineKey(lyne.id);setSelected(node?node.id:null);setActions({});go('calculator');
  }
  const alive=list=>list.filter(m=>!m.dead&&!run.deaths?.[m.id]);
  useEffect(()=>{if(page==='calculator'&&!draft)openTrainer(next);},[page]);
  const trainer=page==='trainer'&&trainers.find(t=>t.id===id), area=page==='route'&&areas.find(a=>a.id===id);
  // Level 3: a turn opened from the planner is edited in the calculator with full control; changes go back into the lyne.
  const editDraft=b=>{setDraft(b);if(calcTarget)updateLyne(calcTarget.lyneId,l=>l.readOnly?l:setNodeBattle(l,calcTarget.nodeId,b,Date.now()));};
  const targetLyne=calcTarget&&lyneForKey(ws,calcTarget.lyneId);
  let body;
  if(page==='overview')body=<Overview run={displayRun} change={change}/>;
  else if(page==='routes')body=<AreaIndex/>;
  else if(page==='timeline')body=<Timeline run={displayRun} change={change}/>;
  else if(trainer)body=<TrainerPage key={id} trainer={trainer} run={displayRun} change={change} openCalculator={openTrainer} focus={sub} openTurn={node=>load(node,trainer.id)}/>;
  else if(area)body=<RoutePage key={id} area={area} run={displayRun} change={change} focus={sub} openTurn={node=>load(node,node.key)}/>;
  else if(page==='team')body=<TeamPage run={run} change={change}/>;
  else if(page==='live')body=<LivePage feed={connection.feed} {...{change,crit,setCrit,observed,setLive}} edit={lyneEditor(updateLyne,liveLyne?.id)} useLive={!ws.settings.livePaused} run={displayRun} openCalculator={openLive} planned={liveLyne?.nodes||[]} lyne={liveLyne} load={node=>load(node,liveKey)}/>;
  else if(page==='calculator')body=<>{targetLyne&&<p className="calc-target" role="status"><span>Editing <b>{calcTarget.title}</b> of “{targetLyne.name}”. Changes are saved to the plan.</span><a className="button" href={pathFor('planner')}>Back to planner</a></p>}
    <Calculator battle={draft} onChange={editDraft} {...{crit,setCrit,actions,setActions}}>
    <Planner {...{observed:lineKey===liveKey?observed:[],planned,selected,actions,crit}} edit={lyneEditor(updateLyne,activeLyne?.id)} battle={draft} onAppend={add} load={load}/></Calculator></>;
  else if(page==='planner')body=<Suspense fallback={<p className="muted">Loading planner…</p>}><PlannerPage {...{ws,update,setUndo,planFrom,confirm}} party={alive(displayRun.party)} box={alive(displayRun.box||[])}/></Suspense>;
  else if(page==='stats')body=<StatsPage ws={ws}/>;
  else if(page==='profiles')body=<ProfilesPage ws={ws} update={update} replace={store.replace}/>;
  else if(page==='credits')body=<Credits/>;
  else if(['pokemon','item'].includes(page)&&id)body=<ReferencePage {...{page}} name={id}/>;
  else body=<Heading title="Page unavailable"><a href={pathFor('overview')}>Run overview</a></Heading>;
  return <><header className="shell"><div className="shell-left"><a href={pathFor('overview')} aria-label="Pokemon Lyne overview">Pokemon L<span>Y</span>ne</a></div><ProfileChip ws={ws} live={feed.label!=='Connected'||!battle?'off':following?'tracking':'elsewhere'}/></header>
    <Navigation page={page}/><main className={page==='planner'?'full-tab':undefined}>{page!=='planner'&&<BackButton page={page+'/'+id+'/'+sub}/>}<RunNotices ws={ws} update={update} status={store.status} dismissNotice={store.dismissNotice} battle={battle}/>
      <ConnectionNotice watch={connection.watch} dismiss={connection.dismiss}/>
      <RuleNotices run={displayRun} change={change} active={attempt.status==='active'}/>{body}</main>
    <UndoToast undo={undo} onUndo={revert} onClose={()=>setUndo(null)}/>{confirmDialog}</>;
}
createRoot(document.getElementById('app')).render(<App/>);
