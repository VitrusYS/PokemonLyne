import {useState} from 'react';
import {areas, choices, claimKey, fields, gen, ivTone, keyOf, levelCapFor, natureTitle, natureTone, statLabels} from './catalog';
import {MovePicker, NumberField, safePokemon} from './calculator';
import {makeMon} from './engine';
import {useConfirm} from './profile-pages';
import {revive} from './runEvents';
import {GenderSign, Heading, ItemArt, Sprite, colorStyle, pathFor} from './shared';

const BOXES = 14, SLOTS = 30;
const isManual = mon => !String(mon.id).startsWith('live-');
/** The route a wild-battle death happened on (its area key is the route's claim key). */
const areaOfDeath = death => death.areaKey ? areas.find(a => claimKey(a) === death.areaKey) : undefined;
const date = time => new Date(time).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'});

/** Places boxed Pokémon into their in-game box/slot; hand-added ones fill free slots of box 1. */
function boxLayout(box) {
  const boxes = Array.from({length: BOXES}, () => Array(SLOTS).fill(null));
  const loose = [];
  for (const mon of box) {
    const {box: b, slot} = mon.pcSlot ?? {};
    if (b >= 1 && b <= BOXES && slot >= 1 && slot <= SLOTS && !boxes[b - 1][slot - 1]) boxes[b - 1][slot - 1] = mon;
    else loose.push(mon);
  }
  for (const mon of loose) {
    const target = boxes.find(slots => slots.includes(null));
    if (target) target[target.indexOf(null)] = mon;
  }
  return boxes;
}

function TeamSlot({mon, selected, onSelect, dead}) {
  if (!mon) return <div className="team-slot empty" aria-hidden="true"/>;
  return (
    <button className="team-slot" data-dead={dead || undefined} aria-pressed={selected} onClick={onSelect}
      aria-label={(mon.nickname || mon.species) + (dead ? ', dead' : '')}>
      <Sprite name={mon.species}/>
      <span className="slot-text">
        <strong>{mon.nickname || mon.species}</strong>
        <small>Lv. {mon.level}</small>
        <span className="hp-bar" style={{'--hp': Math.max(0, Math.min(100, mon.hp)) + '%'}} data-low={mon.hp <= 25 || undefined} aria-label={`${Math.round(mon.hp)}% HP`}/>
      </span>
      {mon.item && <span className="slot-item" title={mon.item}><ItemArt name={mon.item}/></span>}
    </button>
  );
}

function MonDetails({mon, run, change, inParty, partyFull, confirm}) {
  const p = safePokemon(mon);
  const death = run.deaths?.[mon.id];
  const illegal = run.illegal?.[mon.id];
  const s = run.monStats?.[mon.id];
  const name = mon.nickname || mon.species;
  const facts = s ? [['Turns', s.turns], ['Fights', s.fights], ['KOs', s.kos], ['Damage dealt', s.dealt], ['Damage taken', s.taken], ['Biggest hit', s.biggestDealt]].filter(([, v]) => v) : [];
  return (
    <section className="panel mon-details" data-dead={death ? true : undefined}>
      <header>
        <div className="row">
          <Sprite name={mon.species} battle/>
          <div>
            <h2>{name}<GenderSign mon={mon}/></h2>
            <span className="muted">{mon.nickname ? mon.species + ' · ' : ''}Lv. {mon.level} · {mon.ability}</span>
            {mon.item && <span className="held-item"><ItemArt name={mon.item}/>{mon.item}</span>}
            {illegal && (
              <span className="illegal-tag" title={illegal.rule === 'dupe-catch' ? 'Caught from a family you already own' : 'Caught in an area whose encounter was already used'}>
                Illegal
                <button className="minimal" aria-label="Remove the Illegal tag"
                  onClick={() => change(r => { const {[mon.id]: _, ...rest} = r.illegal ?? {}; return {...r, illegal: rest}; }, `Illegal tag removed from ${name}`)}>✕</button>
              </span>
            )}
          </div>
        </div>
        {isManual(mon) && (
          <div className="row-end">
            <label className="row">Level <NumberField label="Level" value={mon.level} min={1} max={100}
              change={level => change(r => { const k = inParty ? 'party' : 'box'; return {...r, [k]: r[k].map(m => m.id === mon.id ? {...m, level, battleStats: undefined} : m)}; })}/></label>
            <button disabled={!inParty && partyFull} onClick={() => change(r => inParty
              ? {...r, party: r.party.filter(m => m.id !== mon.id), box: [...r.box, mon]}
              : {...r, box: r.box.filter(m => m.id !== mon.id), party: [...r.party, mon]})}>{inParty ? 'Move to box' : 'Move to team'}</button>
          </div>
        )}
      </header>
      {death && (
        <div className="death-note">
          <strong>Dead</strong>
          <span>{death.illegal ? (death.illegal === 'dupe-catch' ? 'Duplicate catch' : 'Caught in a used area') + ` · ${date(death.at)}` : <>{death.killer ? `${death.killer.species}${death.killer.move ? ' · ' + death.killer.move : ''}${death.killer.trainerName ? ' (' + death.killer.trainerName + ')' : ''}` : 'Cause not recorded'} · {date(death.at)}</>}</span>
          {!death.illegal && (death.trainerId || areaOfDeath(death)) && <a className="button minimal" href={death.trainerId ? pathFor('trainer', death.trainerId, 'death-' + mon.id) : pathFor('route', areaOfDeath(death).id, 'death-' + mon.id)}>See the fight</a>}
          <button className="minimal" onClick={async () => {
            const question = death.illegal
              ? `Bring ${name} back? It was marked dead because it was caught against the rules.`
              : `Revive ${name}? Under Nuzlocke rules it stays dead. The death remains in the run history.`;
            if (await confirm(question, death.illegal ? 'Bring back' : 'Revive', true))
              change(r => revive(r, mon.id), `${name} ${death.illegal ? 'brought back' : 'revived'}`);
          }}>{death.illegal ? 'Unkill' : 'Revive'}</button>
        </div>
      )}
      <div className="details-grid">
        <table className="stat-table compact">
          <thead><tr><th/>{statLabels.map((k, i) => <th key={k} data-nature={natureTone(mon.nature, fields[i])} title={natureTitle(mon.nature, fields[i])}>{k}</th>)}</tr></thead>
          <tbody>
            <tr><th>Stat</th>{fields.map(k => <td key={k} data-nature={natureTone(mon.nature, k)}>{p?.rawStats[k] ?? '—'}</td>)}</tr>
            <tr><th>IV</th>{fields.map(k => <td key={k} data-iv={ivTone(mon.ivs?.[k] ?? 31)}>{mon.ivs?.[k] ?? '—'}</td>)}</tr>
          </tbody>
        </table>
        <div className="move-list">
          {Array.from({length: 4}, (_, i) => mon.moves?.[i]).map((move, i) => {
            const type = move && gen.moves.get(keyOf(move))?.type;
            return move
              ? <div key={i} className="move-chip" style={colorStyle(type)}><span>{move}</span><small>{type}{mon.pp?.[i] !== undefined ? ` · ${mon.pp[i]} PP` : ''}</small></div>
              : <div key={i} className="move-chip empty">—</div>;
          })}
        </div>
      </div>
      {facts.length > 0 && (
        <div className="mon-facts" aria-label="This attempt">
          {facts.map(([label, value]) => <span key={label}><b>{value.toLocaleString()}</b> {label}</span>)}
        </div>
      )}
    </section>
  );
}

export function TeamPage({run, change}) {
  const [picked, pick] = useState('');
  const [selected, select] = useState(run.party[0]?.id ?? '');
  const [boxIndex, setBox] = useState(1);
  const [confirm, dialog] = useConfirm();
  const boxes = boxLayout(run.box);
  const cap = levelCapFor(run);
  const slots = boxes[boxIndex - 1];
  const boxName = run.pcBoxes?.find(b => b.index === boxIndex)?.name || `Box ${boxIndex}`;
  // The team can arrive after the page opens: fall back to the first team member.
  const mon = [...run.party, ...run.box].find(m => m.id === selected) ?? run.party[0];
  const inParty = !!mon && run.party.some(m => m.id === mon.id);
  function add() {
    const newMon = makeMon(picked, 'rnb', {level: 5});
    change(r => r.party.length < 6 ? {...r, party: [...r.party, newMon]} : {...r, box: [...r.box, newMon]});
    select(newMon.id);
  }
  return <>
    <Heading title="Team & Box">
      <MovePicker label="Add Pokémon" value={picked || 'Add Pokémon by hand'} items={choices.species} onPick={pick}/>
      <button disabled={!picked} onClick={add}>Add</button>
    </Heading>
    <div className="pc-view">
      <section className="panel team-column" aria-label="Team">
        <h2>Team <span className="muted">{run.party.length}/6</span>{cap && <span className="level-cap" title={cap.name}>Cap {cap.cap}</span>}</h2>
        {Array.from({length: 6}, (_, i) => run.party[i]).map((m, i) =>
          <TeamSlot key={m?.id ?? 'empty' + i} mon={m} dead={!!m && !!(m.dead || run.deaths?.[m.id])} selected={m?.id === mon?.id} onSelect={() => select(m.id)}/>)}
      </section>
      <section className="panel box-panel" aria-label="PC box">
        <header className="box-header">
          <button className="minimal" aria-label="Previous box" onClick={() => setBox(b => b === 1 ? BOXES : b - 1)}>‹</button>
          <div><strong>{boxName}</strong><small className="muted">{slots.filter(Boolean).length}/{SLOTS} · {boxIndex} of {BOXES}</small></div>
          <button className="minimal" aria-label="Next box" onClick={() => setBox(b => b === BOXES ? 1 : b + 1)}>›</button>
        </header>
        <div className="box-slots">
          {slots.map((m, i) => m
            ? <button key={m.id} className="box-slot" data-dead={m.dead || run.deaths?.[m.id] ? true : undefined} aria-pressed={m.id === mon?.id} data-illegal={run.illegal?.[m.id] ? true : undefined} aria-label={(m.nickname || m.species) + (run.illegal?.[m.id] ? ', illegal' : '')} title={(m.nickname || m.species) + (run.illegal?.[m.id] ? ' · Illegal' : '')} onClick={() => select(m.id)}><Sprite name={m.species}/></button>
            : <span key={'e' + i} className="box-slot empty"/>)}
        </div>
      </section>
    </div>
    {mon && <MonDetails mon={mon} run={run} change={change} inParty={inParty} partyFull={run.party.length >= 6} confirm={confirm}/>}
    {dialog}
  </>;
}
