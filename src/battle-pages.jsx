import {WildPanel} from './wild-panel';
import {useState} from 'react';
import {battleSignature,resolveTurn} from './turns';
import {battleSpeeds} from './engine';
import {areaFor,claimKey,familyFor,keyOf,nextTrainer,slotsByRate} from './catalog';
import {activeMon,aiOdds,BattleBar,Conditions,matchMoves,formatOdds,Result,safePokemon} from './calculator';
import {Heading,ItemArt,Sprite,Tags,colorStyle,pathFor} from './shared';

export function observedEvents(from,to) {
  return ['player','foe'].flatMap(side=>{
    const before=activeMon(from,side), after=activeMon(to,side);
    if(!before || !after)return [];
    const events=[];
    if(before.id!==after.id || before.species!==after.species)events.push(after.species+' switched in');
    if(after.previousMove && (before.previousMove!==after.previousMove || before.pp?.some((n,i)=>after.pp?.[i]!==n)))
      events.push(after.species+' · '+after.previousMove);
    const a=safePokemon(before)?.originalCurHP,b=safePokemon(after)?.originalCurHP;
    if(before.id===after.id && a!==undefined && b!==undefined && a!==b)events.push(after.species+' · '+a+' → '+b+' HP');
    return events;
  });
}
export function BattleLine({observed=[],planned=[],selected,onLoad}) {
  const [events,setEvents]=useState(null);
  function nodes(line) {
    return line.map((node,index)=>{
      const player=activeMon(node.battle,'player'),foe=activeMon(node.battle,'foe');
      return <div className="turn-fragment" key={node.id}>
        {(index>0||node.parent)&&<button className="turn-edge" onFocus={()=>setEvents(node.events)} onMouseEnter={()=>setEvents(node.events)} onClick={()=>setEvents(node.events)} aria-label="Inspect turn events">Turn {(node.battle.turn||2)-1}</button>}
        <button className="turn-node" aria-pressed={selected===node.id} onClick={()=>onLoad(node)}>
          <strong>{node.battle.turn>1?'After turn '+(node.battle.turn-1):'Battle start'}</strong>
          <span>{player&&<Sprite name={player.species}/>} {safePokemon(player)?.originalCurHP??'—'} · {foe&&<Sprite name={foe.species}/>} {safePokemon(foe)?.originalCurHP??'—'}</span>
        </button>
      </div>;
    });
  }
  const branches=new Map();
  for(const node of planned) branches.set(node.parent||'start',[...(branches.get(node.parent||'start')||[]),node]);
  return <section className="battle-line"><header className="row"><h2>Battle line</h2></header>
    {!observed.length&&!planned.length&&<p className="muted">No turns recorded</p>}
    <div className="line-viewport">
      {observed.length>0&&<div className="turn-lane" aria-label="Recorded turns">{nodes(observed)}</div>}
      {[...branches].map(([parent,line])=><div className="turn-lane planned" key={parent} aria-label="Planned branches">{nodes(line)}</div>)}
    </div>{events&&<ol className="turn-events">{events.length?events.map((text,i)=><li key={i}>{text}</li>):<li>No recorded changes</li>}</ol>}
  </section>;
}

const actionOptions = (battle,side,action,crit) => {
  const base={move:'',critical:false,manualDamage:0,note:''};
  if(action.kind==='switch')return [{...base,outcome:'switch',switchIndex:action.index}];
  const move=activeMon(battle,side).moves[action.slot], result=matchMoves(battle,side,crit)[action.slot];
  if(!move || !result) return [];
  if(!action.range || !result.rolls.length)return [{...base,move,critical:crit,outcome:'max'}];
  return [...new Set(action.range)].map(roll=>({...base,move,critical:crit,outcome:'max',rollIndex:result.rolls.indexOf(roll)})).filter(a=>a.rollIndex>=0);
};
export function planTurn(battle,actions,crit) {
  if (!actions.player || !actions.foe) return {result:[],error:'Choose one action on each side.'};
  const plans=new Map(), errors=[];
  const clean={...battle,liveInfo:undefined};
  for (const player of actionOptions(clean,'player',actions.player,crit)) {
    for (const foe of actionOptions(clean,'foe',actions.foe,crit)) {
      try {
        const turn=resolveTurn(clean,{player,foe,first:'auto',remaining:clean.effectTurns||{}});
        if(turn.error){errors.push(turn.error);continue;}
        plans.set(battleSignature(turn.battle),{battle:turn.battle,events:turn.events.map(e=>e.text).concat(turn.warnings)});
      } catch (error) {errors.push(error.message);}
    }
  }
  return {result:[...plans.values()],error: errors[0] || (plans.size?'':'Pick a current damage roll.')};
}
export function Planner({battle,observed,planned,selected,actions,crit,onAppend,load}) {
  const [error,setError]=useState('');
  function append() {
    const resolved=planTurn(battle,actions,crit);
    setError(resolved.error);
    if(resolved.result.length)onAppend(resolved.result.map(node=>({...node,id:crypto.randomUUID(),parent:selected})));
  }
  return <><div className="row planner-controls"><button className="primary" type="button" disabled={!actions.player||!actions.foe} onClick={append}>Add planned turn</button>
    {error&&<span role="status" className="error">{error}</span>}</div><BattleLine {...{observed,planned,selected}} onLoad={load}/></>;
}

function LiveMon({battle,side,swap,setSwap}) {
  const player=side==='player', mon=activeMon(battle,side), p=safePokemon(mon);
  const members=player?battle.team:battle.foes;
  if(!mon || !p)return <div/>;
  return <section className="live-mon">
    <div className="row identity"><Sprite name={mon.species} battle/><div><h2>{mon.species}</h2><Tags items={[...p.types,'Lv. '+mon.level]}/></div></div>
    <div className="row"><span>{mon.ability}</span><span title={mon.item}><ItemArt name={mon.item}/></span></div>
    <small>{p.originalCurHP} / {p.maxHP()} HP</small><progress aria-label={mon.species+' HP'} max={p.maxHP()} value={p.originalCurHP}/>
    <Conditions battle={battle} side={side}/>
    <div className="team-tabs combat-tabs">{members.map((m,i)=>{
      const ch=safePokemon(m);
      return player?<button key={i} aria-label={'Preview switch to '+m.species} disabled={i===battle.active||!m.hp} aria-pressed={swap===i} onClick={()=>setSwap(swap===i?null:i)}><Sprite name={m.species}/><ItemArt name={m.item}/><progress max={ch?.maxHP()||1} value={ch?.originalCurHP||0}/></button>:
        <div className="foe-member" key={i}><Sprite name={m.species}/><ItemArt name={m.item}/><progress max={ch?.maxHP()||1} value={ch?.originalCurHP||0}/></div>;
    })}</div>
  </section>;
}
function LuaSetup() {
  const [copied,setCopied]=useState(false);
  const command=typeof __LUA_COMMAND__==='string'?__LUA_COMMAND__:'';
  return <section className="panel stack lua-setup">
    <h2>Connect your game</h2>
    <span className="muted">In mGBA open your Run &amp; Bun ROM, then Tools → Scripting, and paste this line into the console:</span>
    {command&&<div className="row"><code>{command}</code><button onClick={()=>navigator.clipboard?.writeText(command).then(()=>{setCopied(true);setTimeout(()=>setCopied(false),2000);})}>{copied?'Copied':'Copy'}</button></div>}
  </section>;
}
export function LivePage({feed,run,change,crit,setCrit,openCalculator,observed,planned,load,useLive,setLive}) {
  const [swap,setSwap]=useState(null);
  const battle=feed.state?.battle;
  const area=areaFor(battle?.liveInfo?.location?.areaName || battle?.liveInfo?.observedArea||'');
  const live=feed.state?.phase==='active'&&!battle?.emptyFoe&&!battle?.emptyPlayer;
  const next=nextTrainer(run);
  const foe=live&&activeMon(battle,'foe');
  const wild=live&&battle.liveInfo?.battleType==='wild';
  const [ownSpeed,foeSpeed]=live?battleSpeeds(battle):[];
  const switchBattle=live && Number.isInteger(swap) && battle.team[swap]?.hp>0 ? {...battle,active:swap}:null;
  return <><Heading title={live?(wild?'Wild encounter':'Live Battle'):'Live'}><span className="connection" role="status">{feed.label}</span></Heading>
    <BattleBar crit={crit} setCrit={setCrit}>{live?<button onClick={()=>openCalculator(battle)}>Switch to calculator</button>:
      <button onClick={()=>setLive(!useLive)}>{useLive?'Pause live tracking':'Resume live tracking'}</button>}</BattleBar>
    {live?<>{wild?<WildPanel battle={battle} run={run} area={area} claim={area&&run.claims[claimKey(area)]}/>
      :<div className="row live-context"><strong>{battle.trainerName||'Trainer battle'}</strong><span>{'Turn '+(battle.turn||1)}</span></div>}
      <div className={'live-scene'+(battle.weather==='Rain'?' rain':'')}>
        <Tags items={[battle.weather,battle.terrain&&battle.terrain+' Terrain',battle.trickRoom&&'Trick Room']}/>
        <div className="calc-columns"><LiveMon {...{battle,swap,setSwap}} side="player"/><LiveMon {...{battle,swap,setSwap}} side="foe"/></div>
        <div className="row speed"><strong>{Number.isFinite(ownSpeed)?ownSpeed:'—'}</strong><span>Speed</span><strong>{Number.isFinite(foeSpeed)?foeSpeed:'—'}</strong></div>
      </div>
      <div className="calc-columns live-results">{['player','foe'].map(side=>{
        const odds=side==='foe'&&!wild?aiOdds(battle):[];
        return <div key={side}><h2>{side==='player'?'Your moves':'Opponent moves'}</h2>
          {matchMoves(battle,side,crit).filter(Boolean).map(row=><div className="move-result" style={colorStyle(row.type)} data-crit={crit&&row.max>0||undefined} key={row.slot}>
            <span>{row.name}<small>{row.pp??'—'} PP</small></span><Result row={row}/>
            {side==='foe'&&!wild&&<span className="ai" title="Estimated AI move choice">{formatOdds(odds.find(o=>o.slot===row.slot&&!o.unavailable)?.probability)}</span>}
          </div>)}</div>;
      })}</div>
      {switchBattle&&<section className="panel stack"><header><h2>Switch to {switchBattle.team[swap].species}</h2><button onClick={()=>setSwap(null)}>Close</button></header>
        {matchMoves(switchBattle,'foe',crit).filter(Boolean).map(row=><div className="row" key={row.slot}>{row.name}{row.name==='Sucker Punch'?<span>Fails on switch</span>:<Result row={row}/>}</div>)}</section>}
      <BattleLine {...{observed,planned}} onLoad={load}/>
    </>:<>{useLive&&['waiting','Connecting','Bridge unavailable'].includes(feed.label)&&<LuaSetup/>}{feed.label==='stale'&&<p className="muted">The game stopped sending updates. It may be paused or closed.</p>}<div className="route-grid"><section className="panel stack"><h2>Current route</h2>{area?<><a href={pathFor('route',area.id)}>{area.name}</a>
      <div className="sprite-list">{[...new Set(area.methods.flatMap(m=>slotsByRate(m).map(([s])=>s)))].slice(0,8).map(n=><Sprite name={n} key={n}/>)}</div></>:<span className="muted">Waiting for location</span>}</section>
      {next&&<a className="panel stack" href={pathFor('trainer',next.id)}><h2>Upcoming trainer</h2><strong>{next.name}</strong><span className="muted">{next.location}</span></a>}</div></>}
  </>;
}
