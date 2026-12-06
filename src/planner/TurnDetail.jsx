import {useMemo,useState} from 'react';
import {choices} from '../catalog';
import {aiOdds,matchMoves,MovePicker,Result} from '../calculator';
import {gen,keyOf} from '../catalog';
import {colorStyle} from '../shared';
import {MonSheet} from './sheets';
import {abilitiesFor,hasLearnset,learnableMoves} from '../learnsets';

const STATUSES=[['','Healthy'],['psn','Poisoned'],['tox','Badly poisoned'],['brn','Burned'],['par','Paralysed'],['slp','Asleep'],['frz','Frozen']];
const typeOf=move=>gen.moves.get(keyOf(move))?.type||'Normal';

/** HP bar with a move's damage range drawn on it: solid = always lost, faded = may be lost. */
function DamageBar({hp,row}) {
  const now=Math.max(0,Math.min(100,hp??100));
  const max=row?Math.min(now,row.maxPercent):0, min=row?Math.min(now,row.minPercent):0;
  return <div className="damage-bar" title={row?`${row.minPercent.toFixed(1)}–${row.maxPercent.toFixed(1)}% · ${now-max<=0?(now-min<=0?'always KOs':'may KO'):'leaves '+Math.round(now-max)+'–'+Math.round(now-min)+'%'}`:Math.round(now)+'% HP'}>
    <span className="damage-left" style={{width:(now-max)+'%'}} data-tone={now>50?'high':now>20?'mid':'low'}/>
    {row&&<><span className="damage-maybe" style={{left:(now-max)+'%',width:(max-min)+'%'}}/><span className="damage-sure" style={{left:(now-min)+'%',width:min+'%'}}/></>}
    {row&&<span className="damage-text">{now-max<=0?(now-min<=0?'KO':'may KO'):`${Math.round(now-max)}–${Math.round(now-min)}% left`}</span>}
  </div>;
}

/** Level 2: moves with damage and AI odds, abilities, items and status; simple edits. */
export function TurnDetail({battle,readOnly,onChange,anyMove}) {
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
  // Your moves: what the Pokémon can learn by its level (incl. earlier evolutions) unless any move is allowed.
  const moveChoices=mon=>anyMove||!hasLearnset(mon.species)?choices.moves:[...new Set([...learnableMoves(mon.species,mon.level),...mon.moves.filter(Boolean)])].sort((a,b)=>a.localeCompare(b));
  const abilityList=mon=>{const own=abilitiesFor(mon.species);return own.length?'lyne-abilities-'+(mon.species.replace(/\W/g,'')):'lyne-abilities';};
  const column=(side,mon,rows,o)=><section className="turn-detail-side" aria-label={side==='player'?'Your Pokémon':'Their Pokémon'}>
    <h3>{mon.nickname||mon.species} <span className="muted">Lv {mon.level}</span></h3>
    <DamageBar hp={mon.hp} row={hit&&hit.side!==side?hit.row:null}/>
    <div className="turn-detail-fields nodrag">
      <label>Ability<input list={abilityList(mon)} value={mon.ability||''} readOnly={readOnly} onChange={e=>patch(side,{ability:e.target.value})}/></label>
      <label>Item<input list="lyne-items" value={mon.item||''} readOnly={readOnly} onChange={e=>patch(side,{item:e.target.value})}/></label>
      <label>Status<select value={mon.status||''} disabled={readOnly} onChange={e=>patch(side,{status:e.target.value})}>{STATUSES.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
      <label>HP %<input type="number" min={0} max={100} value={Math.round(mon.hp)} readOnly={readOnly} onChange={e=>patch(side,{hp:Math.max(0,Math.min(100,+e.target.value||0))})}/></label>
    </div>
    <ul className="turn-detail-moves nodrag">{Array.from({length:4},(_,i)=>{
      const name=mon.moves[i]||'', row=rows[i], chance=o.find(x=>x.slot===i);
      return <li key={i} style={colorStyle(typeOf(name))} onMouseEnter={()=>row&&!row.error&&row.maxPercent>0&&setHit({side,row})} onMouseLeave={()=>setHit(null)}>
        {readOnly||side==='foe' ? <span className="move-name">{name||'—'}</span>
          : <MovePicker label={'Move '+(i+1)} value={name} items={['',...moveChoices(mon)]} onPick={m=>{const moves=Array.from({length:4},(_,j)=>mon.moves[j]||'');moves[i]=m;patch(side,{moves});}}/>}
        <Result row={row}/>
        {side==='foe' && <span className="odds" title="Chance the AI picks this move">{chance?Math.round(chance.probability*100)+'%':''}</span>}
      </li>;
    })}</ul>
  </section>;
  if(!own||!foe)return null;
  return <div className="turn-detail">
    {column('player',own,ours,[])}
    {column('foe',foe,theirs,odds)}
    <datalist id="lyne-items">{choices.items.map(i=><option key={i} value={i}/>)}</datalist>
    <datalist id="lyne-abilities">{choices.abilities.map(i=><option key={i} value={i}/>)}</datalist>
    {[own,foe].map(m=>abilitiesFor(m.species).length>0&&<datalist key={m.species} id={'lyne-abilities-'+m.species.replace(/\W/g,'')}>{abilitiesFor(m.species).map(i=><option key={i} value={i}/>)}</datalist>)}
  </div>;
}
export {MonSheet};
