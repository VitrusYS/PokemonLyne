import {DAMAGE_MODES} from './damageMode';
import {useEffect,useRef,useState} from 'react';
import {battleSpeeds,damage,makeMon,pokemon} from './engine';
import {shieldedRow} from './formChanges';
import {hitOdds} from './accuracy';
import {DoublesDetail} from './planner/DoublesDetail';
import {predictEnemyMoves} from './aiPrediction';
import {hardSwitchOdds} from './aiSwitch';
import {chanceText,switchInPrediction} from './switchInAi';
import {choices,fields,gen,keyOf,statLabels,terrains,types,weather} from './catalog';
import movePP from './data/move-pp.json';
import {movePriority,speedOrder} from './speedOrder';
import {fixedGender} from './gender';
import {colorStyle,Heading,ItemArt,Sprite,Tags} from './shared';

const sides=['player','foe'];
const statuses={ '':'Healthy',brn:'Burned',par:'Paralyzed',slp:'Asleep',psn:'Poisoned',tox:'Badly poisoned',frz:'Frozen' };
const sideFlags={isSR:'Stealth Rock',isStickyWeb:'Sticky Web',isReflect:'Reflect',isLightScreen:'Light Screen',isTailwind:'Tailwind',isAuroraVeil:'Aurora Veil',isSafeguard:'Safeguard',isMist:'Mist',isLuckyChant:'Lucky Chant',isProtected:'Protect',isSeeded:'Leech Seed',isHelpingHand:'Helping Hand',isFriendGuard:'Friend Guard'};
export const sideKey=side=>side==='player'?'playerSide':'foeSide';
export const activeMon=(battle,side)=>side==='player'?battle.team[battle.active]:battle.foes[battle.opponent];
export const ppFor=(mon,name,i)=>mon.pp?.[i] ?? movePP[keyOf(name)];
export const safePokemon=mon=>{try{return mon && pokemon(mon,'rnb');}catch{return null;}};
export const changedSet=(mon,patch)=>({...mon,battleStats:undefined,...patch});
export function newSpecies(mon,name) {
  const preset=makeMon(name,'rnb');
  return {...mon,species:name,nickname:'',ability:preset.ability,baseStats:undefined,battleStats:undefined,currentTypes:undefined};
}
export function MovePicker({value,items,onPick,label}) {
  const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[index,setIndex]=useState(0);
  const wrapper=useRef(null),trigger=useRef(null),search=useRef(null);
  const filtered=items.filter(name=>name.toLowerCase().includes(query.trim().toLowerCase())).slice(0,100);
  function choose(name) {onPick(name);setOpen(false);trigger.current?.focus();}
  useEffect(()=>{
    if(!open)return;
    search.current?.focus();
    const dismiss=e=>{if(!wrapper.current?.contains(e.target))setOpen(false);};
    document.addEventListener('pointerdown',dismiss);
    return ()=>document.removeEventListener('pointerdown',dismiss);
  },[open]);
  return <div className="move-picker" ref={wrapper} onKeyDown={e=>{
    if(e.key==='Escape'&&open){e.preventDefault();e.stopPropagation();setOpen(false);trigger.current?.focus();}
  }}>
    <button className="picker-trigger" ref={trigger} type="button" aria-label={label+': '+(value||'None')} aria-expanded={open}
      onClick={()=>{setOpen(v=>!v);setQuery('');setIndex(0);}}><span>{value||'None'}</span><span aria-hidden="true">▾</span></button>
    {open&&<div className="picker-menu"><input type="search" autoComplete="off" ref={search} aria-label={'Search '+label.toLowerCase()} value={query} placeholder="Search"
      onChange={e=>{setQuery(e.target.value);setIndex(0);}} onKeyDown={e=>{
        if(e.key==='Enter'&&filtered[index]!==undefined){e.preventDefault();choose(filtered[index]);}
        if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const next=Math.max(0,Math.min(filtered.length-1,index+(e.key==='ArrowDown'?1:-1)));setIndex(next);wrapper.current?.querySelectorAll('[data-option]')[next]?.scrollIntoView({block:'nearest'});}
      }}/>
      <div className="picker-options">{filtered.map((name,i)=><button data-option key={name} type="button" data-highlight={i===index||undefined} onClick={()=>choose(name)}>{name||'None'}</button>)}
      {!filtered.length&&<span className="muted">No matches</span>}</div></div>}
  </div>;
}
export function NumberField({value,label,min=0,max=999,change,placeholder}) {
  return <input key={value} type="number" aria-label={label} min={min} max={max} placeholder={placeholder} defaultValue={value??''}
    onBlur={e=>{const n=e.target.valueAsNumber;if(Number.isInteger(n) && n>=min && n<=max){if(n!==value)change(n);}else e.target.value=value??'';}}
    onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/>;
}
export function Conditions({battle,side,history=true}) {
  const mon=activeMon(battle,side), field=battle[sideKey(side)] || {};
  return <Tags items={[
    mon?.status && statuses[mon.status],field.spikes && 'Spikes ×'+field.spikes,field.toxicSpikes && 'Toxic Spikes ×'+field.toxicSpikes,
    ...Object.entries(sideFlags).map(([key,text])=>field[key] && text+(battle.effectTurns?.[sideKey(side)+'.'+key] ? ' '+battle.effectTurns[sideKey(side)+'.'+key] : '')),
    mon?.confusionTurnsRemaining ? 'Confusion '+mon.confusionTurnsRemaining : mon?.confusionTurnsElapsed!==undefined && 'Confused',mon?.tauntTurnsRemaining && 'Taunt '+mon.tauntTurnsRemaining,
    mon?.encoreTurnsRemaining && 'Encore · '+(mon.encoreMove||'?'),mon?.disableTurnsRemaining && 'Disable · '+(mon.disabledMove||'?'),mon?.tormented && 'Torment',mon?.healBlockTurnsRemaining && 'Heal Block '+mon.healBlockTurnsRemaining,mon?.yawnTurnsRemaining && 'Drowsy',mon?.perishCount!==undefined && 'Perish '+mon.perishCount,mon?.aquaRing && 'Aqua Ring',mon?.ingrained && 'Rooted',mon?.magnetRiseTurnsRemaining && 'Magnet Rise '+mon.magnetRiseTurnsRemaining,mon?.telekinesisTurnsRemaining && 'Telekinesis '+mon.telekinesisTurnsRemaining,mon?.embargoTurnsRemaining && 'Embargo '+mon.embargoTurnsRemaining,mon?.tarShot && 'Tar Shot',mon?.miracleEyed && 'Miracle Eye',mon?.octolocked && 'Octolock',mon?.choiceMove && 'Choice · '+mon.choiceMove,mon?.chargingMove && 'Charging · '+mon.chargingMove,
    history && 'First turn · '+(mon?.firstTurn===undefined?'?':mon.firstTurn?'Yes':'No'),
    history && 'Previous · '+(mon?.previousMove===undefined?'?':mon.previousMove||'None'),
    history && 'Protect twice · '+(mon?.protectPreviousTwo===undefined?'?':mon.protectPreviousTwo?'Yes':'No')
  ]}/>;
}
export function matchMoves(battle,side,crit) {
  const mon=activeMon(battle,side), target=activeMon(battle,side==='player'?'foe':'player');
  // An unbroken Disguise / Ice Face takes the first hit (the planned turn breaks it).
  // The chance to hit (accuracy) is shown next to the damage when it is below 100%.
  const aim=name=>{try{return hitOdds(battle,mon,target,name,{out:[battle.team[battle.active],battle.foes[battle.opponent]].filter(Boolean)});}catch{return undefined;}};
  return (mon?.moves||[]).map((name,i)=>{
    if(!name)return null;
    const hit=target&&aim(name);
    return {...shieldedRow(damage(battle,side,name,crit),target,mon,name),name,pp:ppFor(mon,name,i),slot:i,...(hit?{hitChance:hit.chance,hitWhy:hit.why}:{})};
  });
}
export function aiOdds(battle) {
  if(!battle || battle.emptyFoe || battle.emptyPlayer || !battle.team.length || !battle.foes.length)return [];
  try{return predictEnemyMoves(battle,{options:{},excluded:[],acceptUnknown:true}).moves;}catch{return [];}
}
/**
 * The AI's hard switch (AI Document 1.07): when it can only use moves that do nothing, half the time it switches
 * to the Pokémon its switch-in AI picks. A short line, or '' when it can't switch this turn.
 */
export function aiSwitchText(battle) {
  if(!battle || battle.emptyFoe || battle.emptyPlayer || battle.doubles)return '';
  let s;
  try{s=hardSwitchOdds(battle,{options:{},excluded:[],acceptUnknown:true});}catch{return '';}
  if(!s)return '';
  const pct=x=>Math.round(x*100)+'%';
  const chance=s.min===s.max?pct(s.max):`${pct(s.min)}–${pct(s.max)}`;
  const to=s.to?.sure!==undefined?` · sends in ${battle.foes[s.to.sure].species}`
    :s.to?.chances?.length?` · switch-in AI: ${s.to.chances.filter(c=>c.max>0).map(c=>`${c.species} ${chanceText(c)}`).join(', ')}`:'';
  return `Only moves that do nothing are left: it switches out ${chance} of the time${s.unsure.length?' (whether it may depends on a damage roll)':''}${to}.`;
}
/** After their Pokémon fainted: who the post-KO switch-in AI sends in next, or '' when it can't be worked out. */
export function aiNextText(battle) {
  const foe=battle?.foes?.[battle.opponent];
  if(!battle||battle.doubles||!foe||foe.hp>0||battle.emptyPlayer||battle.liveInfo?.battleType==='wild')return '';
  let p;
  try{p=switchInPrediction(battle);}catch{return '';}
  if(!p)return '';
  if(p.sure!==undefined)return `Next: the switch-in AI sends in ${battle.foes[p.sure].species}.`;
  if(p.reason)return '';
  const likely=p.chances.filter(c=>c.max>0);
  return likely.length?`Next (switch-in AI, random damage rolls): ${likely.map(c=>`${c.species} ${chanceText(c)}`).join(', ')}.`:'';
}
export const formatOdds=probability=>Number.isFinite(probability)?(probability*100).toFixed(1)+'%':'—';
export function Result({row}) {
  if(!row)return <span>—</span>;
  const aim=row.hitChance!==undefined?`${Math.round(row.hitChance*100)}% to hit`:'';
  const aimTitle=aim?`${aim}${row.hitWhy?` (${row.hitWhy})`:''}`:'';
  if(row.error || ['Manual','Status'].includes(row.category))return <span title={row.error||row.note||aimTitle||undefined}>{row.error?'—':row.category}{!row.error&&aim&&<small> · {aim}</small>}</span>;
  return <span className="range" title={[row.shield&&row.note,aimTitle].filter(Boolean).join(' · ')||undefined}><b>{row.minPercent.toFixed(1)}–{row.maxPercent.toFixed(1)}%</b><small>{row.min}–{row.max} HP{row.shield?` · ${row.shield}`:''}{aim?` · ${aim}`:''}</small></span>;
}
function StatEditor({mon,p,update,side}) {
  const nature=gen.natures.get(keyOf(mon.nature));
  return <table className="stat-table"><thead><tr><th>Stat</th><th>Base</th><th>IV</th><th>EV</th><th>Stage</th><th>Total</th></tr></thead>
    <tbody>{fields.map((key,i)=>{
      const boost=mon.boosts[key]||0;
      const raw=p?.rawStats[key];
      const total=raw && Math.max(1,Math.floor(raw*(2+Math.max(0,boost))/(2+Math.max(0,-boost))));
      const tone=nature?.plus!==nature?.minus&&(nature?.plus===key?'up':nature?.minus===key?'down':undefined);
      return <tr key={key}><th scope="row">{statLabels[i]}</th>
        <td><NumberField label={side+' '+statLabels[i]+' base'} value={mon.baseStats?.[key]??p?.species.baseStats[key]} min={1} max={255}
          change={n=>update(changedSet(mon,{baseStats:{...p.species.baseStats,...mon.baseStats,[key]:n}}))}/></td>
        {['ivs','evs','boosts'].map((group,j)=><td key={group}>{group==='boosts'&&key==='hp'?'—':
          <NumberField label={side+' '+statLabels[i]+' '+['IV','EV','stage'][j]} value={mon[group]?.[key]??0} max={[31,252,6][j]} min={j===2?-6:0}
            change={n=>update(changedSet(mon,{[group]:{...mon[group],[key]:n}}))}/>}</td>)}
        <td data-nature={tone}>{total||'—'}</td></tr>;
    })}</tbody></table>;
}
function MoveRow({mon,slot,row,odds,side,crit,action,choose,update}) {
  const name=mon.moves[slot]||'', base=gen.moves.get(keyOf(name)), edits=mon.moveEdits?.[name]||{};
  const type=edits.type||base?.type||'Normal', category=edits.category||base?.category||'Status';
  const overrides=patch=>update({...mon,moveEdits:{...mon.moveEdits,[name]:{...edits,...patch}}});
  const picked=action?.kind==='move'&&action.slot===slot;
  return <div className="move-edit" style={colorStyle(type)} data-crit={crit&&row?.max>0||undefined}>
    <MovePicker label={side+' move '+(slot+1)} value={name} items={['',...choices.moves]} onPick={newMove=>{
      const moves=Array.from({length:4},(_,i)=>mon.moves[i]||''),pp=moves.map((m,i)=>ppFor(mon,m,i));
      const duplicate=moves.indexOf(newMove);
      if(newMove&&duplicate!==-1&&duplicate!==slot){moves[duplicate]='';pp[duplicate]=undefined;}
      moves[slot]=newMove;pp[slot]=movePP[keyOf(newMove)];
      const moveEdits={...mon.moveEdits};delete moveEdits[newMove];
      update({...mon,moves,pp,moveEdits});
    }}/>
    <NumberField label={side+' move '+(slot+1)+' PP'} value={ppFor(mon,name,slot)} max={255} placeholder="—" change={n=>{
      const pp=Array.from({length:4},(_,i)=>ppFor(mon,mon.moves[i],i));pp[slot]=n;update({...mon,pp});
    }}/>
    <NumberField label={side+' move '+(slot+1)+' power'} value={edits.basePower??base?.basePower} max={999} placeholder="—" change={n=>{if(name)overrides({basePower:n});}}/>
    <select aria-label={side+' move '+(slot+1)+' type'} value={type} disabled={!name} onChange={e=>overrides({type:e.target.value})}>{types.map(t=><option key={t}>{t}</option>)}</select>
    <select aria-label={side+' move '+(slot+1)+' category'} value={category} disabled={!name} onChange={e=>overrides({category:e.target.value})}>{['Physical','Special','Status'].map(c=><option key={c}>{c}</option>)}</select>
    <button type="button" className="move-output" aria-label={'Plan '+side+' '+(name||'empty move')} disabled={!name||row?.error||ppFor(mon,name,slot)===0} aria-pressed={picked} onClick={()=>choose({kind:'move',slot})}>
      <Result row={row}/>{side==='foe'&&odds&&<small className="ai" title="Estimated AI move choice">{odds.unavailable?'—':formatOdds(odds.probability)+' AI'}</small>}
    </button>
  </div>;
}
function RollPicker({row,action,choose}) {
  const [anchor,setAnchor]=useState(null);
  const values=[...new Set(row?.rolls||[])].sort((a,b)=>a-b);
  if(!values.length)return null;
  return <div className="rolls"><span className="muted">Damage rolls</span>
    {values.map(n=><button type="button" key={n} aria-pressed={action.range ? n>=action.range[0]&&n<=action.range[1] : false} onClick={()=>{
      if(anchor===null){setAnchor(n);choose({...action,range:[n,n]});}
      else{setAnchor(null);choose({...action,range:[Math.min(anchor,n),Math.max(anchor,n)]});}
    }}>{n}</button>)}</div>;
}
function SideEditor({battle,side,onChange,crit,action,choose,odds}) {
  const own=side==='player', index=own?battle.active:battle.opponent, team=own?battle.team:battle.foes, mon=team[index];
  const p=safePokemon(mon), rows=matchMoves(battle,side,crit);
  const update=next=>{const members=[...team];members[index]=next;onChange({...battle,[own?'team':'foes']:members});choose(null);};
  const observed=battle[sideKey(side)]||{};
  const setField=(k,v)=>onChange({...battle,[sideKey(side)]:{...observed,[k]:v}});
  if(!mon)return <section className="panel"><button onClick={()=>onChange({...battle,[own?'team':'foes']:[makeMon('Treecko','rnb')]})}>Add Pokémon</button></section>;
  return <section className="panel calc-side" aria-label={own?'Your Pokémon':'Opponent Pokémon'}>
    <header><h2>{own?'Your Pokémon':'Opponent'}</h2></header>
    <div className="team-tabs combat-tabs">{team.map((m,i)=><button key={i} type="button" title={m.species} aria-label={'Inspect '+m.species} aria-pressed={i===index}
      onClick={()=>{onChange({...battle,[own?'active':'opponent']:i});choose(null);}}><Sprite name={m.species}/></button>)}</div>
    <div className="calc-identity"><Sprite name={mon.species} battle/><MovePicker label={side+' Pokémon'} value={mon.species} items={choices.species} onPick={name=>update(newSpecies(mon,name))}/>
      <label>Level <NumberField label={side+' level'} value={mon.level} min={1} max={100} change={level=>update(changedSet(mon,{level}))}/></label></div>
    <div className="set-fields">
      <label>Type <select value={(mon.currentTypes||p?.types||[])[0]||'Normal'} onChange={e=>update({...mon,currentTypes:[e.target.value,(mon.currentTypes||p?.types||[])[1]].filter(Boolean)})}>{types.map(t=><option key={t}>{t}</option>)}</select></label>
      <label>Second type <select value={(mon.currentTypes||p?.types||[])[1]||''} onChange={e=>update({...mon,currentTypes:[(mon.currentTypes||p?.types||[])[0]||'Normal',e.target.value].filter(Boolean)})}><option value="">None</option>{types.map(t=><option key={t}>{t}</option>)}</select></label>
      <label>Nature <select value={mon.nature} onChange={e=>update(changedSet(mon,{nature:e.target.value}))}>{choices.natures.map(n=><option key={n}>{n}</option>)}</select></label>
      {!fixedGender(mon.species)&&<label>Gender <select value={mon.gender==='M'||mon.gender==='F'?mon.gender:''} onChange={e=>update({...mon,gender:e.target.value||undefined})}><option value="">Unknown</option><option value="M">Male</option><option value="F">Female</option></select></label>}
      <div><span className="muted">Ability</span><MovePicker label={side+' ability'} value={mon.ability} items={choices.abilities} onPick={ability=>update({...mon,ability,abilityOn:false})}/></div>
      <div><span className="muted">Item</span><MovePicker label={side+' item'} value={mon.item} items={['',...choices.items]} onPick={item=>update({...mon,item,itemSuppressed:false})}/></div>
      <label>Status <select value={mon.status} onChange={e=>update({...mon,status:e.target.value})}>{Object.entries(statuses).map(([id,n])=><option value={id} key={id}>{n}</option>)}</select></label>
    </div>
    <StatEditor mon={mon} p={p} update={update} side={side}/>
    {p&&<div className="row current-hp"><label>Current HP <NumberField label={side+' current HP'} value={p.originalCurHP} max={p.maxHP()} change={n=>update({...mon,hp:n*100/p.maxHP()})}/> / {p.maxHP()}</label>
      <label>Plan switch <select aria-label={side+' plan switch'} value={action?.kind==='switch'?action.index:''} onChange={e=>choose(e.target.value===''?null:{kind:'switch',index:Number(e.target.value)})}>
        <option value="">Choose</option>{team.map((m,i)=>i===index||m.hp<=0?null:<option key={i} value={i}>{m.species}</option>)}</select></label></div>}
    <Conditions battle={battle} side={side}/>
    <div className="moves">
      <div className="move-edit move-head" aria-hidden="true"><span>Move</span><span>PP</span><span>Power</span><span>Type</span><span>Category</span><span>Damage</span></div>
      {Array.from({length:4},(_,slot)=><MoveRow key={slot} {...{mon,slot,side,crit,action,choose,update}} row={rows[slot]} odds={odds.find(o=>o.slot===slot)}/>)}
    </div>
    {action?.kind==='move'&&<RollPicker key={action.slot+':'+crit} row={rows[action.slot]} action={action} choose={choose}/>}
    <details><summary>Side conditions &amp; history</summary><div className="field-checks">
      {Object.entries(sideFlags).map(([key,label])=><label key={key}><input type="checkbox" checked={!!observed[key]} onChange={e=>setField(key,e.target.checked)}/>{label}</label>)}
      <label><input type="checkbox" checked={!!mon.abilityOn} onChange={e=>update({...mon,abilityOn:e.target.checked})}/>Ability active</label>
      <label>Spikes <NumberField label={side+' spikes'} value={observed.spikes||0} max={3} change={n=>setField('spikes',n)}/></label>
      <label>Toxic Spikes <NumberField label={side+' toxic spikes'} value={observed.toxicSpikes||0} max={2} change={n=>setField('toxicSpikes',n)}/></label>
      {[['firstTurn','First turn'],['protectPreviousTwo','Protect twice']].map(([key,label])=><label key={key}>{label}<select value={String(mon[key]??'')} onChange={e=>update({...mon,[key]:e.target.value?e.target.value==='true':undefined})}><option value="">Unknown</option><option value="true">Yes</option><option value="false">No</option></select></label>)}
      <MovePicker label={side+' previous move'} value={mon.previousMove||''} items={['',...choices.moves]} onPick={previousMove=>update({...mon,previousMove})}/>
    </div></details>
  </section>;
}
const orderText={player:'You move first',foe:'They move first',tie:'Speed tie'};
/** Final speeds of both active Pokémon and who moves first at equal priority. */
export function SpeedOrderLine({battle}) {
  let order=null;
  try{order=speedOrder(battle);}catch{}
  if(!order)return <div className="row speed"><strong>—</strong><span>Speed</span><strong>—</strong></div>;
  return <div className="speed-order">
    <div className="row speed" data-first={order.first}><strong title="Your speed">{order.player}</strong>
      <span>{orderText[order.first]}{order.trickRoom?' · Trick Room':''}</span><strong title="Opponent speed">{order.foe}</strong></div>
    {order.notes.length>0&&<small className="muted">{order.notes.join(' · ')}</small>}
  </div>;
}
/** Small priority mark for moves that change the turn order (+1 Quick Attack, −5 Counter …). */
export function PriorityMark({battle,side,move}) {
  const n=movePriority(battle,side,move);
  return n?<small className="priority" title={'Priority '+(n>0?'+':'')+n}>{n>0?'+':'−'}{Math.abs(n)}</small>:null;
}
/** The damage mode setting: which roll planned turns use when no roll was picked for a move. */
export function DamageModeSelect({value,change}) {
  const mode=DAMAGE_MODES.find(m=>m.value===(value||'high'));
  return <label className="damage-mode" title={mode.title+' No critical hits. Pick a damage roll on a move to plan that one differently.'}>Planned damage <select value={mode.value} onChange={e=>change(e.target.value)}>
    {DAMAGE_MODES.map(m=><option key={m.value} value={m.value} title={m.title}>{m.label}</option>)}</select></label>;
}
export function BattleBar({crit,setCrit,damageMode,setDamageMode,children}) {
  return <div className="battle-toolbar"><label><input type="checkbox" checked={crit} onChange={e=>setCrit(e.target.checked)}/>Critical hits</label>
    {setDamageMode&&<DamageModeSelect value={damageMode} change={setDamageMode}/>}<div>{children}</div></div>;
}
export function Calculator({battle,onChange,crit,setCrit,damageMode,setDamageMode,actions,setActions,children}) {
  if(!battle)return <Heading title="Calculator"/>;
  const odds=aiOdds(battle);
  return <><Heading title="Calculator"><a href="#/live" className="button">Return to live battle</a></Heading>
    <BattleBar crit={crit} setCrit={setCrit} damageMode={damageMode} setDamageMode={setDamageMode}><label>Weather <select value={battle.weather} onChange={e=>onChange({...battle,weather:e.target.value})}>{weather.map(w=><option key={w} value={w}>{w||'Clear'}</option>)}</select></label></BattleBar>
    <div className="field-checks"><label>Terrain <select value={battle.terrain} onChange={e=>onChange({...battle,terrain:e.target.value})}>{terrains.map(t=><option value={t} key={t}>{t||'None'}</option>)}</select></label>
      {[['trickRoom','Trick Room'],['gravity','Gravity'],['magicRoom','Magic Room'],['wonderRoom','Wonder Room'],['mudSport','Mud Sport'],['waterSport','Water Sport']].map(([key,label])=><label key={key}>
        <input type="checkbox" checked={!!battle[key]} onChange={e=>onChange({...battle,[key]:e.target.checked})}/>{label}</label>)}</div>
    {battle.fieldNotes?.map(note=><p key={note} className="muted field-note">{note}</p>)}
    <SpeedOrderLine battle={battle}/>
    <div className="calc-columns">{sides.map(side=><SideEditor key={side} battle={battle} side={side} onChange={onChange} crit={crit} action={actions[side]}
      choose={action=>setActions(previous=>({...previous,[side]:action}))} odds={side==='foe'?odds:[]}/>)}</div>
    {battle.doubles&&<section className="calc-doubles" aria-label="All four Pokémon"><p className="muted">Double battle: the editors above show each side's left Pokémon; all four, with damage per target and the AI's odds:</p><DoublesDetail battle={battle} readOnly/></section>}
    {children}</>;
}
