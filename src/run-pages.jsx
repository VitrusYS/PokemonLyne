import {useEffect,useRef,useState} from 'react';
import {isEliteFour,leagueHidden,ivTone,levelCapFor,natureTitle,natureTone,areas,areaFor,claimKey,fields,nextTrainer,rosterFor,slotsByRate,speciesFor,statLabels,trainers} from './catalog';
import {computeStats} from './stats';
import {hasOpenEncounters,methodAccess} from './access';
import {useMatchups} from './matchup-panel';
import {Sprite,TrainerArt,pathFor} from './shared';
import {TimelineView} from './timeline/TimelineView';
import {recall,remember} from './trail';
import {isDupe} from './dupes';
import {TYPE_COLORS} from './typeColors';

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
export {isDupe};
const trainerOrder=trainers.map(t=>t.id);
export const accessOf=(method,run)=>methodAccess(method.id,run,trainerOrder);
export const LockIcon=()=><svg viewBox="0 0 11 12" aria-hidden="true"><path d="M3 5V3.5a2.5 2.5 0 0 1 5 0V5" fill="none" stroke="currentColor" strokeWidth="1.5"/><rect x="1" y="5" width="9" height="7" rx="1.5" fill="currentColor"/></svg>;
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
  dive:<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1 4c2 0 2-2 3.5-2S6 4 8 4s2-2 3.5-2S13 4 15 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/><path d="M8 7v7M5 11l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  special:<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m8 1.5 1.9 4 4.4.5-3.3 3 .9 4.4L8 11.2l-3.9 2.2.9-4.4-3.3-3 4.4-.5z" fill="currentColor"/></svg>,
};
// Ways to meet Pokémon in an area, each with its own colour on the timeline.
const ENCOUNTER_GROUPS=[['walk','Walking (grass, caves, rocks)',['land','rock-smash']],['fish','Fishing',['fishing']],['surf','Surfing',['surf']],['dive','Diving (underwater)',['underwater']]];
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
