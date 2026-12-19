import {useEffect,useRef,useState} from 'react';
import {claimKey} from './catalog';
import {deathLocation,fightReplays,wildDeathReplays} from './fightReplay';
import {Sprite} from './shared';

// Recorded fights as turn lists: trainer fights on trainer pages, wild deaths on route pages.
const fightDate=at=>new Date(at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
const sideName=m=>m?(m.nickname&&m.nickname!==m.species?`${m.nickname} (${m.species})`:m.species):'—';
function ReplaySide({mon}) {
  if(!mon)return <td>—</td>;
  return <td><span className="replay-mon"><Sprite name={mon.species}/><span>{sideName(mon)}</span>
    <span className="replay-hp" data-low={mon.hp<=25||undefined} data-out={mon.hp<=0||undefined}><span style={{width:mon.hp+'%'}}/></span><small>{mon.hp}%</small></span></td>;
}
const plural=(n,word)=>`${n} ${word}${n>1?'s':''}`;
/** Recorded fights as chips; one opens as a turn list. `focus` = "death-<monId>" opens that death's turn. */
function ReplayList({replays,focus,openTurn,label,result,foeName}) {
  const target=focus?.startsWith('death-')?deathLocation(replays,focus.slice(6)):undefined;
  const [open,setOpen]=useState(target?target.fight:-1);
  const table=useRef(null);
  useEffect(()=>{if(target)setOpen(target.fight);},[focus]);
  useEffect(()=>{
    if(!target||open!==target.fight)return;
    table.current?.querySelector('[data-focus]')?.scrollIntoView({block:'center'});
  },[open,focus]);
  if(!replays.length)return null;
  const replay=replays[open];
  return <>
    <div className="fight-record">{replays.map(r=><button type="button" key={r.index} data-result={result(r)} aria-pressed={open===r.index} onClick={()=>setOpen(open===r.index?-1:r.index)}>{label(r)}</button>)}</div>
    {replay&&<div className="panel replay" ref={table}>{replay.turns.length?<table className="replay-table"><thead><tr><th>Turn</th><th>You</th><th>{foeName(replay)}</th><th>What happened</th><th></th></tr></thead><tbody>
      {replay.turns.map(row=>{
        const focused=target&&open===target.fight&&row.deaths.some(d=>'death-'+d.monId===focus);
        return <tr key={row.node.id} data-death={row.deaths.length||undefined} data-focus={focused||undefined}>
          <th scope="row">{row.turn?row.turn:'Start'}</th><ReplaySide mon={row.player}/><ReplaySide mon={row.foe}/>
          <td><ul className="replay-events">{row.events.map((e,i)=><li key={i}>{e}</li>)}
            {row.deaths.map(d=><li key={d.monId} className="replay-death">{d.nickname||d.species} fainted{d.killer?` · ${d.killer.species}${d.killer.move?' ('+d.killer.move+')':''}`:''}</li>)}</ul></td>
          <td><button type="button" className="minimal" onClick={()=>openTurn(row.node)}>Calculator</button></td></tr>;
      })}</tbody></table>:<p className="muted">No turns were recorded for this fight{replay.deaths.length?` · ${replay.deaths.map(d=>`${d.nickname||d.species} fainted${d.killer?' to '+d.killer.species+(d.killer.move?' ('+d.killer.move+')':''):''}`).join(', ')}`:''}.</p>}</div>}
  </>;
}
/** The trainer's recorded fights. */
export function FightHistory({run,trainer,focus,openTurn}) {
  const replays=fightReplays(run,trainer.id);
  if(!replays.length)return null;
  return <section className="fight-history"><ReplayList replays={replays} focus={focus} openTurn={openTurn} foeName={()=>trainer.name} result={r=>r.fight.result}
    label={({fight:f})=>`${f.result==='won'?'Won':'Lost'} · ${fightDate(f.at)}${f.turns?` · ${plural(f.turns,'turn')}`:''}${f.deaths!==undefined?` · ${f.deaths?plural(f.deaths,'death'):'no deaths'}`:''}`}/></section>;
}
/** Wild battles on this route where one of your Pokémon died. */
export function WildDeaths({run,area,focus,openTurn}) {
  const replays=wildDeathReplays(run,claimKey(area));
  if(!replays.length)return null;
  const wildName=r=>r.foe?'Wild '+r.foe:'Wild Pokémon';
  return <section className="panel fight-history"><header><h2>Deaths in wild battles</h2></header>
    <ReplayList replays={replays} focus={focus} openTurn={openTurn} foeName={wildName} result={()=>'lost'}
      label={r=>`${wildName(r)} · ${fightDate(r.at)} · ${r.deaths.map(d=>d.nickname||d.species).join(', ')}`}/></section>;
}
