import {useState} from 'react';
import {trainers} from '../catalog';
import {aiOdds} from '../calculator';
import {ItemArt,Sprite,TrainerArt} from '../shared';
import {Hp,MonSheet,verdict} from './sheets';

/** The trainer of the selected lyne: six slots, click to send one out, hover for its full sheet. */
export function EnemyColumn({lyne,battle,readOnly,onPick}) {
  const [hover,setHover]=useState(null);
  const trainer=trainers.find(t=>t.id===lyne?.trainerId);
  if(!lyne||!battle)return <aside className="enemy-column"><p className="muted">Select a start node or turn.</p></aside>;
  const own=battle.team[battle.active];
  const slots=Array.from({length:6},(_,i)=>battle.foes[i]);
  const shown=hover!==null&&battle.foes[hover];
  const sheetBattle=shown&&{...battle,opponent:hover};
  return <aside className="enemy-column" onMouseLeave={()=>setHover(null)}>
    <header>{trainer&&<TrainerArt name={trainer.name}/>}<div><b>{battle.trainerName||lyne.name}</b>{trainer?.location&&<span className="muted">{trainer.location}</span>}</div></header>
    <ol className="enemy-slots">{slots.map((m,i)=><li key={i}>
      {m ? <button data-active={i===battle.opponent||undefined} data-fainted={m.hp<=0||undefined} style={(()=>{const v=verdict(battle,own,m);return v?{'--verdict':v.color}:undefined;})()}
          onClick={()=>!readOnly&&onPick(i)} onMouseEnter={()=>setHover(i)} onFocus={()=>setHover(i)} aria-label={'Send out '+m.species}>
          <Sprite name={m.species} size={40}/>
          <span className="enemy-text"><b>{m.species}</b><small>Lv {m.level}</small><Hp value={m.hp}/></span>
          {m.item?<span className="mon-chip-item" title={m.item}><ItemArt name={m.item}/></span>:<span/>}
        </button>
      : <span className="enemy-empty" aria-label="Empty slot"/>}
    </li>)}</ol>
    <div className="enemy-sheet" data-open={shown||undefined}>
      {shown && <MonSheet battle={sheetBattle} mon={battle.foes[hover]} side="foe" odds={hover===battle.opponent?aiOdds(battle):[]}/>}
    </div>
  </aside>;
}
