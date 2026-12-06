import {useMemo, useState} from 'react';
import {areas, claimKey, trainers} from './catalog';
import {attemptsFor, computeStats} from './stats';
import {activeProfile, currentAttempt} from './workspace';
import {Heading} from './shared';

const areaNames = new Map(areas.map(a => [claimKey(a), a.name.match(/^Route \d+/)?.[0] || a.name]));
export const statNames = {
  area: key => areaNames.get(key),
  trainer: id => trainers.find(t => t.id === id)?.name,
};

function Ranking({title, items, empty = 'Nothing yet'}) {
  const max = Math.max(1, ...items.map(i => i.count));
  return (
    <section className="panel stack ranking">
      <h2>{title}</h2>
      {items.length ? (
        <ol>
          {items.map(item => (
            <li key={item.label}>
              <span>{item.label}</span>
              <span className="bar" style={{'--share': item.count / max}} aria-hidden="true"/>
              <b>{item.count}</b>
            </li>
          ))}
        </ol>
      ) : <span className="muted">{empty}</span>}
    </section>
  );
}

export function StatsPage({ws}) {
  const [scope, setScope] = useState('attempt');
  const profile = activeProfile(ws), attempt = currentAttempt(ws);
  const stats = useMemo(() => computeStats(attemptsFor(ws, scope), statNames), [ws, scope]);
  const scopes = [['attempt', `Attempt ${attempt.number}`], ['profile', profile.name], ['all', 'All profiles']];
  const facts = [
    scope !== 'attempt' && ['Attempts', stats.attempts],
    scope !== 'attempt' && ['Resets', stats.resets],
    scope !== 'attempt' && ['Wipes', stats.wipes],
    scope !== 'attempt' && ['Most wins in one attempt', stats.furthest],
    ['Trainer wins', stats.wins],
    ['Deaths', stats.deaths],
    ['KOs', stats.kos],
    ['Caught', stats.caught],
    ['Failed encounters', stats.failed],
  ].filter(Boolean);
  return <>
    <Heading title="Run Stats">
      <div className="segmented" role="group" aria-label="Stats for">
        {scopes.map(([key, label]) => <button key={key} aria-pressed={scope === key} onClick={() => setScope(key)}>{label}</button>)}
      </div>
    </Heading>
    <div className="fact-grid stats-facts">
      {facts.map(([label, value]) => <div className="panel" key={label}><strong>{value}</strong><h2>{label}</h2></div>)}
    </div>
    <div className="ranking-grid section-gap">
      <Ranking title="Deadliest opponents" items={stats.killers}/>
      <Ranking title="Where Pokémon died" items={stats.deathAreas}/>
      <Ranking title="Deadliest trainers" items={stats.deathTrainers}/>
      {scope !== 'attempt' && <Ranking title="Runs ended by" items={stats.runEnders} empty="No wipes"/>}
      <Ranking title="Most KOs" items={stats.koLeaders}/>
      <Ranking title="Most used moves" items={stats.moves}/>
    </div>
  </>;
}
