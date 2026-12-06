import {useMemo} from 'react';
import {catchProbability} from './catchProbability';
import {catchOptions} from './catching';
import {familyFor, speciesFor} from './catalog';
import {ItemArt, Sprite, Tags} from './shared';

// The three common balls first, then situational ones (handoff order).
const BALLS = ['Poké Ball', 'Great Ball', 'Ultra Ball', 'Quick Ball', 'Timer Ball', 'Dive Ball', 'Net Ball', 'Dusk Ball'];
const statusLabels = {slp: 'Asleep', par: 'Paralyzed', brn: 'Burned', psn: 'Poisoned', tox: 'Badly poisoned', frz: 'Frozen'};
const percent = n => (n >= 0.995 && n < 1 ? '>99' : Math.round(n * 100)) + '%';
const date = time => new Date(time).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'});

/** The owned Pokémon (alive, dead or a recorded catch) whose evolution family covers this species. */
export function dupeOwner(run, species) {
  const family = familyFor(species);
  const owned = [...run.party, ...run.box].find(m => familyFor(m.species) === family);
  if (owned) return {name: owned.nickname || owned.species, species: owned.species, dead: !!(owned.dead || run.deaths?.[owned.id])};
  const death = Object.values(run.deaths ?? {}).find(d => familyFor(d.species) === family);
  if (death) return {name: death.nickname || death.species, species: death.species, dead: true};
  const claim = Object.values(run.claims).find(c => c?.outcome === 'Caught' && c.species && familyFor(c.species) === family);
  return claim ? {name: claim.nickname || claim.species, species: claim.species, dead: false} : undefined;
}

export function WildPanel({battle, run, area, claim}) {
  const foe = battle.foes[battle.opponent];
  const owner = dupeOwner(run, foe.species);
  const odds = useMemo(() => BALLS.map(ball => ({ball, ...catchProbability(battle, ball)})), [battle]);
  const options = useMemo(() => {
    try { return catchOptions(battle); } catch { return {moves: [], switches: []}; }
  }, [battle]);
  const types = foe.currentTypes ?? speciesFor(foe.species)?.types ?? [];
  const noRate = odds.every(o => o.min === undefined);
  return (
    <section className="wild-panel" aria-label="Wild encounter">
      <div className="wild-target">
        <Sprite name={foe.species} battle/>
        <div>
          <h2>{foe.species} <small className="muted">Lv. {foe.level}</small></h2>
          <Tags items={[...types, foe.status && statusLabels[foe.status]]}/>
          <span className="hp-bar wide" style={{'--hp': Math.max(0, foe.hp) + '%'}} data-low={foe.hp <= 25 || undefined}/>
          <small className="muted">{Math.round(foe.hp)}% HP</small>
        </div>
      </div>
      {owner && (
        <p className="wild-warning" role="alert">
          <strong>Dupe</strong> {owner.name}{owner.name !== owner.species ? ` (${owner.species})` : ''}{owner.dead ? ', dead,' : ''} already claims this family. This encounter doesn’t count.
        </p>
      )}
      {!owner && claim && (
        <p className="wild-warning" role="alert">
          <strong>{area?.name ?? 'This area'} already used</strong> {claim.outcome === 'Caught' ? 'Caught' : 'Failed'} {claim.nickname || claim.species || ''}{claim.date ? ' · ' + date(claim.date) : ''}
        </p>
      )}
      <div className="ball-odds" aria-label="Catch chance per ball">
        {odds.map(o => (
          <div key={o.ball} className="ball" title={o.note}>
            <ItemArt name={o.ball}/>
            <span>{o.ball.replace(' Ball', '')}</span>
            <b>{o.min === undefined ? '—' : o.max !== undefined && o.max !== o.min ? `${percent(o.min)}–${percent(o.max)}` : percent(o.min)}</b>
          </div>
        ))}
      </div>
      {noRate && <small className="muted">Catch rates need the updated Lua script. Reload it in mGBA.</small>}
      {options.moves.length > 0 && (
        <div className="safe-moves">
          <h3>Safe to use</h3>
          {options.moves.map(m => (
            <div key={m.name} className="safe-move">
              <strong>{m.name}</strong>
              <span className="muted">{m.normal?.category === 'Status' ? statusLabels[m.status] ?? 'Status' : `leaves at least ${m.remaining} HP`}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
