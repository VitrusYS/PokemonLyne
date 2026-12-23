import {hitsForRoll} from '../damageMode';
import {useMemo,useState} from 'react';
import {choices} from '../catalog';
import {aiOdds,aiSwitchText,matchMoves,Result} from '../calculator';
import {gen,keyOf} from '../catalog';
import {colorStyle,Sprite} from '../shared';
import {MonSheet} from './sheets';
import {abilitiesFor} from '../learnsets';
import {hitOdds} from '../accuracy';
import {addedEffectOdds,flinchOdds} from '../effectOdds';
import {contactOptions,contactWhat} from '../statusActions';
import {makesContact} from '../turnSteps';
import {slotSpeeds} from '../doubles';
import {metronomeCalls} from '../callMoves';
import {BINDING_SHORT_CHANCE,FOCUS_BAND_CHANCE,RAMPAGE_END_CHANCE,critOdds,movesFirstOdds,confusionOdds,CONFUSION_SELF_HIT,FULL_PARA_CHANCE,INFATUATION_CHANCE,pct,sleepOdds,THAW_CHANCE} from '../chanceOdds';
import {confusionCount} from '../activation';
import {hitChoices,hitCountOdds,TRIPLE_KICKS} from '../moveExtras';
import {INFATUATION_BITS} from '../actionChance';
import {lockedRampage} from '../rampageMoves';

/**
 * Chances that decide whether this Pokémon acts. Nothing is assumed: the status goes on until
 * its end is certain, and the player can pick what happens this turn.
 */
export function ChanceChoices({battle,side,mon,move,value={},onChange}) {
  const rows=[];
  const add=(key,label,chance,info,can=true)=>rows.push({key,label,chance,info,can});
  const sleep=sleepOdds(mon);
  if(sleep)add('wake','Wakes up',sleep.wake,sleep.certain?'Wakes up this turn for sure.'
    :sleep.known?`Asleep · wakes in ${sleep.maxLeft} turn${sleep.maxLeft===1?'':'s'}.`
    :`Asleep · sleep lasts 1–3 turns · ${sleep.wake?pct(sleep.wake)+' chance to wake this turn':"can't wake this turn"}, asleep ${sleep.maxLeft} more turn${sleep.maxLeft===1?'':'s'} at most.`,!sleep.certain&&sleep.wake>0);
  if(mon.status==='frz')add('thaw','Thaws',THAW_CHANCE,`Frozen · ${pct(THAW_CHANCE)} chance to thaw each turn, no limit.`);
  const counter=confusionCount(mon), conf=confusionOdds(mon,counter);
  if(conf){
    add('snapOut','Snaps out',conf.snapOut,conf.certain?'Snaps out of confusion this turn for sure.'
      :conf.known?`Confused · snaps out in ${conf.maxLeft} turn${conf.maxLeft===1?'':'s'}.`
      :`Confused · lasts 2–5 turns · ${conf.snapOut?pct(conf.snapOut)+' chance to snap out this turn':"can't snap out this turn"}, ${conf.maxLeft} more turn${conf.maxLeft===1?'':'s'} at most.`,!conf.certain&&!conf.known&&conf.snapOut>0);
    if(!conf.certain)add('selfHit','Hits itself',CONFUSION_SELF_HIT,`While confused: ${pct(CONFUSION_SELF_HIT)} chance it hits itself instead of moving.`);
  }
  if(mon.status==='par')add('fullPara','Fully paralysed',FULL_PARA_CHANCE,`Paralysed · ${pct(FULL_PARA_CHANCE)} chance it can't move each turn.`);
  if((mon.volatileStatus??0)&INFATUATION_BITS)add('infatuated','Immobilised by love',INFATUATION_CHANCE,`Infatuated · ${pct(INFATUATION_CHANCE)} chance it can't move each turn.`);
  // A binding move (Wrap, Whirlpool…): 4 or 5 turns; the short one is never assumed.
  const held=mon.trappingTurnsRemaining;
  if(held>0){
    const what=`Trapped by ${mon.trappingMove||'a binding move'}`;
    if(mon.trappingUnsure&&held===2)add('freed','Freed now',BINDING_SHORT_CHANCE,`${what} · lasts 4–5 turns · ${pct(BINDING_SHORT_CHANCE)} chance it ends at the end of this turn, 1 more turn at most.`);
    else rows.push({key:'trapped',info:`${what} · ${mon.trappingUnsure?`lasts 4–5 turns · can't switch out for ${held} more turn${held===1?'':'s'} at most`:`can't switch out for ${held} more turn${held===1?'':'s'}`}.`,can:false});
  }
  // A rampage (Outrage, Thrash …) on its second turn: 2 or 3 turns in all, the short one is never assumed.
  const rampage=lockedRampage(mon);
  if(rampage)rampage.left===undefined
    ?add('rampageEnds','Rampage ends',RAMPAGE_END_CHANCE,`Locked into ${rampage.move} · lasts 2–3 turns · ${pct(RAMPAGE_END_CHANCE)} chance it ends after this turn (then confused), 1 more turn at most.`)
    :rows.push({key:'rampage',info:`Locked into ${rampage.move} · ${rampage.left===1?'this is its last turn':`${rampage.left} more turns`}, then confused.`,can:false});
  // Quick Claw (20%) / Quick Draw (30%, damaging moves): it may move first in its priority bracket.
  const claw=mon.item==='Quick Claw'&&mon.ability!=='Klutz'&&!mon.itemSuppressed, draw=mon.ability==='Quick Draw'&&move&&gen.moves.get(keyOf(move))?.category!=='Status';
  const first=move&&movesFirstOdds(!!draw,claw);
  if(first)add('movesFirst','Moves first',first.chance,`${first.why} · ${pct(first.chance)} chance it moves first in its priority bracket this turn.`);
  // A critical hit for the move picked this turn (R&B: 1/16, raised by Scope Lens, high-crit moves, Focus Energy…).
  const crit=move&&critOdds(battle,side,move);
  if(crit)add('crit','Critical hit',crit.chance,crit.chance>=1?`${move} lands a critical hit for sure (${crit.why}).`
    :crit.chance<=0?`${move} can't land a critical hit (${crit.why}).`
    :`${move} · critical hit chance 1 in ${Math.round(1/crit.chance)}${crit.why?` (${crit.why})`:''}.`,crit.chance>0&&crit.chance<1);
  const target=side==='player'?battle.foes[battle.opponent]:battle.team[battle.active];
  // Accuracy: a hit is planned; a miss is the player's pick.
  const aim=move&&target&&hitOdds(battle,mon,target,move);
  if(aim)add('miss','Misses',1-aim.chance,`${move} · ${pct(aim.chance)} chance to hit${aim.why?` (${aim.why})`:''} · a hit is planned.`);
  // The move's added effect and flinch chance: never assumed, the player can pick them.
  const added=move&&target&&addedEffectOdds(battle,mon,target,move);
  if(added)add('effect',added.what,added.chance,`${move} · ${pct(added.chance)} chance ${added.what} · not assumed.`);
  const flinch=move&&target&&flinchOdds(battle,mon,target,move);
  if(flinch)add('flinch','Flinches',flinch.chance,`${move} · ${pct(flinch.chance)} chance ${flinch.what} if it moves first · not assumed.`);
  // End of turn: Shed Skin (1 in 3) and Harvest (50% outside sun).
  if(mon.ability==='Shed Skin'&&mon.status&&mon.hp>0)add('shedSkin','Shed Skin cures it',1/3,`Shed Skin · 1 in 3 chance to cure its status at the end of this turn · not assumed.`);
  if(mon.ability==='Harvest'&&!mon.item&&/ Berry$/.test(mon.previousItem||'')&&!['Sun','Harsh Sunshine'].includes(battle.weather)&&mon.hp>0)
    add('harvest','Berry grows back',0.5,`Harvest · 50% chance its ${mon.previousItem} grows back at the end of this turn · not assumed.`);
  // Metronome: any move it can call, at random; the player can name one to plan the turn with.
  if(move==='Metronome')rows.push({key:'metronome',metronome:true,info:`Metronome calls a random move · not assumed${value.metronome?` · planned: ${value.metronome}`:''}.`});
  // Moody: at the end of the turn one random stat +2 and a different one −1 (R&B: accuracy and evasion too).
  if(mon.ability==='Moody'&&mon.hp>0)rows.push({key:'moody',moody:true,info:`Moody · at the end of this turn one random stat +2 and a different one −1 (1 in 7, then 1 in 6) · not assumed.`});
  // Doubles: a Speed tie with another Pokémon out is random; the player can let this one win it.
  if(battle.doubles){
    const speeds=slotSpeeds(battle), own=speeds.find(x=>x.slot.mon===mon);
    const tied=own&&speeds.filter(x=>x.slot.mon!==mon&&x.speed===own.speed).map(x=>x.slot.mon.nickname||x.slot.mon.species);
    if(tied?.length)add('tieFirst','Wins the tie',0.5,`Ties on Speed (${own.speed}) with ${tied.join(' and ')} · 50% chance it moves first if their moves have the same priority · not assumed.`);
  }
  // Doubles: Healer, 30% to cure the partner's status at the end of the turn.
  const partner=battle.doubles&&(side==='player'?(battle.emptyPlayer2?undefined:battle.team[battle.active2]):(battle.emptyFoe2?undefined:battle.foes[battle.opponent2]));
  if(mon.ability==='Healer'&&partner&&partner!==mon&&partner.hp>0&&partner.status)
    add('healer','Healer cures it',0.3,`Healer · 30% chance to cure ${partner.nickname||partner.species}'s status at the end of this turn · not assumed.`);
  // The target's Cursed Body: 1 in 3 to disable the move that hit it.
  if(move&&target&&target.ability==='Cursed Body'&&gen.moves.get(keyOf(move))?.category!=='Status'&&!mon.disabledMove&&!mon.disableTurnsRemaining&&mon.ability!=='Aroma Veil')
    add('cursedBody','Gets disabled',1/3,`${target.nickname||target.species}'s Cursed Body · 1 in 3 chance ${move} gets disabled for 4 turns · not assumed.`);
  // Tri Attack: 20% (Serene Grace 40%) for one of burn, paralysis or freeze, a third each.
  if(move==='Tri Attack'&&target&&!target.status&&mon.ability!=='Sheer Force'&&target.ability!=='Shield Dust'){
    const each=(mon.ability==='Serene Grace'?0.4:0.2)/3, who=target.nickname||target.species;
    for(const [st,word] of [['brn','gets burned'],['par','gets paralyzed'],['frz','gets frozen']])
      rows.push({key:'triAttack',value:st,label:`${who} ${word}`,chance:each,can:true,info:`Tri Attack · ${pct(each)} chance ${who} ${word} · not assumed.`});
  }
  // Contact abilities (Static, Flame Body, Poison Point, Effect Spore, Cute Charm; the user's Poison Touch).
  if(move&&target&&gen.moves.get(keyOf(move))?.category!=='Status'&&makesContact(battle,mon,move))
    for(const c of contactOptions(battle,mon,target,target.hp>0)){
      const what=contactWhat(c,mon,target);
      rows.push({key:'contact',value:`${c.on}:${c.effect}`,label:what,chance:c.chance/100,can:true,
        info:`${move} · ${c.chance}% chance ${what} (${c.why})${c.ifGendersDiffer?' if their genders differ':''} · not assumed.`});
    }
  // The target's Focus Band: 10% chance to hang on with 1 HP after a hit that would knock it out.
  if(move&&target&&target.item==='Focus Band'&&target.ability!=='Klutz'&&!target.itemSuppressed&&!battle.magicRoom&&gen.moves.get(keyOf(move))?.category!=='Status')
    add('focusBand','Focus Band holds',FOCUS_BAND_CHANCE,`${target.nickname||target.species}'s Focus Band · ${pct(FOCUS_BAND_CHANCE)} chance it hangs on with 1 HP if ${move} would knock it out.`);
  // 2–5 hit moves: how many times it hits (Skill Link always 5, Loaded Dice 4 or 5).
  const hitOptions=move&&hitChoices(mon,gen.moves.get(keyOf(move))?.multihit,move);
  const triple=move&&TRIPLE_KICKS.includes(move);
  const countOdds=hitOptions&&hitCountOdds(hitOptions,move,aim?aim.chance:1);
  if(hitOptions&&(!triple||aim))rows.push({key:'hits',odds:countOdds,info:triple
    ?`${move} · each hit checks accuracy and it stops at the first miss · planned as ${value.hits??3} hit${(value.hits??3)===1?'':'s'}.`
    :`${move} hits ${hitOptions[0]}–${hitOptions[hitOptions.length-1]} times · planned as ${value.hits??'the planned damage says'} (High: ${hitsForRoll(hitOptions,'max')}, Average: ${hitsForRoll(hitOptions,'mid')}, Low: ${hitsForRoll(hitOptions,'min')}).`,hits:hitOptions});
  if(!rows.length)return null;
  return <div className="turn-chances nodrag" aria-label="Chances this turn">
    {rows.map(r=><div key={r.key+(r.value??'')} className="turn-chance">
      <span className="muted">{r.info}</span>
      {onChange && r.hits && <span className="turn-hit-choice" role="group" aria-label="Hits">{r.hits.map(n=><button key={n} type="button" aria-pressed={value.hits===n}
        title={value.hits===n?'Picked (click to undo)':`Plan ${n} hits`} onClick={()=>onChange({...value,hits:value.hits===n?undefined:n})}>{n} <b>{pct(r.odds[n])}</b></button>)}</span>}
      {onChange && r.metronome && <input className="turn-metronome" list="lyne-metronome" aria-label="Move Metronome calls" placeholder="Called move" value={value.metronome||''}
        onChange={e=>{const v=e.target.value;onChange({...value,metronome:v||undefined});}}/>}
      {r.metronome && <datalist id="lyne-metronome">{METRONOME_MOVES.map(m=><option key={m} value={m}/>)}</datalist>}
      {onChange && r.moody && (()=>{const [up='',down='']=(value.moody||'').split(':');
        const set=(u,d)=>onChange({...value,moody:u||d?`${u}:${d}`:undefined});
        const pick=(v,on,label)=><select aria-label={label} value={v} onChange={e=>on(e.target.value)}><option value="">{label}</option>{MOODY_STATS.map(([k,n])=><option key={k} value={k}>{n}</option>)}</select>;
        return <span className="turn-moody">{pick(up,u=>set(u,down),'+2')} {pick(down,d=>set(up,d),'−1')}</span>;})()}
      {onChange && r.can && (()=>{const on=r.value!==undefined?value[r.key]===r.value:!!value[r.key];
        return <button type="button" aria-pressed={on} title={on?'Picked for this turn (click to undo)':'Pick this for the planned turn'}
        onClick={()=>onChange({...value,[r.key]:on?undefined:(r.value??true)})}>{r.label} <b>{pct(r.chance)}</b></button>;})()}
    </div>)}
  </div>;
}

const METRONOME_MOVES=(choices.moves||[]).filter(m=>metronomeCalls(m));
const MOODY_STATS=[['atk','Attack'],['def','Defense'],['spa','Sp. Atk'],['spd','Sp. Def'],['spe','Speed'],['accuracy','Accuracy'],['evasion','Evasion']];
const STATUSES=[['','Healthy'],['psn','Poisoned'],['tox','Badly poisoned'],['brn','Burned'],['par','Paralysed'],['slp','Asleep'],['frz','Frozen']];
const typeOf=move=>gen.moves.get(keyOf(move))?.type||'Normal';

/** HP bar with a move's damage range drawn on it: solid = always lost, faded = may be lost. */
export function DamageBar({hp,row}) {
  const now=Math.max(0,Math.min(100,hp??100));
  const max=row?Math.min(now,row.maxPercent):0, min=row?Math.min(now,row.minPercent):0;
  return <div className="damage-bar" title={row?`${row.minPercent.toFixed(1)}–${row.maxPercent.toFixed(1)}% · ${now-max<=0?(now-min<=0?'always KOs':'may KO'):'leaves '+Math.round(now-max)+'–'+Math.round(now-min)+'%'}`:Math.round(now)+'% HP'}>
    <span className="damage-left" style={{width:(now-max)+'%'}} data-tone={now>50?'high':now>20?'mid':'low'}/>
    {row&&<><span className="damage-maybe" style={{left:(now-max)+'%',width:(max-min)+'%'}}/><span className="damage-sure" style={{left:(now-min)+'%',width:min+'%'}}/></>}
    {row&&<span className="damage-text">{now-max<=0?(now-min<=0?'KO':'may KO'):`${Math.round(now-max)}–${Math.round(now-min)}% left`}</span>}
  </div>;
}

/** Level 2: moves with damage and AI odds, abilities, items and status; simple edits. */
export function TurnDetail({battle,readOnly,onChange,picks={},onPick,onSendIn,onAssume}) {
  const own=battle.team[battle.active], foe=battle.foes[battle.opponent];
  const ours=useMemo(()=>{try{return matchMoves(battle,'player',false);}catch{return [];}},[battle]);
  const theirs=useMemo(()=>{try{return matchMoves(battle,'foe',false);}catch{return [];}},[battle]);
  const odds=useMemo(()=>aiOdds(battle),[battle]);
  // Hovering a move previews its damage on the other Pokémon's HP bar.
  const [hit,setHit]=useState(null);
  const patch=(side,changes)=>{
    const key=side==='player'?'team':'foes', index=side==='player'?battle.active:battle.opponent;
    onChange({...battle,[key]:battle[key].map((m,i)=>i===index?{...m,...changes,battleStats:undefined}:m)});
  };
  const abilityList=mon=>{const own=abilitiesFor(mon.species);return own.length?'lyne-abilities-'+(mon.species.replace(/\W/g,'')):'lyne-abilities';};
  const column=(side,mon,rows,o)=><section className="turn-detail-side" aria-label={side==='player'?'Your Pokémon':'Their Pokémon'}>
    <h3 className="turn-detail-head"><Sprite name={mon.species} size={40}/><span>{mon.nickname||mon.species} <span className="muted">Lv {mon.level}{mon.illusion&&<> · looks like {mon.illusion} (Illusion)</>}</span></span></h3>
    <DamageBar hp={mon.hp} row={hit&&hit.side!==side?hit.row:null}/>
    <div className="turn-detail-fields nodrag">
      <label>Ability<input list={abilityList(mon)} value={mon.ability||''} readOnly={readOnly} onChange={e=>patch(side,{ability:e.target.value})}/></label>
      <label>Item<input list="lyne-items" value={mon.item||''} readOnly={readOnly} onChange={e=>patch(side,{item:e.target.value})}/></label>
      <label>Status<select value={mon.status||''} disabled={readOnly} onChange={e=>patch(side,{status:e.target.value})}>{STATUSES.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
      <label>HP %<input type="number" min={0} max={100} value={Math.round(mon.hp)} readOnly={readOnly} onChange={e=>patch(side,{hp:Math.max(0,Math.min(100,+e.target.value||0))})}/></label>
    </div>
    <ul className="turn-detail-moves nodrag">{Array.from({length:4},(_,i)=>{
      const name=mon.moves[i]||'', row=rows[i], chance=o.find(x=>x.slot===i);
      const picked=picks[side]?.kind==='move'&&picks[side].slot===i;
      return <li key={i} style={colorStyle(typeOf(name))} data-pickable={onPick&&name?'':undefined} data-picked={picked||undefined}
        onClick={()=>onPick&&name&&onPick(side,picked?null:{kind:'move',slot:i})} title={onPick&&name?(picked?'Picked for this turn (click to unpick)':'Use this move this turn'):undefined} onMouseEnter={()=>row&&!row.error&&row.maxPercent>0&&setHit({side,row})} onMouseLeave={()=>setHit(null)}>
        <span className="move-name">{name||'—'}</span>
        <Result row={row}/>
        {side==='foe' && <span className="odds" title="Chance the AI picks this move">{chance?Math.round(chance.probability*100)+'%':''}</span>}
      </li>;
    })}</ul>
    {side==='foe'&&!battle.emptyPlayer&&(()=>{const t=aiSwitchText(battle);return t&&<p className="muted turn-ai-switch">{t}</p>;})()}
    <ChanceChoices battle={battle} side={side} mon={mon} move={picks[side]?.kind==='move'?mon.moves[picks[side].slot]:''} value={picks.assume?.[side]} onChange={onAssume&&(v=>onAssume(side,v))}/>
    {onPick && (()=>{const list=side==='player'?battle.team:battle.foes, active=side==='player'?battle.active:battle.opponent;
      const bench=list.map((m,i)=>[m,i]).filter(([m,i])=>i!==active&&m.hp>0);
      return bench.length>0 && <div className="turn-detail-switch nodrag"><span className="muted">{side==='player'?'Switch to':'They switch to'}</span>
        {bench.map(([m,i])=>{const on=picks[side]?.kind==='switch'&&picks[side].index===i;
          return <button key={i} aria-pressed={on} title={(on?'Picked: ':'')+'Switch to '+m.species} onClick={()=>onPick(side,on?null:{kind:'switch',index:i})}><Sprite name={m.species} size={26}/></button>;})}
      </div>;})()}
  </section>;
  // After a faint the slot is empty until someone is chosen to come in.
  const chooser=side=>{const list=side==='player'?battle.team:battle.foes, out=side==='player'?battle.active:battle.opponent;
    return <section className="turn-detail-side turn-detail-empty" aria-label={side==='player'?'Your next Pokémon':'Their next Pokémon'}>
      <h3>{side==='player'?'Who do you send in?':'Who do they send in?'}</h3>
      <p className="muted">{(list[out]?.nickname||list[out]?.species)+(list[out]?.hp>0?' left the field.':' fainted.')}{side==='foe'?' Pick who you think comes next.':''}</p>
      <div className="turn-detail-switch nodrag">{list.map((m,i)=>i!==out&&<button key={i} disabled={readOnly||m.hp<=0} title={m.hp<=0?m.species+' has fainted':'Send in '+m.species}
        onClick={()=>onSendIn?.(side,i)}><Sprite name={m.species} size={30}/></button>)}</div>
    </section>;};
  if(!own||!foe)return null;
  return <div className="turn-detail">
    {battle.emptyPlayer?chooser('player'):column('player',own,battle.emptyFoe?[]:ours,[])}
    {battle.emptyFoe?chooser('foe'):column('foe',foe,battle.emptyPlayer?[]:theirs,battle.emptyPlayer?[]:odds)}
    <datalist id="lyne-items">{choices.items.map(i=><option key={i} value={i}/>)}</datalist>
    <datalist id="lyne-abilities">{choices.abilities.map(i=><option key={i} value={i}/>)}</datalist>
    {[own,foe].map(m=>abilitiesFor(m.species).length>0&&<datalist key={m.species} id={'lyne-abilities-'+m.species.replace(/\W/g,'')}>{abilitiesFor(m.species).map(i=><option key={i} value={i}/>)}</datalist>)}
  </div>;
}
export {MonSheet};
