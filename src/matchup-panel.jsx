import {useMemo, useState} from 'react';
import {rosterFor, rosterMon} from './catalog';
import {RNB_TRAINER_FIELDS} from './rnbFields';
import {answersFor, rankMatchups} from './matchups';
import {Sprite} from './shared';

const name = m => m.nickname || m.species;
const pct = h => `${h.minPercent.toFixed(0)}–${h.maxPercent.toFixed(0)}%`;
function cellTitle(own, foe, p) {
  const you = p.offense ? `${name(own)}: ${p.offense.move} ${pct(p.offense)} (${p.offense.hits} hit${p.offense.hits > 1 ? 's' : ''})` : `${name(own)}: no damaging move`;
  const them = p.defense ? `${foe.species}: ${p.defense.move} ${pct(p.defense)} (${p.defense.hits} hit${p.defense.hits > 1 ? 's' : ''})` : `${foe.species}: no damaging move`;
  return `${you}\n${them}\n${p.speed === 'faster' ? 'You move first' : p.speed === 'slower' ? 'They move first' : 'Speed tie'}`;
}

/** Ranks the player's Pokémon against a trainer: who handles which foe, one on one. */
export function useMatchups(trainer, run, includeBox) {
  return useMemo(() => {
    const foes = rosterFor(trainer).map(rosterMon);
    const mons = [...run.party, ...(includeBox ? run.box : [])];
    return foes.length && mons.length ? {foes, ranked: rankMatchups(mons, foes, RNB_TRAINER_FIELDS[trainer?.id])} : null;
  }, [trainer, run.party, run.box, includeBox]);
}

export function MatchupPanel({trainer, run}) {
  const [includeBox, setIncludeBox] = useState(false);
  const data = useMatchups(trainer, run, includeBox);
  if (!data) return null;
  const {foes, ranked} = data;
  return (
    <section className="panel matchups section-gap">
      <header>
        <h2>Your matchups</h2>
        {run.box.length > 0 && <label className="row"><input type="checkbox" checked={includeBox} onChange={e => setIncludeBox(e.target.checked)}/> Include box</label>}
      </header>
      <div className="matchup-scroll">
        <table className="matchup-table">
          <thead><tr><th/>{foes.map((f, i) => <th key={i} title={`${f.species} Lv. ${f.level}`}><Sprite name={f.species}/><small>{f.species}</small></th>)}</tr></thead>
          <tbody>
            {ranked.map(r => (
              <tr key={r.mon.id}>
                <th><div className="row"><Sprite name={r.mon.species}/><span>{name(r.mon)}<small className="muted"> Lv. {r.mon.level} · {r.wins} up, {r.losses} down</small></span></div></th>
                {r.pairings.map((p, i) => (
                  <td key={i} data-result={p.result} title={cellTitle(r.mon, foes[i], p)}>
                    <b>{p.offense ? p.offense.hits : '–'}</b><span>/</span><b>{p.defense ? p.defense.hits : '–'}</b>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot><tr><th>Best answers</th>{foes.map((f, i) => <td key={i}>{answersFor(ranked, i).map(name).join(', ') || '—'}</td>)}</tr></tfoot>
        </table>
      </div>
      <small className="muted">Hits you need / hits they need, one on one. Cautious: your lowest roll, their highest roll, no crits.</small>
    </section>
  );
}
