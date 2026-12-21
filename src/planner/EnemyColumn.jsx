import {useMemo,useState} from 'react';
import {chanceText,switchInPrediction} from '../switchInAi';
import {trainers} from '../catalog';
import {aiOdds} from '../calculator';
import {ItemArt,Sprite,TrainerArt} from '../shared';
import {Hp,MonSheet,verdict} from './sheets';

/** The trainer of the selected lyne: six slots, click to send one out, hover for its full sheet. */
export function EnemyColumn({lyne,battle,readOnly,onPick}) {
  const [hover,setHover]=useState(null);
  const trainer=trainers.find(t=>t.id===lyne?.trainerId);
  // Hooks before any early return (React needs the same hooks on every render).
  const ai=useMemo(()=>{if(!battle||(!battle.emptyFoe&&!battle.emptyFoe2))return null;try{return switchInPrediction(battle,battle.emptyFoe?battle.opponent:battle.opponent2);}catch{return null;}},[battle]);
  if(!lyne||!battle)return <aside className="enemy-column"><p className="muted">Select a start node or turn.</p></aside>;
  const own=battle.team[battle.active];
  const slots=Array.from({length:6},(_,i)=>battle.foes[i]);
  // The sheet shows the Pokémon you hover, otherwise the one sent out (clicked) in this turn.
  const sheetIndex=hover!==null&&battle.foes[hover]?hover:battle.opponent;
  const shown=battle.foes[sheetIndex];
  const sheetBattle=shown&&{...battle,opponent:sheetIndex};
  // After a faint (or Eject Button …) the slot is empty: R&B's switch-in AI with the chance from its random rolls.
  const scoreOf=i=>ai?.scores.find(s=>s.index===i);
  const chanceOf=i=>ai?.chances.find(c=>c.index===i);
  const tag=i=>{const c=chanceOf(i);if(!c||c.max<=0)return null;return ai.sure===i?'pick':'maybe';};
  const likely=ai?ai.chances.filter(c=>c.max>0).sort((x,y)=>y.max-x.max):[];
  const range=s=>s.min===s.max?`score ${s.min>0?'+':''}${s.min}`:`score ${s.min>0?'+':''}${s.min} to ${s.max>0?'+':''}${s.max}`;
  return <aside className="enemy-column" onMouseLeave={()=>setHover(null)}>
    <header>{trainer&&<TrainerArt name={trainer.name}/>}<div><b>{battle.trainerName||lyne.name}</b>{trainer?.location&&<span className="muted">{trainer.location}</span>}</div></header>
    {ai&&<p className="enemy-ai-pick" data-sure={ai.sure!==undefined||undefined}>{ai.sure!==undefined
      ?<>Switch-in AI sends <b>{battle.foes[ai.sure].species}</b> next.</>
      :likely.length?<>Switch-in AI (random damage rolls): {likely.map((c,k)=><span key={c.index}>{k?', ':''}<b>{c.species}</b> {chanceText(c)}</span>)}. Pick who comes in.</>
      :<>{ai.reason} Pick who comes in.</>}</p>}
    <ol className="enemy-slots">{slots.map((m,i)=><li key={i}>
      {m ? <button data-active={i===battle.opponent||undefined} data-fainted={m.hp<=0||undefined} data-ai={tag(i)||undefined}
          aria-disabled={m.hp<=0||undefined} title={m.hp<=0?m.species+" has fainted":scoreOf(i)?`Switch-in AI: ${range(scoreOf(i))} (${scoreOf(i).why})`:undefined} onClick={()=>!readOnly&&m.hp>0&&onPick(i)} onMouseEnter={()=>setHover(i)} onFocus={()=>setHover(i)} aria-label={'Send out '+m.species}>
          <Sprite name={m.species} size={40}/>
          <span className="enemy-text"><b>{m.species}</b><small>Lv {m.level}{tag(i)&&<span className="enemy-ai-tag">{tag(i)==='pick'?'AI’s pick':chanceText(chanceOf(i))}</span>}</small><Hp value={m.hp}/></span>
          {m.item?<span className="mon-chip-item" title={m.item}><ItemArt name={m.item}/></span>:<span/>}
        </button>
      : <span className="enemy-empty" aria-label="Empty slot"/>}
    </li>)}</ol>
    <div className="enemy-sheet" data-open={shown||undefined}>
      {shown && <MonSheet battle={sheetBattle} mon={shown} side="foe" odds={sheetIndex===battle.opponent?aiOdds(battle):[]}/>}
    </div>
  </aside>;
}
