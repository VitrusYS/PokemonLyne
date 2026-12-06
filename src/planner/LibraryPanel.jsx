import {useState} from 'react';
import {trainers} from '../catalog';
import {Sprite} from '../shared';

/** The profile's lynes, searchable by trainer or name, with loading into the current attempt. */
export function LibraryPanel({open,onClose,lynes,loaded,attempt,onShow,onToggle,recorded,onOpenRecorded}) {
  const [query,setQuery]=useState('');
  const q=query.trim().toLowerCase();
  const trainerName=l=>trainers.find(t=>t.id===l.trainerId)?.name||'';
  const match=l=>!q||(l.name+' '+trainerName(l)).toLowerCase().includes(q);
  const list=lynes.filter(match).sort((a,b)=>(loaded.has(b.id)-loaded.has(a.id))||b.updatedAt-a.updatedAt);
  return <aside className="trainer-picker library" data-open={open||undefined} aria-hidden={!open} inert={!open||undefined} aria-label="Lyne library">
    <header><h2>Library</h2><button className="minimal" aria-label="Close" onClick={onClose}>✕</button></header>
    <input type="search" placeholder="Search trainer or lyne" value={query} onChange={e=>setQuery(e.target.value)}/>
    <p className="muted library-help">Loaded lynes show up in attempt {attempt.number}: under the fight on the Live page and as its plan in the calculator.</p>
    <ol>
      {list.map(l=><li key={l.id} className="library-item" data-loaded={loaded.has(l.id)||undefined}>
        <button className="library-main" onClick={()=>onShow(l)} title="Show on the canvas">
          <span className="library-name"><b>{l.name}</b><span className="muted">{[trainerName(l)!==l.name&&trainerName(l),l.nodes.length+' turns',l.readOnly&&'recorded'].filter(Boolean).join(' · ')}</span></span>
          <span className="sprite-list">{l.start.battle.team.slice(0,6).map((m,i)=><Sprite key={i} name={m.species} size={22}/>)}</span>
        </button>
        {!l.readOnly && <button className={loaded.has(l.id)?'primary':''} aria-pressed={loaded.has(l.id)} onClick={()=>onToggle(l)}>{loaded.has(l.id)?'Loaded':'Load'}</button>}
      </li>)}
      {!list.length && <li className="muted">{q?'No lyne matches.':'No lynes yet.'}</li>}
    </ol>
    {recorded.length>0 && <><h3 className="library-sub">Recorded fights in attempt {attempt.number}</h3>
      <ol>{recorded.map(r=><li key={r.id} className="library-item">
        <span className="library-name"><b>{r.name}</b><span className="muted">{r.turns} turns</span></span>
        <button onClick={()=>onOpenRecorded(r)}>{r.open?'Show':'Open'}</button>
      </li>)}</ol></>}
  </aside>;
}
