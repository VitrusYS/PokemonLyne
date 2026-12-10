import {useEffect,useRef,useState} from 'react';
import {isEliteFour,leagueHidden,ivTone,levelCapFor,natureTitle,natureTone,areas,areaFor,claimKey,familyFor,fields,gen,keyOf,nextTrainer,rosterFor,rosterMon,slotsByRate,speciesFor,statLabels,trainers} from './catalog';
import {computeStats} from './stats';
import {deathLocation,fightReplays,wildDeathReplays} from './fightReplay';
import {hasOpenEncounters,methodAccess} from './access';
import {useConfirm} from './profile-pages';
import {MatchupPanel,useMatchups} from './matchup-panel';
import {Heading,ItemArt,Sprite,Tags,TrainerArt,pathFor,colorStyle} from './shared';
import {pokemon} from './engine';
import {TimelineView} from './timeline/TimelineView';
import {recall,remember} from './trail';
import {TYPE_COLORS} from './typeColors';
import movePP from './data/move-pp.json';

/** Type colours for a Pokémon's box: --t1 and --t2 (same as --t1 for a single type). */
export function typeBackground(species) {
  const types=speciesFor(species)?.types||[];
  if(!types.length)return undefined;
  const tint=t=>`color-mix(in srgb, ${TYPE_COLORS[t]||TYPE_COLORS.Normal} 72%, #1b211d)`;
  return {'--t1':tint(types[0]),'--t2':tint(types[1]||types[0])};
}
export function TrainerTile({trainer,label,state,deaths=[]}) {
  // With deaths, the tile opens the fight on the turn the first one died.
  const team=rosterFor(trainer);
  return <a href={pathFor('trainer',trainer.id,deaths[0]&&'death-'+deaths[0].monId)} className="tile trainer-tile" data-tone={state} aria-current={state==='current'?'step':undefined}>
    <header><span className="muted">{label || trainer.location}</span><strong>{trainer.name}</strong></header>
    <div className="trainer-tile-body">
      <span className="tile-box trainer-box"><TrainerArt name={trainer.name}/></span>
      {/* Always six slots, filled left to right, top to bottom. */}
      <span className="team-slots">{Array.from({length:6},(_,i)=><span className={'tile-box'+(team[i]?' typed':'')} key={i} data-empty={!team[i]||undefined} style={team[i]?typeBackground(team[i].species.trim()):undefined} title={team[i]?team[i].species.trim()+' · '+(speciesFor(team[i].species.trim())?.types||[]).join(' / '):undefined}>{team[i]&&<Sprite name={team[i].species.trim()} size={36}/>}</span>)}</span>
    </div>
    {deaths.length>0&&<DeathMarks deaths={deaths}/>}
  </a>;
}
function DeathMarks({deaths}) {
  return <span className="death-marks">{deaths.map(d=><span key={d.monId} title={`${d.nickname||d.species} died${d.killer?` to ${d.killer.species}${d.killer.move?' ('+d.killer.move+')':''}`:''}`}>
    <Sprite name={d.species}/></span>)}</span>;
}
export function isDupe(run,name) {
  return [...run.party,...run.box,...Object.values(run.claims).filter(v=>v.outcome==='Caught')].some(mon=>familyFor(mon.species)===familyFor(name));
}
const trainerOrder=trainers.map(t=>t.id);
const accessOf=(method,run)=>methodAccess(method.id,run,trainerOrder);
const LockIcon=()=><svg viewBox="0 0 11 12" aria-hidden="true"><path d="M3 5V3.5a2.5 2.5 0 0 1 5 0V5" fill="none" stroke="currentColor" strokeWidth="1.5"/><rect x="1" y="5" width="9" height="7" rx="1.5" fill="currentColor"/></svg>;
function EncounterSprites({area,run,limit}) {
  const species=[...new Set(area.methods.filter(m=>accessOf(m,run).open).flatMap(method=>slotsByRate(method).map(([name])=>name)).concat(area.specials.map(s=>s.species)))];
  return <span className="sprite-list">{species.slice(0,limit).map(name=><span className={isDupe(run,name)?'dupe':''} key={name}><Sprite name={name}/></span>)}</span>;
}
function Stats({run}) {
  const [stat,setStat]=useState(0), [paused,pause]=useState(false);
  const s=computeStats([{status:'active',run}]);
  const data=[['Trainer wins',s.wins],['Pokémon caught',s.caught],
    ...(s.koLeaders[0]?[[`KOs · ${s.koLeaders[0].label}`,s.koLeaders[0].count]]:[]),
    ...(s.moves[0]?[[`Uses · ${s.moves[0].label}`,s.moves[0].count]]:[]),
    ...(s.deaths?[['Deaths',s.deaths]]:[]),
    ['Missed encounters',s.failed]];
  useEffect(()=>{if(paused || matchMedia('(prefers-reduced-motion: reduce)').matches)return;const id=setInterval(()=>setStat(i=>(i+1)%data.length),5500);return()=>clearInterval(id);},[paused,data.length]);
  return <section className="panel stat-panel"><header><a href={pathFor('stats')}><h2>Run Stats</h2></a>
      <button className="minimal" onClick={()=>pause(v=>!v)} aria-pressed={paused}>{paused?'Resume':'Pause'}</button></header>
    <a className="stat-value" href={pathFor('stats')} key={stat}><strong>{data[stat][1]}</strong><span>{data[stat][0]}</span></a></section>;
}
function BestPicks({trainer,run}) {
  const data=useMatchups(trainer,run,false);
  const best=data?.ranked.filter(r=>r.wins>0).slice(0,2);
  return best?.length?<a className="best-picks" href={pathFor('trainer',trainer.id)}>Best picks: {best.map(r=>`${r.mon.nickname||r.mon.species} (${r.wins}/${data.foes.length})`).join(', ')}</a>:null;
}
export function Overview({run,change}) {
  const next=nextTrainer(run);
  const last=trainers.find(t=>t.id===Object.entries(run.wins).sort((a,b)=>b[1]-a[1])[0]?.[0]);
  const cap=levelCapFor(run);
  const available=areas.filter(a=>run.visited[claimKey(a)] && !run.claims[claimKey(a)] && hasOpenEncounters(a,run,trainerOrder));
  return <><div className="overview">
    <div className="stack"><div className="trainer-pair">
      {last?<TrainerTile trainer={last} label="Last fought" state="won"/>:<div className="tile empty-tile"><span className="muted">Last fought</span><strong>No wins yet</strong></div>}
      {next?<div className="stack upcoming"><TrainerTile trainer={next} label="Upcoming" state="current"/><BestPicks trainer={next} run={run}/>{cap&&<span className="level-cap">Level cap {cap.cap}</span>}</div>:<div className="tile empty-tile"><strong>Run complete</strong></div>}
    </div>
    <a href={pathFor('team')} className="panel team-overview"><header><h2>Team &amp; Box</h2><span className="muted">{run.party.length}/6</span></header>
      <div className="party-cards">{run.party.length?run.party.map((mon,i)=><div className="party-card" key={i} data-fainted={mon.dead||undefined}>
        <Sprite name={mon.species}/><div><strong>{mon.species}</strong><small>Lv. {mon.level} · {mon.ability}</small>
          <div className="iv-mini">{fields.map((s,i)=><span key={s} data-nature={natureTone(mon.nature,s)} title={natureTitle(mon.nature,s)}>{statLabels[i]} <b data-iv={ivTone(mon.ivs?.[s]??31)}>{mon.ivs?.[s]??31}</b></span>)}</div></div>
      </div>):<span className="muted">Add your team</span>}</div>
    </a></div>
    <aside className="stack"><section className="panel"><header><a href={pathFor('routes')}><h2>Available Encounters</h2></a></header>
      <div className="encounter-scroll">{available.length?available.map(area=><a key={area.id} href={pathFor('route',area.id)}><strong>{area.name}</strong><EncounterSprites area={area} run={run} limit={8}/></a>):<a href={pathFor('routes')} className="muted">Browse routes</a>}</div>
    </section><Stats run={run}/></aside></div><LeagueAsk run={run} change={change}/><Timeline run={run} change={change} compact/></>;
}
/** Areas with wild encounters but no trainers in the progression (e.g. Route 101). */
const encounterOnlyAreas=areas.filter(a=>(a.methods.length||a.specials.length)&&!trainers.some(t=>areaFor(t.location)?.id===a.id));
/** Inserts encounter-only areas, in route order, between the trainers whose areas surround them. */
export function withEncounterAreas(list) {
  const out=[], placed=new Set(), start=trainers.indexOf(list[0]);
  let floor=start>0?areaFor(trainers[start-1].location)?.order??-1:-1;
  for(const trainer of list){
    const order=areaFor(trainer.location)?.order;
    if(order!==undefined){
      for(const area of encounterOnlyAreas)
        if(!placed.has(area.id)&&area.order>floor&&area.order<order){placed.add(area.id);out.push({area});}
      floor=Math.max(floor,order);
    }
    out.push({trainer});
  }
  return out;
}
// Symbols for the ways to meet Pokémon, shown at the right of each coloured box.
const METHOD_ICONS={
  walk:<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 14.5c0-3 .6-6 2-9M5.5 14.5c0-2.5 1-6.5 3-11M9 14.5c.3-2.5 1.5-5 4-7.5M12 14.5c.4-1.5 1.2-3 2.5-4M1 14.5h14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>,
  fish:<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 14.5 12.5 2.5M12.5 2.5v8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/><path d="M12.5 10.5v1.6a1.6 1.6 0 1 1-3.2 0" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/><circle cx="4" cy="11.8" r="1.3" fill="currentColor"/></svg>,
  surf:<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1 7c2 0 2-2 3.5-2S6 7 8 7s2-2 3.5-2S13 7 15 7M1 12c2 0 2-2 3.5-2S6 12 8 12s2-2 3.5-2S13 12 15 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg>,
  special:<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m8 1.5 1.9 4 4.4.5-3.3 3 .9 4.4L8 11.2l-3.9 2.2.9-4.4-3.3-3 4.4-.5z" fill="currentColor"/></svg>,
};
// Ways to meet Pokémon in an area, each with its own colour on the timeline.
const ENCOUNTER_GROUPS=[['walk','Walking (grass, caves, rocks)',['land','rock-smash']],['fish','Fishing',['fishing']],['surf','Surfing',['surf']]];
export {METHOD_ICONS};
export function encounterGroups(area,run) {
  const groups=ENCOUNTER_GROUPS.map(([id,title,methods])=>{
    const list=area.methods.filter(m=>methods.includes(m.id));
    if(!list.length)return null;
    // Pokémon you can't reach yet (e.g. Surf before Norman) are still shown, just faded.
    const open=list.filter(m=>accessOf(m,run).open), after=list.map(m=>accessOf(m,run)).find(a=>!a.open)?.after;
    return {id,title:open.length?title:`${title} · after ${after}`,locked:!open.length,species:[...new Set(list.flatMap(m=>slotsByRate(m).map(([name])=>name)))]};
  }).filter(Boolean);
  if(area.specials.length)groups.push({id:'special',title:'Special encounters',species:[...new Set(area.specials.map(s=>s.species))]});
  return groups;
}
export function EncounterNode({area,run,claim,deaths,muted,named=false}) {
  const href=pathFor('route',area.id);
  if(claim?.species)return <a className="tile encounter-node encounter-done" href={href} data-muted={muted||undefined} data-tone={claim.outcome==='Failed'?'failed':'won'}>
    <span className="encounter-name"><small className="muted">{claim.outcome==='Failed'?'Failed':'Caught'}{named?' · '+area.name:''}</small><strong>{claim.nickname||claim.species}</strong>{claim.nickname&&<small className="muted">{claim.species}</small>}</span>
    <span className="tile-box encounter-box"><Sprite name={claim.species} battle size={96}/></span>
    {deaths.length>0&&<DeathMarks deaths={deaths}/>}
  </a>;
  const groups=encounterGroups(area,run), total=groups.reduce((n,g)=>n+g.species.length,0);
  // Icons as large as the card allows: one row per way of meeting Pokémon, wrapping when long.
  const rows=groups.reduce((n,g)=>n+Math.max(1,Math.ceil(g.species.length*40/372)),0);
  const icon=Math.max(22,Math.min(40,Math.floor((128-(groups.length-1)*5)/Math.max(1,rows))-6));
  return <a className="tile encounter-node encounter-open" href={href} data-muted={muted||undefined} data-tone={claim?.outcome==='Failed'?'failed':'open'}>
    <strong>{named?area.name:claim?.outcome==='Failed'?'Failed':'Encounter'}</strong>
    <span className="encounter-groups">{groups.map(g=><span key={g.id} className="encounter-group" data-kind={g.id} data-locked={g.locked||undefined} title={g.title}>
      {g.species.map(name=><span className={isDupe(run,name)?'dupe':''} key={name}><Sprite name={name} size={icon}/></span>)}
      <span className="method-icon">{METHOD_ICONS[g.id]}</span>
    </span>)}</span>
    {deaths.length>0&&<DeathMarks deaths={deaths}/>}
  </a>;
}
/** Elite Four in singles or doubles for this attempt; changeable any time. */
export function LeagueChoice({run,change}) {
  const set=league=>change(r=>({...r,league}),'Elite Four: '+league);
  return <span className="segmented league-choice" role="group" aria-label="Elite Four battles">
    <span className="muted">Elite Four</span>
    {['singles','doubles'].map(v=><button key={v} aria-pressed={run.league===v} onClick={()=>set(v)}>{v==='singles'?'Singles':'Doubles'}</button>)}
  </span>;
}
/** Asked once you reach the League and haven't chosen yet. */
function LeagueAsk({run,change}) {
  const next=nextTrainer(run);
  if(run.league||!next||!isEliteFour(next))return null;
  return <div className="notice league-ask" role="status"><span>You've reached the Pokémon League. Will you fight the Elite Four in singles or doubles? Their teams differ.</span><LeagueChoice run={run} change={change}/></div>;
}
export function Timeline({run,change,compact=false}) {
  if(!compact)return <section className="timeline" aria-label="Timelyne"><header className="row"><h2>Timelyne</h2><span className="muted">Drag to move · mouse wheel to zoom · click the line above to jump</span>{change&&<LeagueChoice run={run} change={change}/>}</header><LeagueAsk run={run} change={change}/><TimelineView run={run}/></section>;
  return <CompactTimeline run={run}/>;
}
function CompactTimeline({run}) {
  const compact=true;
  const next=nextTrainer(run), nextIndex=trainers.indexOf(next);
  const scroll=useRef(null);
  const cursor=nextIndex<0?trainers.length:nextIndex;
  const shown=(compact?trainers.slice(Math.max(0,cursor-2),cursor+5).filter(t=>!t.optional):trainers).filter(t=>!leagueHidden(t,run));
  const seen=new Set();
  const deaths=Object.values(run.deaths??{}).filter(d=>!d.illegal);
  const lost=new Set((run.events??[]).filter(e=>e.kind==='fight'&&e.result==='lost').map(e=>e.trainerId));
  const [away,setAway]=useState(0);
  const centerCurrent=(smooth=false)=>{
    const track=scroll.current, card=track?.querySelector('[aria-current="step"]');
    if(!card)return;
    const bounds=card.getBoundingClientRect(), viewport=track.getBoundingClientRect();
    track.scrollTo({left:track.scrollLeft+bounds.left-viewport.left+(bounds.width-viewport.width)/2,behavior:smooth?'smooth':'auto'});
  };
  useEffect(()=>{
    const track=scroll.current;
    if(!track)return;
    // Coming back restores where you scrolled to; otherwise centre on the current trainer.
    const saved=recall('timeline-row');
    if(saved!==undefined)track.scrollLeft=saved;else centerCurrent();
    let timer;
    const onScroll=()=>{
      const card=track.querySelector('[aria-current="step"]');
      if(card){const b=card.getBoundingClientRect(),v=track.getBoundingClientRect();setAway(b.right<v.left?-1:b.left>v.right?1:0);}
      clearTimeout(timer);timer=setTimeout(()=>remember('timeline-row',track.scrollLeft),150);
    };
    onScroll();
    track.addEventListener('scroll',onScroll,{passive:true});
    return()=>{track.removeEventListener('scroll',onScroll);clearTimeout(timer);};
  },[next?.id]);
  return <section className="timeline" aria-label="Timelyne"><header className="row"><h2>Timelyne</h2>
    <span className="row">{away!==0&&next&&<button className="timeline-current-cue" onClick={()=>centerCurrent(true)}>{away<0?'← ':''}Back to {next.name}{away>0?' →':''}</button>}
    <a className="button" href={pathFor('timeline')}>Open Timelyne</a></span></header>
    {<div ref={scroll} className={'timeline-scroll'+(next?' timeline-centered':'')} tabIndex={0} aria-label="Scroll through trainer progression">{withEncounterAreas(shown).map((item,i,list)=>{
      if(item.area){
        const area=item.area, claim=run.claims[claimKey(area)], here=deaths.filter(d=>!d.trainerId&&d.areaKey===claimKey(area));
        return <div className="event-group route-start" key={'area-'+area.id}><small>{area.name}</small><div className="event-row">
          <EncounterNode area={area} run={run} claim={claim} deaths={here} muted={!claim&&!run.visited[claimKey(area)]}/></div></div>;
      }
      const trainer=item.trainer, prev=list.slice(0,i).reverse().find(x=>x.trainer)?.trainer;
      const starts=prev?.location!==trainer.location||!!list[i-1]?.area;
      const area=areaFor(trainer.location), claim=area && run.claims[claimKey(area)];
      const encounter=area && starts && !seen.has(area.id) && (area.methods.length || area.specials.length) && (run.visited[claimKey(area)] || claim);
      if(encounter) seen.add(area.id);
      return <div className={'event-group'+(starts?' route-start':'')+(trainer.optional?' optional':'')} key={trainer.id}>
        <small>{starts?trainer.location:'\u00a0'}</small><div className="event-row">
          {encounter?<EncounterNode area={area} run={run} claim={claim} deaths={deaths.filter(d=>!d.trainerId&&d.areaKey===claimKey(area))}/>:null}
          <TrainerTile trainer={trainer} deaths={deaths.filter(d=>d.trainerId===trainer.id)}
            label={trainer.optional?'Optional':run.wins[trainer.id]?'Won':lost.has(trainer.id)?'Lost':undefined}
            state={trainer===next&&!lost.has(trainer.id)?'current':run.wins[trainer.id]?'won':lost.has(trainer.id)?'lost':'future'}/>
        </div>
      </div>;
    })}</div>}
  </section>;
}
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
function FightHistory({run,trainer,focus,openTurn}) {
  const replays=fightReplays(run,trainer.id);
  if(!replays.length)return null;
  return <section className="fight-history"><ReplayList replays={replays} focus={focus} openTurn={openTurn} foeName={()=>trainer.name} result={r=>r.fight.result}
    label={({fight:f})=>`${f.result==='won'?'Won':'Lost'} · ${fightDate(f.at)}${f.turns?` · ${plural(f.turns,'turn')}`:''}${f.deaths!==undefined?` · ${f.deaths?plural(f.deaths,'death'):'no deaths'}`:''}`}/></section>;
}
/** Wild battles on this route where one of your Pokémon died. */
function WildDeaths({run,area,focus,openTurn}) {
  const replays=wildDeathReplays(run,claimKey(area));
  if(!replays.length)return null;
  const wildName=r=>r.foe?'Wild '+r.foe:'Wild Pokémon';
  return <section className="panel fight-history"><header><h2>Deaths in wild battles</h2></header>
    <ReplayList replays={replays} focus={focus} openTurn={openTurn} foeName={wildName} result={()=>'lost'}
      label={r=>`${wildName(r)} · ${fightDate(r.at)} · ${r.deaths.map(d=>d.nickname||d.species).join(', ')}`}/></section>;
}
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
