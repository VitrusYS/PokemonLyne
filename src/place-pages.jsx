import {useState} from 'react';
import {areas,areaFor,claimKey,fields,gen,keyOf,rosterFor,rosterMon,slotsByRate,speciesFor,statLabels,trainers} from './catalog';
import {useConfirm} from './profile-pages';
import {MatchupPanel} from './matchup-panel';
import {Heading,ItemArt,Sprite,Tags,TrainerArt,pathFor,colorStyle} from './shared';
import {pokemon} from './engine';
import {FightHistory,WildDeaths} from './replays';
import {LockIcon,TrainerTile,accessOf,isDupe} from './run-pages';
import movePP from './data/move-pp.json';

// Trainer pages, route pages and the route index.
export function TrainerPage({trainer,run,change,openCalculator,focus,openTurn}) {
  const index=trainers.indexOf(trainer);
  const team=rosterFor(trainer);
  const [selected,select]=useState(0);
  const mon=team[selected] && rosterMon(team[selected]);
  let stats;
  try {if(mon) stats=pokemon(mon,'rnb').rawStats;} catch {}
  const [confirm,dialog]=useConfirm();
  function markWon() {
    change(r=>({...r,cursor:Math.max(r.cursor,index+1),wins:{...r.wins,[trainer.id]:Date.now()}}),`${trainer.name} marked as won`);
  }
  async function undoWin() {
    if(await confirm(`Mark ${trainer.name} as not beaten? The recorded fight stays in your history.`,'Undo win'))
      change(r=>{const {[trainer.id]:_,...wins}=r.wins;return {...r,wins,cursor:Math.min(r.cursor,index)};},`${trainer.name} marked as not beaten`);
  }
  return <><Heading title={trainer.name}><button disabled={!team.length} onClick={()=>openCalculator(trainer)}>Load in calculator</button></Heading>
    <div className="row section-gap"><div className="row"><TrainerArt name={trainer.name}/>{areaFor(trainer.location)?<a href={pathFor('route',areaFor(trainer.location).id)}>{trainer.location}</a>:trainer.location}</div>
      <div className="row">{run.wins[trainer.id]?<button onClick={undoWin}>Undo win</button>:<button onClick={markWon}>Mark won</button>}
        <button onClick={()=>change(r=>({...r,cursor:Math.max(r.cursor,index+1)}),`Skipped ${trainer.name}`)}>Skip trainer</button>
        <button onClick={()=>change(r=>({...r,cursor:index}),`${trainer.name} is next`)}>Set as next</button></div></div>
    <FightHistory run={run} trainer={trainer} focus={focus} openTurn={openTurn}/>
    {dialog}
    <div className="team-tabs">{team.map((m,i)=><button key={i} onClick={()=>select(i)} aria-pressed={selected===i}><Sprite name={m.species.trim()}/>{m.species.trim()}<ItemArt name={m.item}/></button>)}</div>
    {mon&&<section className="panel set-details"><header><div className="row"><Sprite name={mon.species} battle/><div><h2>{mon.species}</h2><span>Lv. {mon.level}</span></div></div>
      <Tags items={speciesFor(mon.species)?.types||[]}/></header><div className="trainer-data">
      <div>{mon.moves.filter(Boolean).map(name=>{const m=gen.moves.get(keyOf(name));return <div className="move-result" style={colorStyle(m?.type)} key={name}>{name}<span>{m?.type} · {movePP[keyOf(name)]??'—'} PP</span></div>;})}</div>
      <div><dl className="set-properties"><div><dt>Ability</dt><dd>{mon.ability}</dd></div><div><dt>Nature</dt><dd>{mon.nature}</dd></div><div><dt>Item</dt><dd><ItemArt name={mon.item}/>{mon.item||'—'}</dd></div></dl>
      <table className="stat-table"><thead><tr><th></th>{statLabels.map(s=><th key={s}>{s}</th>)}</tr></thead><tbody><tr><th>Stat</th>{fields.map(s=>{
        const nature=gen.natures.get(keyOf(mon.nature)),tone=nature?.plus!==nature?.minus&&(nature?.plus===s?'up':nature?.minus===s?'down':undefined);
        return <td key={s} data-nature={tone}>{stats?.[s]??'—'}</td>;
      })}</tr><tr><th>IV</th>{fields.map(s=><td key={s}>{mon.ivs[s]}</td>)}</tr></tbody></table></div></div></section>}
    <MatchupPanel trainer={trainer} run={run}/>
    <nav className="row page-links">{trainers[index-1]&&<a href={pathFor('trainer',trainers[index-1].id)}>← {trainers[index-1].name}</a>}{trainers[index+1]&&<a href={pathFor('trainer',trainers[index+1].id)}>{trainers[index+1].name} →</a>}</nav></>;
}
function levelRange(method) {
  const lo=Math.min(...method.slots.map(s=>s.minLevel??Infinity)), hi=Math.max(...method.slots.map(s=>s.maxLevel??-Infinity));
  return Number.isFinite(lo)&&Number.isFinite(hi)?(lo===hi?`Lv. ${lo}`:`Lv. ${lo}–${hi}`):'';
}
export function RoutePage({area,run,change,focus,openTurn}) {
  const claimId=claimKey(area), claim=run.claims[claimId], areaIndex=areas.indexOf(area);
  const routeTrainers=trainers.filter(t=>keyOf(t.location)===keyOf(area.name));
  const [selected,setSelected]=useState('');
  const [confirm,dialog]=useConfirm();
  const apply=outcome=>change(r=>({...r,visited:{...r.visited,[claimId]:true},claims:{...r.claims,[claimId]:{outcome,species:selected,date:Date.now()}}}),`${area.name}: ${selected} ${outcome==='Caught'?'caught':'failed'}`);
  async function undoEncounter() {
    if(await confirm(`Remove the encounter on ${area.name}? The area becomes available again.`,'Remove encounter',true))
      change(r=>{const claims={...r.claims};delete claims[claimId];return {...r,claims};},`${area.name} encounter removed`);
  }
  return <><Heading title={area.name}><button aria-pressed={Boolean(run.visited[claimId])} onClick={()=>change(r=>({...r,visited:{...r.visited,[claimId]:!r.visited[claimId]}}))}>{run.visited[claimId]?'Visited':'Mark visited'}</button></Heading>
    <div className="route-grid"><div className="stack">
      <section className="panel"><header><h2>Encounters</h2></header>
        {claim&&<div className="claim-result" data-outcome={claim.outcome}>{claim.species&&<Sprite name={claim.species}/>}<div>
          <strong>{claim.outcome==='Caught'?'Caught':'Failed'} · {claim.nickname?`${claim.nickname} (${claim.species})`:claim.species||'—'}</strong>
          <small className="muted">{claim.reason?claim.reason+' · ':''}{claim.automatic?'recorded from the game · ':''}{claim.date?new Date(claim.date).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}):''}</small></div></div>}
        {area.methods.map(method=>{const access=accessOf(method,run);return <div className="method" key={method.id}><div className="row"><h3>{method.name} <small className="muted">{levelRange(method)}</small></h3>
          {!access.open&&<span className="method-lock" title={`${method.name} opens after you beat ${access.after}`}><LockIcon/>After {access.after}</span>}
          {!access.open&&<button onClick={()=>change(r=>({...r,enabledMethods:{...r.enabledMethods,[method.id]:true}}),`${method.name} unlocked`)}>Unlock now</button>}
          {access.open&&access.how==='manual'&&<button className="minimal" onClick={()=>change(r=>({...r,enabledMethods:{...r.enabledMethods,[method.id]:false}}),`${method.name} locked`)}>Lock again</button>}</div>
          <div className="encounter-line" data-locked={!access.open||undefined}>{slotsByRate(method).map(([name,rate])=><button type="button" className={isDupe(run,name)?'dupe':''} aria-pressed={selected===name} aria-label={name+' · '+rate+'%'} key={name} onClick={()=>setSelected(name)}>
            <Sprite name={name}/><small>{rate}%</small>
          </button>)}</div></div>;})}
        {area.specials.length>0&&<div className="encounter-line">{area.specials.map((s,i)=><button key={i} aria-pressed={selected===s.species} onClick={()=>setSelected(s.species)}><Sprite name={s.species}/><small>{s.kind}</small></button>)}</div>}
        {claim?<div className="row"><button onClick={undoEncounter}>Undo encounter</button></div>:
          selected&&<div className="row"><strong>{selected}</strong>{isDupe(run,selected)&&<span className="warning-text">Duplicate family</span>}<button onClick={()=>apply('Caught')}>Caught</button><button onClick={()=>apply('Failed')}>Failed</button></div>}
        {dialog}
      </section>
      <WildDeaths run={run} area={area} focus={focus} openTurn={openTurn}/>
      {area.items.length>0&&<section className="panel"><header><h2>Items</h2></header><ul className="route-items">{area.items.map(item=><li key={item.id}><label data-collected={run.collected[item.id]||undefined}>
        <input type="checkbox" checked={!!run.collected[item.id]} onChange={e=>{const checked=e.target.checked;change(r=>({...r,collected:{...r.collected,[item.id]:checked}}));}}/>
        <ItemArt name={item.name}/><strong>{item.name}</strong><small>{item.hint}</small></label></li>)}</ul></section>}
    </div><section className="panel stack"><h2>Trainers</h2>{routeTrainers.map(t=>{
      const lost=(run.events??[]).some(e=>e.kind==='fight'&&e.result==='lost'&&e.trainerId===t.id);
      return <TrainerTile key={t.id} trainer={t} deaths={Object.values(run.deaths??{}).filter(d=>d.trainerId===t.id)}
        label={run.wins[t.id]?'Won':lost?'Lost':t.optional?'Optional':undefined} state={run.wins[t.id]?'won':lost?'lost':undefined}/>;})}
      {!routeTrainers.length&&<span className="muted">No trainers listed</span>}</section></div>
    <nav className="row page-links">{areas[areaIndex-1]&&<a href={pathFor('route',areas[areaIndex-1].id)}>← {areas[areaIndex-1].name}</a>}{areas[areaIndex+1]&&<a href={pathFor('route',areas[areaIndex+1].id)}>{areas[areaIndex+1].name} →</a>}</nav></>;
}
export function AreaIndex() {
  const [query,setQuery]=useState('');
  return <><Heading title="Routes"><input type="search" aria-label="Filter routes" placeholder="Search routes" value={query} onChange={e=>setQuery(e.target.value)}/></Heading>
    <div className="route-index">{areas.filter(a=>a.name.toLowerCase().includes(query.toLowerCase())).map(a=><a className="tile" key={a.id} href={pathFor('route',a.id)}>{a.name}</a>)}</div></>;
}
