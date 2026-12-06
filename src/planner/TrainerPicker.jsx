import {useMemo,useState} from 'react';
import {rosterFor,trainers} from '../catalog';
import {upcomingTrainers} from '../lyne';
import {Sprite,TrainerArt} from '../shared';

/** Trainers in the order you meet them: next fight first, beaten ones at the end. */
export function TrainerPicker({run,open,onPick,onClose}) {
  const [query,setQuery]=useState('');
  const ordered=useMemo(()=>upcomingTrainers(run,trainers.filter(t=>rosterFor(t).length)),[run.cursor,run.wins]);
  const q=query.trim().toLowerCase();
  const list=(q?ordered.filter(t=>(t.name+' '+(t.location||'')).toLowerCase().includes(q)):ordered).slice(0,60);
  return <aside className="trainer-picker" data-open={open||undefined} aria-hidden={!open} inert={!open||undefined}>
    <header><h2>New start node</h2><button className="minimal" aria-label="Close" onClick={onClose}>✕</button></header>
    <input type="search" placeholder="Search trainer or place" value={query} onChange={e=>setQuery(e.target.value)} autoFocus={open}/>
    <ol>
      {list.map((t,i)=><li key={t.id}><button onClick={()=>onPick(t)}>
        <span className="picker-art"><TrainerArt name={t.name}/></span>
        <span className="picker-name"><b>{t.name}</b><span className="muted">{t.location}{!q&&i===0&&!run.wins?.[t.id]?' · Next':''}{run.wins?.[t.id]?' · Beaten':''}</span></span>
        <span className="sprite-list">{rosterFor(t).map((m,j)=><Sprite key={j} name={m.species.trim()} size={26}/>)}</span>
      </button></li>)}
    </ol>
  </aside>;
}
