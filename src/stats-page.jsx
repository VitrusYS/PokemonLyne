import {useMemo, useState} from 'react';
import {areas, claimKey, gen, keyOf, splitName, trainers} from './catalog';
import {attemptsFor, computeStats} from './stats';
import {activeProfile, currentAttempt} from './workspace';
import {Heading, Sprite} from './shared';

const areaNames = new Map(areas.map(a => [claimKey(a), a.name.match(/^Route \d+/)?.[0] || a.name]));
export const statNames = {
  area: key => areaNames.get(key),
  trainer: id => trainers.find(t => t.id === id)?.name,
  split: splitName,
  moveType: move => gen.moves.get(keyOf(move))?.type,
};
const date = time => new Date(time).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'});
const duration = ms => {
  const minutes = Math.round(ms / 60000), hours = Math.floor(minutes / 60);
  return hours ? `${hours}:${String(minutes % 60).padStart(2, '0')} h` : `${minutes} min`;
};

function RankingCard({ranking}) {
  const max = Math.max(1, ...ranking.items.map(i => i.count));
  return (
    <section className="panel stack ranking">
      <h3>{ranking.title}{ranking.estimated && <span className="muted" title="Estimated from the game data"> ≈</span>}</h3>
      <ol>
        {ranking.items.map(item => (
          <li key={item.label}>
            <span title={item.label}>{item.label}</span>
            <span className="bar" style={{'--share': item.count / max}} aria-hidden="true"/>
            <b title={ranking.unit}>{item.count.toLocaleString()}</b>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Graveyard({entries}) {
  if (!entries.length) return null;
  return (
    <section className="section-gap">
      <h2 className="group-title">Graveyard</h2>
      <div className="graveyard">
        {entries.slice(0, 30).map(d => (
          <div className="grave" key={d.monId + d.at}>
            <Sprite name={d.species}/>
            <div>
              <strong>{d.nickname || d.species}</strong>
              <small>{d.nickname ? d.species + ' · ' : ''}Lv. {d.level}{d.attempt ? ` · attempt ${d.attempt}` : ''}</small>
              <small>{d.killer ? `${d.killer.species}${d.killer.move ? ' · ' + d.killer.move : ''}` : 'Cause not recorded'}
                {d.trainerId ? ` · ${statNames.trainer(d.trainerId) ?? d.killer?.trainerName ?? ''}` : ''}{d.areaKey ? ` · ${statNames.area(d.areaKey) ?? ''}` : ''}</small>
              <small className="muted">{date(d.at)}</small>
            </div>
          </div>
        ))}
      </div>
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
    scope !== 'attempt' && stats.attempts > 1 && ['Wins per attempt', stats.averageWins],
    ['Trainer wins', stats.wins],
    ['Flawless wins', stats.flawless],
    ['Deaths', stats.deaths],
    ['KOs', stats.kos],
    ['Caught', stats.caught],
    ['Failed encounters', stats.failed],
    stats.caught + stats.failed > 0 && ['Catch rate', `${Math.round(stats.caught / (stats.caught + stats.failed) * 100)}%`],
    stats.bagUses > 0 && ['Healed from the bag ≈', stats.bagUses],
    stats.revives > 0 && ['Revives', stats.revives],
    stats.ruleBreaks > 0 && ['Rule breaks', stats.ruleBreaks],
    stats.fightTime >= 60000 && ['Time in trainer fights', duration(stats.fightTime)],
  ].filter(Boolean);
  const empty = stats.groups.flatMap(g => g.rankings).filter(r => !r.items.length);
  return <>
    <Heading title="Run Stats">
      <div className="segmented" role="group" aria-label="Stats for">
        {scopes.map(([key, label]) => <button key={key} aria-pressed={scope === key} onClick={() => setScope(key)}>{label}</button>)}
      </div>
    </Heading>
    <div className="fact-grid stats-facts">
      {facts.map(([label, value]) => <div className="panel" key={label}><strong>{value.toLocaleString()}</strong><h2>{label}</h2></div>)}
    </div>
    {stats.groups.map(group => {
      const filled = group.rankings.filter(r => r.items.length);
      return filled.length ? (
        <section className="section-gap" key={group.id}>
          <h2 className="group-title">{group.title}</h2>
          <div className="ranking-grid">{filled.map(r => <RankingCard key={r.id} ranking={r}/>)}</div>
        </section>
      ) : null;
    })}
    <Graveyard entries={stats.graveyard}/>
    {empty.length > 0 && (
      <details className="section-gap muted-details">
        <summary>{empty.length} more categories fill in as you play</summary>
        <p className="muted">{empty.map(r => r.title).join(' · ')}</p>
      </details>
    )}
  </>;
}
