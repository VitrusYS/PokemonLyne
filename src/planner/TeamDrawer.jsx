import {MonChip,verdict,MarkerLegend} from './sheets';

/**
 * Your Pokémon for the selected turn: the team in that turn and the lyne's box, each marked
 * against the enemy Pokémon in that turn. Slides down from the top of the canvas.
 */
export function TeamDrawer({open,setOpen,lyne,battle,isStart,readOnly,onActive,onAdd,onRemove,onGameTeam}) {
  const foe=battle?.foes[battle.opponent];
  const box=(lyne?.start.battle.box||[]).filter(m=>!battle?.team.some(t=>t.id===m.id));
  return <section className="team-drawer" data-open={open||undefined} aria-label="Your Pokémon">
    <div className="team-drawer-slide"><div><div className="team-drawer-body" inert={!open||undefined}>
      {!lyne ? <p className="muted">Select a start node or turn to see its team.</p> : <>
        <header><b>Your Pokémon</b><span className="muted">{isStart?'Start of '+lyne.name:'This turn of '+lyne.name}{foe?' · markers against '+(foe.nickname||foe.species):''}</span>
          <MarkerLegend/>{!readOnly && <button onClick={onGameTeam} title="Replace this lyne's team and box with the game's current ones">Use game team</button>}</header>
        <div className="team-drawer-rows">
          <div className="team-row" role="list" aria-label="Team">{battle.team.map((m,i)=><MonChip key={m.id||i} mon={m} v={verdict(battle,m,foe)} active={i===battle.active} label={'Send out '+(m.nickname||m.species)}
            onClick={()=>!readOnly&&onActive(i)}>{isStart&&!readOnly&&battle.team.length>1&&<button className="minimal chip-x" aria-label={'Move '+m.species+' to the box'} onClick={()=>onRemove(i)}>↓</button>}</MonChip>)}</div>
          {box.length>0 && <div className="box-row" role="list" aria-label="Box">{box.map((m,i)=><MonChip compact key={m.id||i} mon={m} v={verdict(battle,m,foe)} label={'Add '+m.species+' to the team'}
            onClick={()=>!readOnly&&isStart&&onAdd(m)}/>)}</div>}
          {box.length>0 && !isStart && <p className="muted hint">Team changes happen on the start node.</p>}
        </div>
      </>}
    </div></div></div>
    <button className="team-drawer-handle" aria-expanded={open} onClick={()=>setOpen(!open)}>Your Pokémon {open?'▴':'▾'}</button>
  </section>;
}
