import {slotIndex} from './doubles';
import {DoublesDetail} from './planner/DoublesDetail';
import {rollFor} from './damageMode';
import {nextPlannedMove} from './readiness';
import {holdSettled} from './liveHold';
import {applyMemo,newMemo,observe} from './liveInference';
import {sleepText,sleepTalkMoves} from './sleep';
import {mayFailInARow,protectStreak} from './protect';
import {acupressureStats} from './statusActions';
import {calledMoveChoices} from './callMoves';
import {actionCue,confusionTurns,isConfused} from './actionChance';
import {confusionDamageRolls} from './activation';
import {WildPanel} from './wild-panel';
import {residualDamage,switchEntry} from './battleEffects';
import {planLanes,planOutcome} from './battleLine';
import {describeAction} from './lines';
import {benchOf,forcesSwitch,pursuitOnSwitch,selfSwitches} from './switchMoves';
import {useMemo,useRef,useState} from 'react';
import {battleSignature,resolveTurn} from './turns';
import {areaFor,claimKey,familyFor,keyOf,nextTrainer,slotsByRate} from './catalog';
import {activeMon,aiNextText,aiOdds,aiSwitchText,BattleBar,Conditions,matchMoves,formatOdds,PriorityMark,Result,safePokemon,SpeedOrderLine} from './calculator';
import {GenderSign,Heading,ItemArt,Sprite,Tags,colorStyle,pathFor} from './shared';
import {volatileEffects} from './volatileEffects';
import {outOfReach} from './chargeMoves';
import {moveEffects} from './moveEffects';

/** Lowest and highest confusion self-hit damage, when the Pokémon is confused and it can be calculated. */
function selfHitRange(battle,side) {
  const mon=activeMon(battle,side);
  if(!mon||!isConfused(mon)||confusionTurns(mon)===1)return undefined;
  try{const rolls=confusionDamageRolls(battle,side);return rolls&&[rolls[rolls.length-1],rolls[0]];}catch{return undefined;}
}

/**
 * Recorded turns on top, planned turns underneath, each plan in the column after the turn it
 * branches from. Clicking a turn opens its details; `edit` enables naming, notes, tags and deleting.
 */
export function BattleLine({observed=[],planned=[],selected,onLoad,edit}) {
  const [focus,setFocus]=useState(null);
  const all=[...observed,...planned], current=all.find(n=>n.id===focus);
  const isPlan=current&&planned.some(n=>n.id===current.id);
  function nodes(line,plan=false) {
    return line.map((node,index)=>{
      const player=activeMon(node.battle,'player'),foe=activeMon(node.battle,'foe');
      const outcome=plan?planOutcome(node,observed):undefined;
      return <div className="turn-fragment" key={node.id}>
        {(index>0||node.parent)?<span className="turn-edge" aria-hidden="true">Turn {(node.battle.turn||2)-1}</span>:<span className="turn-edge-space"/>}
        <button className="turn-node" aria-pressed={focus===node.id||selected===node.id} data-outcome={outcome} data-tag={node.tag}
          onClick={()=>setFocus(focus===node.id?null:node.id)}>
          <strong>{node.title||(node.battle.turn>1?'After turn '+(node.battle.turn-1):'Battle start')}{outcome&&<small className="plan-outcome">{outcome==='happened'?' · Happened':' · Different'}</small>}</strong>
          <span>{player&&<Sprite name={player.species}/>} {safePokemon(player)?.originalCurHP??'—'} · {foe&&<Sprite name={foe.species}/>} {safePokemon(foe)?.originalCurHP??'—'}</span>
          {node.plan&&<small className="turn-plan">{node.plan.player} · {node.plan.foe}</small>}
        </button>
      </div>;
    });
  }
  const lanes=planLanes(observed,planned);
  return <section className="battle-line"><header className="row"><h2>Battle line</h2></header>
    {!observed.length&&!planned.length&&<p className="muted">No turns yet. Plan one in the calculator.</p>}
    <div className="line-layout">
      <div className="line-viewport">
        {observed.length>0&&<div className="turn-lane" aria-label="Recorded turns">{nodes(observed)}</div>}
        {lanes.map(lane=><div className="turn-lane planned" key={lane.parent} style={{'--column':lane.column}} aria-label="Planned turns">{nodes(lane.nodes,true)}</div>)}
      </div>
      {current&&<TurnInspector node={current} plan={isPlan} edit={isPlan?edit:undefined} onLoad={()=>onLoad(current)}
        onDelete={()=>{edit?.remove(current.id);setFocus(null);}} onClose={()=>setFocus(null)}/>}
    </div>
  </section>;
}
function TurnInspector({node,plan,edit,onLoad,onDelete,onClose}) {
  return <aside className="turn-inspector" aria-label="Selected turn">
    <header className="row"><strong>{plan?'Planned turn':'Recorded turn'}</strong><button className="minimal" onClick={onClose} aria-label="Close">×</button></header>
    {edit?<input className="inspector-title" aria-label="Name" placeholder={node.battle.turn>1?'After turn '+(node.battle.turn-1):'Battle start'} defaultValue={node.title||''} key={node.id+'t'}
      onBlur={e=>edit.patch(node.id,{title:e.target.value.trim()||undefined})} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/>
      :<h3>{node.battle.turn>1?'After turn '+(node.battle.turn-1):'Battle start'}</h3>}
    {node.plan&&<p className="turn-plan-full"><span>You: <b>{node.plan.player}</b></span><span>Them: <b>{node.plan.foe}</b></span></p>}
    {node.events?.length>0&&<ol className="turn-events">{node.events.map((text,i)=><li key={i}>{text}</li>)}</ol>}
    {edit&&<>
      <div className="segmented" role="group" aria-label="Tag">{[['','None'],['main','Main line'],['risk','Risk']].map(([tag,label])=>
        <button key={label} aria-pressed={(node.tag||'')===tag} onClick={()=>edit.patch(node.id,{tag:tag||undefined})}>{label}</button>)}</div>
      <textarea aria-label="Note" placeholder="Note" defaultValue={node.note||''} key={node.id+'n'} rows={3} onBlur={e=>edit.patch(node.id,{note:e.target.value.trim()||undefined})}/>
    </>}
    {!edit&&node.note&&<p>{node.note}</p>}
    <div className="row-end">
      {edit&&<button className="minimal danger-text" onClick={onDelete}>Delete turn and what follows</button>}
      <button className="primary" onClick={onLoad}>Open in calculator</button>
    </div>
  </aside>;
}

// Pivot moves: plan a branch for each Pokémon that can come in. Roar and Dragon Tail pick the
// incoming foe at random, so each benched foe is its own branch too. A damaging hit on an Eject
// Button holder: a branch for each Pokémon its side can send in.
// Eject Pack: if any of the holder's stats drops this turn it switches out; a branch for each Pokémon it can send in
// (branches where it doesn't go off end up the same and are merged).
const actionOptions = (battle,side,action,crit,mode) => {
  const own=benchOf(battle,side), holder=activeMon(battle,side);
  const pack=holder?.item==='Eject Pack'&&holder.ability!=='Klutz'&&!holder.itemSuppressed&&!battle.magicRoom&&own.length?own:null;
  const options=moveOptions(battle,side,action,crit,mode);
  // A switch onto Sticky Web: an Eject Pack holder coming in switches straight out again (Gen 8).
  const roster=side==='player'?battle.team:battle.foes, active=side==='player'?battle.active:battle.opponent;
  const web=!!battle[side==='player'?'playerSide':'foeSide']?.isStickyWeb;
  const comingIn=a=>{const m=roster[a.switchIndex];return web&&m?.item==='Eject Pack'&&m.ability!=='Klutz'&&!battle.magicRoom
    &&!['Clear Body','White Smoke','Full Metal Body','Contrary','Mirror Armor'].includes(m.ability)?[...own.filter(i=>i!==a.switchIndex),...(roster[active]?.hp>0?[active]:[])]:[];};
  return options.flatMap(a=>{
    if(a.outcome==='switch'){const next=comingIn(a);return next.length?next.map(ejectPackIndex=>({...a,ejectPackIndex})):[a];}
    return pack?pack.map(ejectPackIndex=>({...a,ejectPackIndex})):[a];
  });
};
const moveOptions = (battle,side,action,crit,mode) => actionChoices(battle,side,action,crit,mode).flatMap(a=>{
  if(!a.move)return [a];
  const own=benchOf(battle,side), other=benchOf(battle,side==='player'?'foe':'player');
  const target=activeMon(battle,side==='player'?'foe':'player');
  // Eject Button, Emergency Exit and Wimp Out switch the Pokémon hit out: a branch for each one that can come in.
  const leaves=target?.item==='Eject Button'||['Emergency Exit','Wimp Out'].includes(target?.ability);
  const eject=leaves&&moveEffects(a.move)?.category!=='Status'&&!forcesSwitch(a.move)&&other.length?other:null;
  // Red Card: the attacker is sent out and a random Pokémon of its own side comes in (a U-turn user doesn't pick).
  const card=target?.item==='Red Card'&&moveEffects(a.move)?.category!=='Status'&&!forcesSwitch(a.move)&&own.length?own:null;
  if(card)return card.map(redCardIndex=>({...a,redCardIndex,...(selfSwitches(a.move)?{switchIndex:redCardIndex}:{})}));
  if(selfSwitches(a.move)&&own.length)return own.flatMap(switchIndex=>eject?eject.map(ejectIndex=>({...a,switchIndex,ejectIndex})):[{...a,switchIndex}]);
  if(forcesSwitch(a.move)&&other.length)return other.map(forcedIndex=>({...a,forcedIndex}));
  if(eject)return eject.map(ejectIndex=>({...a,ejectIndex}));
  return [a];
});
const actionChoices = (battle,side,action,crit,mode) => {
  const base={move:'',critical:false,manualDamage:0,note:''}, roll=rollFor(mode,side);
  if(action.kind==='switch')return [{...base,outcome:'switch',switchIndex:action.index}];
  const move=activeMon(battle,side).moves[action.slot], result=matchMoves(battle,side,crit)[action.slot];
  if(!move || !result) return [];
  // Sleep Talk calls one of the other moves at random: each is its own branch.
  if(move==='Sleep Talk'&&activeMon(battle,side).status==='slp'&&sleepTalkMoves(activeMon(battle,side)).length)
    return sleepTalkMoves(activeMon(battle,side)).map(calledMove=>({...base,move,critical:crit,outcome:roll,calledMove}));
  // Assist picks a party move at random, and Copycat from Live may copy either side: each is a branch.
  const called=calledMoveChoices(battle,side,move);
  if(called&&called.length>1)
    return called.map(calledMove=>({...base,move,critical:crit,outcome:roll,calledMove}));
  // Acupressure raises a random stat: each stat it can still raise is its own branch.
  if(move==='Acupressure'&&acupressureStats(activeMon(battle,side)).length)
    return acupressureStats(activeMon(battle,side)).map(raisedStat=>({...base,move,critical:crit,outcome:roll,raisedStat}));
  // Protect right after a Protect that worked may fail: plan both outcomes.
  if(mayFailInARow(move)&&protectStreak(activeMon(battle,side))>0)
    return ['works','fails'].map(protect=>({...base,move,critical:crit,outcome:roll,protect}));
  if(!action.range || !result.rolls.length)return [{...base,move,critical:crit,outcome:roll}];
  return [...new Set(action.range)].map(roll=>({...base,move,critical:crit,outcome:roll,rollIndex:result.rolls.indexOf(roll)})).filter(a=>a.rollIndex>=0);
};
// Generic engine caveats are not something the player can act on; keep what happened in the turn.
const readableEvent=text=>!/^(Projected actions|Timer rows|Without recorded action checks|Equal-speed residual order)/.test(text);
/** `mode`: the damage mode setting (High / Average / Low / Worst case) for moves without a picked roll. */
/** Double battles: the seats out (picks keys player / player2 / foe / foe2) and the battle seen from each. */
export function doublesSeats(battle) {
  const seats=[];
  for(const side of ['player','foe'])for(const slot of [0,1]){
    const index=slotIndex(battle,side,slot);
    const list=side==='player'?battle.team:battle.foes;
    if(index===undefined||!list[index]||list[index].hp<=0)continue;
    const key=side+(slot?'2':'');
    const view=side==='player'?{...battle,active:index,active2:slot?battle.active:battle.active2}:{...battle,opponent:index,opponent2:slot?battle.opponent:battle.opponent2};
    seats.push({side,slot,key,index,mon:list[index],view});
  }
  return seats;
}
function planDoublesTurn(battle,actions,crit,mode) {
  const seats=doublesSeats(battle);
  const missing=seats.find(s=>!actions[s.key]);
  if(missing)return {result:[],error:`Choose an action for ${missing.mon.nickname||missing.mon.species}.`};
  const clean={...battle,liveInfo:undefined};
  const options=seats.map(s=>{
    const pick=actions[s.key];
    const assume=actions.assume?.[s.key];
    const cleanAssume=assume&&Object.fromEntries(Object.entries(assume).filter(([k,v])=>v===true||(k==='hits'&&Number.isInteger(v))||(['contact','triAttack','metronome'].includes(k)&&typeof v==='string'&&!!v)||(k==='moody'&&/^[a-z]+:[a-z]+$/.test(v)&&v.split(':')[0]!==v.split(':')[1])));
    return actionChoices({...s.view,liveInfo:undefined},s.side,pick,crit,mode).slice(0,4).map(a=>({
      ...a,...(pick.target?{target:pick.target}:{}),...(cleanAssume&&Object.keys(cleanAssume).length&&a.outcome!=='switch'?{assume:cleanAssume}:{}),
    }));
  });
  if(options.some(o=>!o.length))return {result:[],error:'Pick a current damage roll.'};
  const plans=new Map(), errors=[];
  const combos=options.reduce((acc,list)=>acc.flatMap(c=>list.map(a=>[...c,a])),[[]]).slice(0,16);
  const name=s=>s.mon.nickname||s.mon.species;
  const targetName=t=>{if(!t)return '';const list=t.side==='player'?battle.team:battle.foes;const i=slotIndex(battle,t.side,t.slot);return i===undefined?'':' → '+(list[i].nickname||list[i].species);};
  for(const combo of combos){
    const input={first:'auto',remaining:clean.effectTurns||{},damageMode:mode};
    seats.forEach((s,i)=>{input[s.key]=combo[i];});
    for(const k of ['player','foe'])if(!input[k])input[k]={move:'',outcome:'skip',critical:false,manualDamage:0,note:''};
    try{
      const turn=resolveTurn(clean,input);
      if(turn.error){errors.push(turn.error);continue;}
      const text=side=>seats.filter(s=>s.side===side).map((s,i)=>{const a=combo[seats.indexOf(s)];
        return name(s)+': '+describeAction({...s.view,liveInfo:undefined},side,a,matchMoves(s.view,side,crit)[actions[s.key].slot]?.rolls?.length)+(a.outcome!=='switch'&&a.target?targetName(a.target):'');}).join(' · ');
      const after={...turn.battle,liveInfo:undefined};
      plans.set(battleSignature(after),{battle:after,plan:{player:text('player'),foe:text('foe')},events:turn.events.map(e=>e.text).filter(readableEvent)});
    }catch(error){errors.push(error.message);}
  }
  return {result:[...plans.values()],error:errors[0]||(plans.size?'':'Nothing to plan.')};
}
export function planTurn(battle,actions,crit,mode) {
  if (battle.doubles) return planDoublesTurn(battle,actions,crit,mode);
  if (!actions.player || !actions.foe) return {result:[],error:'Choose one action on each side.'};
  const plans=new Map(), errors=[];
  // Only whether the battle is wild matters to the turn (Roar and Teleport end a wild battle).
  const wild=battle.liveInfo?.battleType==='wild';
  const clean={...battle,liveInfo:wild?{session:'',sequence:0,phase:'',battleType:'wild',unknown:[],warnings:[]}:undefined};
  // Chance outcomes the player picked (wake, thaw, self-hit …) go with each side's action.
  const withAssume=(list,side)=>{const a=actions.assume?.[side];const clean=a&&Object.fromEntries(Object.entries(a).filter(([k,v])=>v===true||(k==='hits'&&Number.isInteger(v))||(['contact','triAttack','metronome'].includes(k)&&typeof v==='string'&&!!v)||(k==='moody'&&/^[a-z]+:[a-z]+$/.test(v)&&v.split(':')[0]!==v.split(':')[1])));
    return clean&&Object.keys(clean).length?list.map(x=>x.outcome==='switch'?x:{...x,assume:clean}):list;};
  for (const player of withAssume(actionOptions(clean,'player',actions.player,crit,mode),'player')) {
    for (const foe of withAssume(actionOptions(clean,'foe',actions.foe,crit,mode),'foe')) {
      try {
        let turns=[resolveTurn(clean,{player,foe,first:'auto',remaining:clean.effectTurns||{},damageMode:mode})];
        // A speed tie can go either way: plan both orders as separate branches.
        if(/speed tie/i.test(turns[0].error||''))turns=['player','foe'].map(first=>resolveTurn(clean,{player,foe,first,remaining:clean.effectTurns||{},damageMode:mode}));
        // The Eject Button branch label only when the button went off (not when the hit never landed).
        const describe=(turn,side,action)=>describeAction(clean,side,{...action,
          ejectIndex:turn.events.some(e=>/(Eject Button|Emergency Exit|Wimp Out) switches it out/.test(e.text))?action.ejectIndex:undefined,
          redCardIndex:turn.events.some(e=>/Red Card sends/.test(e.text))?action.redCardIndex:undefined,
          ejectPackIndex:turn.events.some(e=>/Eject Pack switches it out/.test(e.text)&&[activeMon(clean,side),(side==='player'?clean.team:clean.foes)[action.outcome==='switch'?action.switchIndex:-1]].some(m=>m&&e.text.startsWith(m.nickname||m.species)))?action.ejectPackIndex:undefined},
          matchMoves(clean,side,crit)[actions[side].slot]?.rolls?.length);
        for(const turn of turns){
          if(turn.error){errors.push(turn.error);continue;}
          const plan={player:describe(turn,'player',player),foe:describe(turn,'foe',foe)};
          const after={...turn.battle,liveInfo:undefined};
          plans.set(battleSignature(after),{battle:after,plan,events:turn.events.map(e=>e.text.replace(' · explicit branch assumption',' (speed tie)').replace(/\s*Timer rows report[^.]*\./,'')).filter(readableEvent)});
        }
      } catch (error) {errors.push(error.message);}
    }
  }
  return {result:[...plans.values()],error: errors[0] || (plans.size?'':'Pick a current damage roll.')};
}
export function Planner({battle,observed,planned,selected,actions,crit,damageMode,onAppend,load,edit}) {
  const [error,setError]=useState('');
  function append() {
    const resolved=planTurn(battle,actions,crit,damageMode);
    setError(resolved.error);
    if(resolved.result.length)onAppend(resolved.result.map(node=>({...node,id:crypto.randomUUID(),parent:selected})));
  }
  return <><div className="row planner-controls"><button className="primary" type="button" disabled={!actions.player||!actions.foe} onClick={append}>Add planned turn</button>
    {error&&<span role="status" className="error">{error}</span>}</div><BattleLine {...{observed,planned,selected,edit}} onLoad={load}/></>;
}

const statusText={slp:'Asleep',par:'Paralyzed',brn:'Burned',psn:'Poisoned',tox:'Badly poisoned',frz:'Frozen'};
const stageNames={atk:'Atk',def:'Def',spa:'SpA',spd:'SpD',spe:'Spe',accuracy:'Acc',evasion:'Eva'};
/** Compact badges for active effects only, with the counts the reader provides. */
export function liveBadges(battle,side) {
  const mon=activeMon(battle,side), field=battle[side==='player'?'playerSide':'foeSide']||{}, key=side==='player'?'playerSide':'foeSide';
  if(!mon)return [];
  const turns=k=>battle.effectTurns?.[key+'.'+k];
  const badges=[];
  if(mon.status==='slp')badges.push({text:sleepText(mon),tone:'bad'});
  else if(mon.status==='tox')badges.push({text:`Badly poisoned${mon.toxicCounter!==undefined?' · '+Math.min(15,mon.toxicCounter+1)+'/16':''}`,tone:'bad'});
  else if(mon.status)badges.push({text:statusText[mon.status]||mon.status,tone:'bad'});
  for(const [stat,label] of Object.entries(stageNames)){
    const n=stat==='accuracy'?mon.accuracy:stat==='evasion'?mon.evasion:mon.boosts?.[stat];
    if(n)badges.push({text:`${label} ${n>0?'+':''}${n}`,tone:n>0?'good':'bad'});
  }
  if(mon.confusionTurnsRemaining)badges.push({text:`Confused · ${mon.confusionTurnsRemaining}`,tone:'bad'});
  else if(mon.confusionTurnsElapsed!==undefined)badges.push({text:'Confused',tone:'bad'});
  if(mon.tauntTurnsRemaining)badges.push({text:`Taunt · ${mon.tauntTurnsRemaining}`,tone:'bad'});
  if(mon.encoreTurnsRemaining)badges.push({text:`Encore · ${mon.encoreMove||'?'} · ${mon.encoreTurnsRemaining}`,tone:'bad'});
  if(mon.disableTurnsRemaining)badges.push({text:`Disabled · ${mon.disabledMove||'?'} · ${mon.disableTurnsRemaining}`,tone:'bad'});
  if(mon.tormented)badges.push({text:'Tormented',tone:'bad'});
  if(mon.healBlockTurnsRemaining)badges.push({text:`Heal Block · ${mon.healBlockTurnsRemaining}`,tone:'bad'});
  if(mon.yawnTurnsRemaining)badges.push({text:mon.yawnTurnsRemaining>1?'Drowsy · sleeps end of next turn':'Drowsy · sleeps end of this turn',tone:'bad'});
  if(mon.perishCount!==undefined)badges.push({text:mon.perishCount?`Perish count ${mon.perishCount}`:'Perish count 0 · faints this turn',tone:'bad'});
  if(mon.aquaRing)badges.push({text:'Aqua Ring',tone:'good'});
  if(mon.ingrained)badges.push({text:'Rooted',tone:'good'});
  if(mon.magnetRiseTurnsRemaining)badges.push({text:`Magnet Rise · ${mon.magnetRiseTurnsRemaining}`,tone:'good'});
  if(mon.telekinesisTurnsRemaining)badges.push({text:`Telekinesis · ${mon.telekinesisTurnsRemaining}`});
  if(mon.embargoTurnsRemaining)badges.push({text:`Embargo · ${mon.embargoTurnsRemaining}`,tone:'bad'});
  if(mon.tarShot)badges.push({text:'Tar Shot · weak to Fire',tone:'bad'});
  if(mon.miracleEyed)badges.push({text:'Miracle Eye · Psychic hits it',tone:'bad'});
  if(mon.addedType)badges.push({text:`+${mon.addedType} type`,tone:'bad'});
  if(mon.octolocked)badges.push({text:'Octolock',tone:'bad'});
  if(mon.stockpile?.count)badges.push({text:'Stockpile ×'+mon.stockpile.count,tone:'good'});
  if(mon.noRetreat)badges.push({text:'No Retreat · can\'t switch',tone:'bad'});
  if(mon.laserFocusTurns)badges.push({text:'Laser Focus · next move crits',tone:'good'});
  if(mon.imprisoning)badges.push({text:'Imprison',tone:'good'});
  if(mon.transformed)badges.push({text:`Transformed · ${mon.transformed.species}`});
  if(mon.choiceMove)badges.push({text:`Locked · ${mon.choiceMove}`});
  if(mon.chargingMove)badges.push({text:outOfReach(mon)?`${mon.chargingMove} · out of reach`:`Charging · ${mon.chargingMove}`});
  badges.push(...volatileEffects(mon.volatileStatus).map(x=>x.text==='Substitute'&&mon.substituteHp?{...x,text:`Substitute · ${mon.substituteHp} HP`}:x));
  if(mon.trappingTurnsRemaining)badges.push({text:`${mon.trappingMove||'Trapped'} · ${mon.trappingTurnsRemaining}`,tone:'bad'});
  else if(side==='player'&&battle.playerMagmaStorm)badges.push({text:'Magma Storm · this area',tone:'bad'});
  for(const [k,label] of [['isReflect','Reflect'],['isLightScreen','Light Screen'],['isAuroraVeil','Aurora Veil'],['isTailwind','Tailwind'],['isSafeguard','Safeguard'],['isMist','Mist'],['isLuckyChant','Lucky Chant']])
    if(field[k])badges.push({text:label+(turns(k)?' · '+turns(k):''),tone:'good'});
  if(field.wishTurns)badges.push({text:field.wishTurns>1?'Wish · heals end of next turn':'Wish · heals end of this turn',tone:'good'});
  if(field.healingWish)badges.push({text:field.healingWish+' · heals the next one in',tone:'good'});
  if(field.isSR)badges.push({text:'Stealth Rock',tone:'bad'});
  if(field.spikes)badges.push({text:'Spikes ×'+field.spikes,tone:'bad'});
  if(field.toxicSpikes)badges.push({text:'Toxic Spikes ×'+field.toxicSpikes,tone:'bad'});
  if(field.isStickyWeb)badges.push({text:'Sticky Web',tone:'bad'});
  if(field.isSeeded)badges.push({text:'Leech Seed',tone:'bad'});
  return badges;
}
function Badges({items}) {
  return items.length?<div className="badges">{items.map(b=><span key={b.text} data-tone={b.tone}>{b.text}</span>)}</div>:null;
}
function LiveMon({battle,side,swap,setSwap}) {
  const player=side==='player', mon=activeMon(battle,side), p=safePokemon(mon);
  const members=player?battle.team:battle.foes;
  if(!mon || !p)return <div/>;
  const hp=p.originalCurHP, max=p.maxHP();
  let residual={max:0,sources:[]};
  try{residual=residualDamage(battle,side);}catch{}
  const loss=Math.min(hp,residual.max);
  return <section className="live-mon">
    <div className="row identity"><Sprite name={mon.species} battle/><div><h2>{mon.nickname||mon.species}<GenderSign mon={mon}/></h2><Tags items={[...p.types,'Lv. '+mon.level]}/></div>
      {mon.item&&<span className="live-item" title={mon.item}><ItemArt name={mon.item}/></span>}</div>
    <span className="muted">{mon.ability}</span>
    <div className="live-hp" title={loss?`End of turn: −${residual.min===residual.max?residual.max:residual.min+'–'+residual.max} HP (${residual.sources.map(s=>s.name).join(', ')})`:undefined}>
      <span className="live-hp-bar" style={{'--hp':(hp/max*100)+'%','--loss':(loss/max*100)+'%'}} data-low={hp/max<=.25||undefined}/>
      <small>{hp} / {max} HP{loss?<span className="residual"> · −{loss} at end of turn</span>:null}</small>
    </div>
    <Badges items={liveBadges(battle,side)}/>
    <div className="team-tabs combat-tabs">{members.map((m,i)=>{
      const ch=safePokemon(m);
      return player?<button key={i} aria-label={'Preview switch to '+(m.nickname||m.species)} disabled={i===battle.active||!m.hp} aria-pressed={swap===i} onClick={()=>setSwap(swap===i?null:i)}><Sprite name={m.species}/><ItemArt name={m.item}/><progress max={ch?.maxHP()||1} value={ch?.originalCurHP||0}/></button>:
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
/**
 * What happens if the player switches: entry effects (hazards, abilities), then the enemy's move.
 * The AI picks its move against the Pokémon currently in battle, so its odds are computed for the
 * current matchup and applied to the switch-in.
 */
function SwitchPreview({battle,index,crit,onClose}) {
  let entry;
  try{entry=switchEntry(battle,'player',index);}catch{entry=null;}
  const incoming=battle.team[index], name=incoming.nickname||incoming.species;
  if(!entry)return null;
  const odds=aiOdds(battle);
  const rows=matchMoves(entry.battle,'foe',crit).filter(Boolean);
  const likely=rows.filter(r=>r.name!=='Sucker Punch'&&r.name!=='Pursuit'&&(odds.find(o=>o.slot===r.slot)?.probability??0)>0);
  const worst=likely.reduce((w,r)=>!w||r.maxPercent>w.maxPercent?r:w,null);
  const p=safePokemon(entry.battle.team[index]), hp=p?.originalCurHP??0, max=p?.maxHP()??1;
  // Pursuit hits the Pokémon that is leaving, before the switch, with double power.
  const outgoing=battle.team[battle.active], outName=outgoing?.nickname||outgoing?.species;
  const pursuit=rows.some(r=>r.name==='Pursuit')?matchMoves(pursuitOnSwitch(battle),'foe',crit).find(r=>r?.name==='Pursuit'):null;
  return <section className="panel switch-preview">
    <header><h2>Switch to {name}</h2><button className="minimal" onClick={onClose}>Close</button></header>
    {entry.report.events.length>0&&<div className="badges">{entry.report.events.map(e=><span key={e} data-tone="bad">{e}</span>)}</div>}
    <p className="muted">On entry: {hp} / {max} HP{worst?` · worst likely hit ${worst.name} up to ${worst.maxPercent.toFixed(0)}%${worst.max>=hp?' — can faint':''}`:''}</p>
    <SpeedOrderLine battle={entry.battle}/>
    <div className="calc-columns">
      <div><h3>Enemy moves on {name}</h3>
        {rows.map(row=><div className="move-result" style={colorStyle(row.type)} data-crit={crit&&row.max>0||undefined} key={row.slot}>
          <span>{row.name}<PriorityMark battle={entry.battle} side="foe" move={row.name}/></span>{row.name==='Sucker Punch'?<span className="muted">Fails on a switch</span>:row.name==='Pursuit'&&pursuit?<span className="pursuit-hit"><span className="muted">Hits {outName} before the switch, double power</span><Result row={pursuit}/></span>:<Result row={row}/>}
          <span className="ai" title="Estimated AI move choice (decided before your switch)">{formatOdds(odds.find(o=>o.slot===row.slot&&!o.unavailable)?.probability)}</span>
        </div>)}</div>
      <div><h3>{name} next turn</h3>
        {matchMoves(entry.battle,'player',crit).filter(Boolean).map(row=><div className="move-result" style={colorStyle(row.type)} data-crit={crit&&row.max>0||undefined} key={row.slot}>
          <span>{row.name}<PriorityMark battle={entry.battle} side="player" move={row.name}/><small>{row.pp??'—'} PP</small></span><Result row={row}/></div>)}</div>
    </div>
  </section>;
}
/** Doubles aren't modelled yet: name the partners so the shown damage and speed order aren't misread. */
function DoublesNote({battle}) {
  if(!battle.doubles)return null;
  const name=m=>m&&(m.nickname||m.species);
  const p=battle.liveInfo?.partners||{};
  const others=[name(battle.team[p.player]),name(battle.foes[p.foe])].filter(Boolean);
  return <p className="doubles-note muted" role="status">Double battle{others.length?' · also out: '+others.join(' and '):''}. The two in front are each side's left Pokémon; all four, with damage per target and the AI's odds, are below.</p>;
}

export function LivePage({feed,run,change,crit,setCrit,openCalculator,observed,planned,load,useLive,setLive,edit,lyne}) {
  const [swap,setSwap]=useState(null);
  // While the game animates or the player is in the bag/party menu, the reader marks updates as
  // in progress. Keep showing the last settled decision of the same fight until the turn settles.
  const settled=useRef(null);
  const held=holdSettled(settled.current,feed.state);
  settled.current=held.settled;
  // What Live can't read (Safeguard, Mist, Yawn, Flash Fire, eaten berries), worked out from the turns it saw.
  const memo=useRef(newMemo());
  memo.current=observe(memo.current,held.battle||{});
  const battle=useMemo(()=>held.battle&&applyMemo(memo.current,held.battle),[held.battle,memo.current]);
  const area=areaFor(battle?.liveInfo?.location?.areaName || battle?.liveInfo?.observedArea||'');
  const live=feed.state?.phase==='active'&&!battle?.emptyFoe&&!battle?.emptyPlayer;
  const next=nextTrainer(run);
  const foe=live&&activeMon(battle,'foe');
  const wild=live&&battle.liveInfo?.battleType==='wild';
  const switchBattle=live && Number.isInteger(swap) && battle.team[swap]?.hp>0 ? {...battle,active:swap}:null;
  return <><Heading title={live?(wild?'Wild encounter':'Live Battle'):'Live'}><span className="connection" role="status">{feed.label}</span></Heading>
    <BattleBar crit={crit} setCrit={setCrit}>{live?<button onClick={()=>openCalculator(battle)}>Switch to calculator</button>:
      <button onClick={()=>setLive(!useLive)}>{useLive?'Pause live tracking':'Resume live tracking'}</button>}</BattleBar>
    {live?<>{wild?<WildPanel battle={battle} run={run} area={area} claim={area&&run.claims[claimKey(area)]}/>
      :<div className="row live-context"><strong>{battle.trainerName||'Trainer battle'}</strong><span>{'Turn '+(battle.turn||1)}</span></div>}
      <DoublesNote battle={battle}/>
      {(()=>{const step=!wild&&lyne&&nextPlannedMove(lyne,battle);return step&&<p className="plan-hint" role="status"><span className="muted">Planned in “{lyne.name}”</span>
        <b>You: {step.plan.player}</b><span>Them: {step.plan.foe}</span>{step.tag==='risk'&&<span className="tag">Risk</span>}</p>;})()}
      <div className={'live-scene'+(['Rain','Sun','Sand','Hail'].includes(battle.weather)?' '+battle.weather.toLowerCase():'')}>
        <Badges items={[battle.weather&&{text:battle.weather+(battle.effectTurns?.weather?' · '+battle.effectTurns.weather:'')},battle.terrain&&{text:battle.terrain+' Terrain'+(battle.effectTurns?.terrain?' · '+battle.effectTurns.terrain:'')},...[['trickRoom','Trick Room'],['gravity','Gravity'],['magicRoom','Magic Room'],['wonderRoom','Wonder Room'],['mudSport','Mud Sport'],['waterSport','Water Sport'],['fairyLock','Fairy Lock'],['ionDeluge','Ion Deluge']].map(([k,label])=>battle[k]&&{text:label+(battle.effectTurns?.[k]?' · '+battle.effectTurns[k]:'')})].filter(Boolean)}/>
        <div className="calc-columns"><LiveMon {...{battle,swap,setSwap}} side="player"/><LiveMon {...{battle,swap,setSwap}} side="foe"/></div>
        <SpeedOrderLine battle={battle}/>
      </div>
      {battle.doubles?<div className="live-doubles"><DoublesDetail battle={battle} readOnly/></div>:
      <div className="calc-columns live-results">{['player','foe'].map(side=>{
        const cue=actionCue(activeMon(battle,side)||{species:''},{selfHit:selfHitRange(battle,side)});
        const showOdds=side==='foe'&&!wild&&!battle.doubles&&!cue?.noChoice, odds=showOdds?aiOdds(battle):[];
        return <div key={side}><h2>{side==='player'?'Your moves':'Opponent moves'}</h2>
          {cue&&<p className="action-cue" data-none={cue.acts===0||undefined}>{cue.text}</p>}
          {showOdds&&(()=>{const t=aiSwitchText(battle);return t&&<p className="muted">{t}</p>;})()}
          {side==='foe'&&!wild&&(()=>{const t=aiNextText(battle);return t&&<p className="ai-next" role="status">{t}</p>;})()}
          {matchMoves(battle,side,crit).filter(Boolean).map(row=><div className="move-result" style={colorStyle(row.type)} data-crit={crit&&row.max>0||undefined} key={row.slot}>
            <span>{row.name}<PriorityMark battle={battle} side={side} move={row.name}/><small>{row.pp??'—'} PP</small></span><Result row={row}/>
            {showOdds&&<span className="ai" title="Estimated AI move choice">{formatOdds(odds.find(o=>o.slot===row.slot&&!o.unavailable)?.probability)}</span>}
          </div>)}</div>;
      })}</div>}
      {switchBattle&&<SwitchPreview battle={battle} index={swap} crit={crit} onClose={()=>setSwap(null)}/>}
      <BattleLine {...{observed,planned,edit}} onLoad={load}/>
    </>:<>{useLive&&['waiting','Connecting','Bridge unavailable'].includes(feed.label)&&<LuaSetup/>}{feed.label==='stale'&&!feed.reminded&&<p className="muted">The game stopped sending updates. It may be paused or closed.</p>}<div className="route-grid"><section className="panel stack"><h2>Current route</h2>{area?<><a href={pathFor('route',area.id)}>{area.name}</a>
      <div className="sprite-list">{[...new Set(area.methods.flatMap(m=>slotsByRate(m).map(([s])=>s)))].slice(0,8).map(n=><Sprite name={n} key={n}/>)}</div></>:<span className="muted">Waiting for location</span>}</section>
      {next&&<a className="panel stack" href={pathFor('trainer',next.id)}><h2>Upcoming trainer</h2><strong>{next.name}</strong><span className="muted">{next.location}</span></a>}</div></>}
  </>;
}
