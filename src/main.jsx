import {useEffect,useMemo,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {familyFor,natureTitle,natureTone,areas,areaFor,choices,claimKey,fields,gen,keyOf,nextTrainer,rosterFor,rosterMon,speciesFor,statLabels,trainers} from './catalog';
import {useBridge,useWorkspace} from './state';
import {attemptForSave,currentAttempt,observe,trackEncounters,updateRun} from './workspace';
import {recordBattle,revive} from './runEvents';
import {ProfileChip,ProfilesPage,RunNotices,useConfirm} from './profile-pages';
import {AreaIndex,Overview,RoutePage,Timeline,TrainerPage} from './run-pages';
import {Calculator,MovePicker,NumberField,safePokemon} from './calculator';
import {BattleLine,LivePage,Planner,observedEvents} from './battle-pages';
import {Heading,pathFor,Sprite,Tags} from './shared';
import {makeMon} from './engine';
import './style.css';

const menu=[['overview','Run overview'],['profiles','Profiles'],['timeline','Timeline'],['live','Live'],['calculator','Calculator'],['planner','Line planner'],['routes','Routes'],['team','Team & Box'],['stats','Run Stats']];
const location=()=>{try{const [page,id]=window.location.hash.slice(2).split('/');return {page:page||'overview',id:decodeURIComponent(id||'')};}catch{return {page:'overview',id:''};}};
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
    const outside=e=>{if(!drawer.current.contains(e.target)&&!handle.current.contains(e.target))setOpen(false);};
    document.addEventListener('keydown',keyboard);document.addEventListener('pointerdown',outside);
    return()=>{document.removeEventListener('keydown',keyboard);document.removeEventListener('pointerdown',outside);};
  },[open]);
  function pick(result){if(result){palette.current.close();go(result.page,result.id);}}
  return <><button type="button" className="shelf-handle" ref={handle} aria-expanded={open} aria-label={open?'Close navigation':'Open navigation'} onClick={()=>setOpen(v=>!v)}><span aria-hidden="true">☰</span></button>
    <aside className="drawer" data-open={open||undefined} inert={!open} ref={drawer}><nav aria-label="Main navigation">
      <button onClick={search}>Search <kbd>Ctrl K</kbd></button>{menu.map(([key,label])=><a key={key} href={pathFor(key)} aria-current={key===page?'page':undefined} onClick={()=>setOpen(false)}>{label}</a>)}
      <a href={pathFor('credits')} className="drawer-credits" onClick={()=>setOpen(false)}>Credits</a></nav></aside>
    <dialog ref={palette} aria-label="Search Pokémon Lyne" className="palette" onClick={e=>{if(e.currentTarget===e.target)e.currentTarget.close();}}>
      <div><input type="search" ref={input} placeholder="Search anything" aria-label="Search anything" value={query} onChange={e=>{setQuery(e.target.value);setActive(0);}}
        onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();pick(results[active]);}if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setActive(i=>Math.max(0,Math.min(results.length-1,i+(e.key==='ArrowDown'?1:-1))));}}}/>
        <div className="search-results">{results.map((r,i)=><button key={r.page+':'+(r.id||'')} data-highlight={i===active||undefined} onMouseEnter={()=>setActive(i)} onClick={()=>pick(r)}>{r.name}<small>{r.kind}</small></button>)}
        {!results.length&&<p className="muted">No results</p>}</div></div>
    </dialog></>;
}

function TeamPage({run,change}) {
  const [picked,pick]=useState(''),[selected,select]=useState(''),[confirm,dialog]=useConfirm();
  const mon=[...run.party,...run.box].find(m=>m.id===selected), inParty=run.party.some(m=>m.id===selected), p=safePokemon(mon);
  function add() {
    const newMon=makeMon(picked,'rnb',{level:5});
    change(r=>({...r,[r.party.length<6?'party':'box']:[...(r.party.length<6?r.party:r.box),newMon]}));select(newMon.id);
  }
  return <><Heading title="Team & Box"><MovePicker label="Add Pokémon" value={picked||'Choose Pokémon'} items={choices.species} onPick={pick}/><button disabled={!picked} onClick={add}>Add</button></Heading>
    <div className="pc"><section className="panel"><h2>Team</h2><div className="team-grid">{Array.from({length:6},(_,i)=>run.party[i]?<button key={i} data-dead={run.party[i].dead||undefined} onClick={()=>select(run.party[i].id)} aria-label={run.party[i].species} aria-pressed={selected===run.party[i].id}><Sprite name={run.party[i].species}/></button>:<span key={i}/>)}</div></section>
    <section className="panel"><h2>Box</h2><div className="box-grid">{Array.from({length:Math.max(30,run.box.length)},(_,i)=>run.box[i]?<button key={i} data-dead={run.box[i].dead||undefined} onClick={()=>select(run.box[i].id)} aria-label={run.box[i].species} aria-pressed={selected===run.box[i].id}><Sprite name={run.box[i].species}/></button>:<span key={i}/>)}</div></section></div>
    {mon&&<section className="panel stack section-gap"><header><div className="row"><Sprite name={mon.species} battle/><div><h2>{mon.nickname||mon.species}</h2><span>{mon.nickname?mon.species+' · ':''}{mon.ability}</span></div></div>
      {run.deaths?.[mon.id]&&<DeathNote death={run.deaths[mon.id]} onRevive={async()=>{
        if(await confirm(`Revive ${mon.nickname||mon.species}? Under Nuzlocke rules it stays dead. The death remains in the run history.`,'Revive',true))change(r=>revive(r,mon.id));
      }}/>}
      <button disabled={!inParty&&run.party.length>=6} onClick={()=>change(r=>inParty?{...r,party:r.party.filter(m=>m.id!==selected),box:[...r.box,mon]}:{...r,box:r.box.filter(m=>m.id!==selected),party:[...r.party,mon]})}>{inParty?'Move to box':'Move to team'}</button></header>
      <label>Level <NumberField label="Team Pokémon level" value={mon.level} min={1} max={100} change={level=>change(r=>{const k=inParty?'party':'box';return {...r,[k]:r[k].map(m=>m.id===selected?{...m,level,battleStats:undefined}:m)};})}/></label>
      <table className="stat-table"><thead><tr><th></th>{statLabels.map((k,i)=><th key={k} data-nature={natureTone(mon.nature,fields[i])} title={natureTitle(mon.nature,fields[i])}>{k}</th>)}</tr></thead><tbody><tr><th>Stat</th>{fields.map(k=><td key={k} data-nature={natureTone(mon.nature,k)}>{p?.rawStats[k]??'—'}</td>)}</tr><tr><th>IV</th>{fields.map(k=><td key={k}>{mon.ivs[k]}</td>)}</tr></tbody></table></section>}
  {dialog}</>;
}
function DeathNote({death,onRevive}) {
  const killer=death.killer;
  return <div className="death-note"><strong>Dead</strong><span>{killer?`${killer.species}${killer.move?' · '+killer.move:''}${killer.trainerName?' ('+killer.trainerName+')':''}`:'Cause not recorded'} · {new Date(death.at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})}</span><button className="minimal" onClick={onRevive}>Revive</button></div>;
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
    <li>dekzeh and documentation contributors · Run &amp; Bun, trainer and route catalogs</li>
    <li><a href="https://github.com/May8th1995/RBDex">RBDex</a> · Base PP data</li>
    <li>PokéAPI and Pokémon Showdown · Pokémon and trainer sprite references</li></ul></>;
}
function planFor(trainer,party) {
  return {mode:'rnb',team:party.length?structuredClone(party):[makeMon('Treecko','rnb',{level:5,moves:['Pound','Leer','','']})],
    foes:rosterFor(trainer).map(rosterMon),trainerName:trainer?.name,active:0,opponent:0,weather:'',terrain:'',doubles:!!trainer?.doubles,trickRoom:false,gravity:false,playerSide:{},foeSide:{},turn:1};
}
function App() {
  const store=useWorkspace();
  if(!store.ws)return <main className="loading" aria-busy="true"/>;
  return <Main store={store}/>;
}
function Main({store}) {
  const {ws,update}=store;
  const [{page,id},setPage]=useState(location);
  const attempt=currentAttempt(ws), run=attempt.run, feed=useBridge(!ws.settings.livePaused);
  const change=fn=>update(w=>updateRun(w,currentAttempt(w).id,fn));
  const setLive=on=>update(w=>({...w,settings:{...w.settings,livePaused:!on}}));
  const [crit,setCrit]=useState(false),[actions,setActions]=useState({}),[draft,setDraft]=useState(null);
  const [lineKey,setLineKey]=useState('free'),[selected,setSelected]=useState(null),[observed,setObserved]=useState([]);
  const liveLine=useRef({attemptId:null,nodes:[]});
  const live=feed.state, battle=live?.battle, next=nextTrainer(run);
  const matchTrainer=name=>trainers.find(t=>t.name===name||t.calculatorNames.some(n=>n.trim()===name));
  const keyFor=b=>matchTrainer(b?.trainerName)?.id || (b?.liveInfo?.battleType==='wild'?'wild:'+keyOf(b?.foes[b.opponent]?.species||''):'live');
  const liveKey=keyFor(battle);
  const planned=run.lines[lineKey]||[];
  useEffect(()=>{
    const listener=()=>{setPage(location());window.scrollTo(0,0);};
    window.addEventListener('hashchange',listener);return()=>window.removeEventListener('hashchange',listener);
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
        if(before)next=trackEncounters(next,lineAttempt,before,b,area&&claimKey(area));
        const trainer=matchTrainer(b.trainerName);
        next=updateRun(next,lineAttempt,r=>recordBattle(r,b,{
          areaKey:area&&claimKey(area),trainerId:trainer?.id,trainerName:trainer?.name||b.trainerName,
          trainerIndex:id=>trainers.findIndex(t=>t.id===id),
          isDupe:species=>[...r.party,...r.box,...Object.values(r.claims).filter(c=>c.outcome==='Caught')].some(m=>familyFor(m.species)===familyFor(species)),
        }));
        if(observation.phase==='outside'){finish();continue;}
        if(observation.phase!=='active'||b.emptyPlayer||b.emptyFoe||b.liveInfo?.updating)continue;
        const key=keyFor(b);
        const last=line.at(-1);
        if(last&&(last.battle.liveInfo?.session!==observation.session||last.key!==key||(last.battle.turn||1)>(b.turn||1)))finish();
        else if(last&&(last.battle.turn||1)===(b.turn||1))continue;
        const {box,pc,entryReport,...snapshot}=b;
        line=[...line,{id:'obs-'+observation.session+'-'+observation.sequence,key,battle:snapshot,events:line.length?observedEvents(line.at(-1).battle,b):[]}];
      }
      return next;
    });
    if(liveLine.current.nodes!==line||liveLine.current.attemptId!==lineAttempt){liveLine.current={attemptId:lineAttempt,nodes:line};setObserved(line);}
  },[feed.state,feed.label]);
  const following=!!battle && attempt.status==='active' && (!battle.liveInfo?.saveKey || battle.liveInfo.saveKey===attempt.saveKey);
  const displayRun=following&&battle.team.length ? {...run,party:battle.team,box:battle.box||run.box}:run;
  function openTrainer(trainer) {
    setDraft(planFor(trainer,displayRun.party));setLineKey(trainer?.id||'free');setSelected(null);setActions({});go('calculator');
  }
  function openLive(state) {
    setDraft(structuredClone(state));setLineKey(liveKey);setSelected(observed.at(-1)?.id||null);setActions({});go('calculator');
  }
  function load(node,key=lineKey) {
    setDraft(structuredClone(node.battle));setLineKey(key);setSelected(node.id);setActions({});go('calculator');
  }
  function add(nodes) {
    change(r=>({...r,lines:{...r.lines,[lineKey]:[...(r.lines[lineKey]||[]),...nodes]}}));setActions({});
  }
  useEffect(()=>{if(page==='calculator'&&!draft)openTrainer(next);},[page]);
  const trainer=page==='trainer'&&trainers.find(t=>t.id===id), area=page==='route'&&areas.find(a=>a.id===id);
  let body;
  if(page==='overview')body=<Overview run={displayRun}/>;
  else if(page==='routes')body=<AreaIndex/>;
  else if(page==='timeline')body=<Timeline run={displayRun}/>;
  else if(trainer)body=<TrainerPage key={id} trainer={trainer} run={displayRun} change={change} openCalculator={openTrainer}/>;
  else if(area)body=<RoutePage key={id} area={area} run={displayRun} change={change}/>;
  else if(page==='team')body=<TeamPage run={run} change={change}/>;
  else if(page==='live')body=<LivePage {...{feed,change,crit,setCrit,observed,setLive}} useLive={!ws.settings.livePaused} run={displayRun} openCalculator={openLive} planned={run.lines[liveKey]||[]} load={node=>load(node,liveKey)}/>;
  else if(page==='calculator')body=<Calculator battle={draft} onChange={setDraft} {...{crit,setCrit,actions,setActions}}>
    <Planner {...{observed:lineKey===liveKey?observed:[],planned,selected,actions,crit}} battle={draft} onAppend={add} load={load}/></Calculator>;
  else if(page==='planner')body=<><Heading title="Line planner"><a className="button" href={pathFor('calculator')}>Calculator</a></Heading>
    {!Object.keys(run.lines).length&&!Object.keys(run.recorded).length&&<span className="muted">No battle lines</span>}
    {Object.entries(run.lines).map(([key,nodes])=><section className="panel section-gap" key={key}><h2>{trainers.find(t=>t.id===key)?.name||'Battle plan'}</h2><BattleLine planned={nodes} onLoad={node=>load(node,key)}/></section>)}
    {Object.entries(run.recorded).reverse().map(([key,nodes])=><section className="panel section-gap" key={key}><h2>{nodes[0].battle.trainerName||nodes[0].battle.foes[0]?.species||'Recorded battle'}</h2>
      <BattleLine observed={nodes} planned={(run.lines[nodes[0].key]||[]).filter(n=>nodes.some(obs=>obs.id===n.parent))} onLoad={node=>load(node,nodes[0].key)}/></section>)}</>;
  else if(page==='stats')body=<><Heading title="Run Stats"/><div className="fact-grid">{[['Trainer wins',Object.keys(run.wins).length],['Caught',Object.values(run.claims).filter(c=>c.outcome==='Caught').length],['Missed',Object.values(run.claims).filter(c=>c.outcome==='Failed').length]].map(([text,num])=><div className="panel" key={text}><strong>{num}</strong><h2>{text}</h2></div>)}</div></>;
  else if(page==='profiles')body=<ProfilesPage ws={ws} update={update} replace={store.replace}/>;
  else if(page==='credits')body=<Credits/>;
  else if(['pokemon','item'].includes(page)&&id)body=<ReferencePage {...{page}} name={id}/>;
  else body=<Heading title="Page unavailable"><a href={pathFor('overview')}>Run overview</a></Heading>;
  return <><header className="shell"><a href={pathFor('overview')} aria-label="Pokemon Lyne overview">Pokemon L<span>Y</span>ne</a><ProfileChip ws={ws} live={feed.label!=='Connected'||!battle?'off':following?'tracking':'elsewhere'}/></header>
    <Navigation page={page}/><main><RunNotices ws={ws} update={update} status={store.status} dismissNotice={store.dismissNotice} battle={battle}/>{body}</main></>;
}
createRoot(document.getElementById('app')).render(<App/>);
