import {useMemo} from 'react';
import {matchMoves,Result} from '../calculator';
import {colorStyle,Sprite} from '../shared';
import {gen,keyOf} from '../catalog';
import {ChanceChoices,DamageBar} from './TurnDetail';
import {doublesSeats} from '../battle-pages';
import {doublesBoard,pairView,slotIndex} from '../doubles';
import {predictDoublesEnemyMoves} from '../aiDoubles';
import {switchInPrediction,chanceText} from '../switchInAi';
import MOVE_TARGETS from '../data/move-targets.json';

const typeOf=name=>gen.moves.get(keyOf(name))?.type;
const kindOf=name=>MOVE_TARGETS[keyOf(name)]??'selected';
const name=m=>m?.nickname||m?.species||'?';
const pct=p=>p>0&&p<0.005?'<1%':Math.round(p*100)+'%';

/**
 * Double battles in the focused node: your two Pokémon and theirs, each with a move (and its target) or a
 * switch for this turn, the AI's odds per move and target, replacements per slot, and the four-way overview.
 */
export function DoublesDetail({battle,readOnly,picks={},onPick,onSendIn,onAssume}) {
  const seats=useMemo(()=>doublesSeats(battle),[battle]);
  const odds=useMemo(()=>{try{return predictDoublesEnemyMoves(battle,{options:{},excluded:[],acceptUnknown:true});}catch(e){return {error:e.message};}},[battle]);
  const board=useMemo(()=>{try{return doublesBoard(battle);}catch{return [];}},[battle]);
  const seatAt=(side,slot)=>seats.find(s=>s.side===side&&s.slot===slot);
  const opposite=s=>seatAt(s.side==='player'?'foe':'player',s.slot)??seatAt(s.side==='player'?'foe':'player',1-s.slot);
  const out=(side)=>[slotIndex(battle,side,0),slotIndex(battle,side,1)];
  const panel=(side,slot)=>{
    const empty=side==='player'?(slot?battle.emptyPlayer2:battle.emptyPlayer):(slot?battle.emptyFoe2:battle.emptyFoe);
    const seat=seatAt(side,slot);
    const label=(side==='player'?'Your':'Their')+' '+(slot?'right':'left');
    if(empty)return <Chooser key={side+slot} {...{battle,side,slot,readOnly,onSendIn,label}}/>;
    if(!seat)return <section key={side+slot} className="turn-detail-side doubles-gone" aria-label={label}><h3 className="muted">{label}: no one left</h3></section>;
    const pick=picks[seat.key];
    const targets=[...seats.filter(t=>t.side!==side),...seats.filter(t=>t.side===side&&t.slot!==slot)];
    const aim=t=>({side:t.side,slot:t.slot});
    const defaultTarget=opposite(seat);
    const shownTarget=pick?.target?seatAt(pick.target.side,pick.target.slot)??defaultTarget:defaultTarget;
    const rowsFor=t=>{if(!t)return [];try{return matchMoves(side==='player'?pairView(battle,seat.index,t.index):pairView(battle,t.index,seat.index),side,false);}catch{return [];}};
    const rows=rowsFor(shownTarget);
    const other=seats.find(t=>t.side!==side&&t!==shownTarget);
    const otherRows=rowsFor(other);
    const enemyOdds=side==='foe'&&!odds.error?odds.enemies.find(e=>e.slot===slot)?.moves:undefined;
    const bench=(side==='player'?battle.team:battle.foes).map((m,i)=>[m,i]).filter(([m,i])=>m.hp>0&&!out(side).includes(i));
    return <section key={side+slot} className="turn-detail-side" aria-label={label}>
      <h3 className="turn-detail-head"><Sprite name={seat.mon.species} size={40}/><span>{name(seat.mon)} <span className="muted">Lv {seat.mon.level} · {label.toLowerCase()}{seat.mon.illusion&&<> · looks like {seat.mon.illusion} (Illusion)</>}</span></span></h3>
      <DamageBar hp={seat.mon.hp}/>
      <ul className="turn-detail-moves nodrag">{Array.from({length:4},(_,i)=>{
        const move=seat.mon.moves[i]||'', row=rows[i], second=otherRows[i];
        const picked=pick?.kind==='move'&&pick.slot===i;
        const chance=enemyOdds?.find(m=>m.slot===i);
        const single=['selected','random'].includes(kindOf(move));
        return <li key={i} style={colorStyle(typeOf(move))} data-pickable={onPick&&move?'':undefined} data-picked={picked||undefined}
          onClick={()=>onPick&&move&&onPick(seat.key,picked?null:{kind:'move',slot:i,...(single&&defaultTarget?{target:aim(defaultTarget)}:{})})}
          title={onPick&&move?(picked?'Picked for this turn (click to unpick)':'Use this move this turn'):undefined}>
          <span className="move-name">{move||'—'}{second&&!second.error&&second.maxPercent>0&&other&&<small className="muted doubles-second"><Sprite name={other.mon.species} size={18}/>{name(other.mon)} {second.minPercent.toFixed(0)}–{second.maxPercent.toFixed(0)}%</small>}</span>
          <Result row={row}/>
          {side==='foe'&&<span className="odds" title={chance?.targets||chance?.ally?[...Object.entries(chance.targets||{}).map(([k,p])=>`${name(battle.team[slotIndex(battle,'player',+k)])}: ${pct(p)}`),...(chance.ally?[`its partner: ${pct(chance.ally)}`]:[])].join(' · '):'Chance the AI picks this move'}>{chance?pct(chance.probability):''}</span>}
        </li>;})}</ul>
      {pick?.kind==='move'&&['selected','random'].includes(kindOf(seat.mon.moves[pick.slot]))&&<div className="turn-detail-switch nodrag doubles-targets"><span className="muted">{kindOf(seat.mon.moves[pick.slot])==='random'?'Random target (50%), planned on':'Target'}</span>
        {targets.map(t=>{const on=pick.target&&pick.target.side===t.side&&pick.target.slot===t.slot;
          return <button key={t.key} aria-pressed={!!on} title={(t.side===side?'Your partner ':'')+name(t.mon)} onClick={()=>onPick(seat.key,{...pick,target:aim(t)})}>
            <Sprite name={t.mon.species} size={22}/>{t.side===side&&<small>partner</small>}</button>;})}
      </div>}
      {pick?.kind==='move'&&<ChanceChoices battle={seat.view} side={side} mon={seat.mon} move={seat.mon.moves[pick.slot]} value={picks.assume?.[seat.key]} onChange={onAssume&&(v=>onAssume(seat.key,v))}/>}
      {onPick&&bench.length>0&&<div className="turn-detail-switch nodrag"><span className="muted">{side==='player'?'Switch to':'They switch to'}</span>
        {bench.map(([m,i])=>{const on=pick?.kind==='switch'&&pick.index===i;
          return <button key={i} aria-pressed={on} title={(on?'Picked: ':'')+'Switch to '+m.species} onClick={()=>onPick(seat.key,on?null:{kind:'switch',index:i})}><Sprite name={m.species} size={26}/></button>;})}
      </div>}
    </section>;
  };
  return <div className="turn-detail-doubles-wrap">
    <div className="turn-detail turn-detail-doubles">
      <div className="doubles-team" data-side="player"><h4>You</h4>{panel('player',0)}{panel('player',1)}</div>
      <div className="doubles-team" data-side="foe"><h4>Opponent</h4>{panel('foe',0)}{panel('foe',1)}</div>
    </div>
    {odds.error&&<p className="muted doubles-note">AI odds: {odds.error}</p>}
    {board.length>0&&<details className="doubles-board nodrag" open>
      <summary>All four · fastest first</summary>
      <table><tbody>{board.map(r=><tr key={r.attacker.side+r.attacker.slot} data-side={r.attacker.side}>
        <th scope="row"><Sprite name={r.attacker.mon.species} size={22}/>{name(r.attacker.mon)} <small className="muted">{Number.isFinite(r.speed)?r.speed:'—'}</small></th>
        {r.cells.map(c=><td key={c.target.side+c.target.slot}>{c.best?<><span>{c.best.name}</span> <b>{c.best.minPercent.toFixed(0)}–{c.best.maxPercent.toFixed(0)}%</b> <small className="muted"><Sprite name={c.target.mon.species} size={18}/>{name(c.target.mon)}{c.ko?' · '+c.ko:''}</small></>:<span className="muted">no damage on {name(c.target.mon)}</span>}</td>)}
      </tr>)}</tbody></table>
    </details>}
  </div>;
}

/** An empty slot after a faint: who comes in, with the switch-in AI's chances for their side. */
function Chooser({battle,side,slot,readOnly,onSendIn,label}) {
  const list=side==='player'?battle.team:battle.foes;
  const outNow=[slotIndex(battle,side,0),slotIndex(battle,side,1)];
  const gone=slot?(side==='player'?battle.active2:battle.opponent2):(side==='player'?battle.active:battle.opponent);
  const ai=useMemo(()=>{if(side!=='foe')return null;try{return switchInPrediction(battle,gone);}catch{return null;}},[battle,side,gone]);
  const chance=i=>ai?.chances.find(c=>c.index===i);
  return <section className="turn-detail-side turn-detail-empty" aria-label={label+': who comes in'}>
    <h3>{side==='player'?'Who do you send in':'Who do they send in'} ({slot?'right':'left'})?</h3>
    <p className="muted">{name(list[gone])} fainted.{side==='foe'?(ai?.sure!==undefined?` Switch-in AI sends ${list[ai.sure].species}.`:ai?.chances.length?' Switch-in AI chances shown.':' Pick who you think comes next.'):''}</p>
    <div className="turn-detail-switch nodrag">{list.map((m,i)=>i!==gone&&!outNow.includes(i)&&<button key={i} disabled={readOnly||m.hp<=0} title={m.hp<=0?m.species+' has fainted':'Send in '+m.species}
      onClick={()=>onSendIn?.(side,i,slot)}><Sprite name={m.species} size={30}/>{chance(i)&&chance(i).max>0&&<small>{chanceText(chance(i))}</small>}</button>)}</div>
  </section>;
}
