import { landFuture } from './moveExtras';
import { type Battle, type Mon, battleSpeeds, clone, pokemon } from './engine';
import { BINDING_SHORT_CHANCE, pct, type Assume } from './chanceOdds';
import { fieldUnknown, grounded, residualDamage } from './battleEffects';
import { applyBoosts, inflict, statusBlocked } from './statusActions';
import { bigRoot } from './recovery';
import { octolockDrop } from './conditionMoves';
import { endTurnForms } from './formChanges';

const CURED: Record<string, string> = { par: 'paralysis', brn: 'burn', psn: 'poison', tox: 'poison', slp: 'sleep', frz: 'freeze' };

type Side = 'player' | 'foe';
export type EndTurnEvent = { phase: 'recovery' | 'timer' | 'note'; text: string };

const TIMER_NAMES = {
  trappingTurnsRemaining: 'trapping',
  encoreTurnsRemaining: 'encore',
  disableTurnsRemaining: 'disable',
  tauntTurnsRemaining: 'taunt',
  healBlockTurnsRemaining: 'Heal Block',
  magnetRiseTurnsRemaining: 'Magnet Rise',
  telekinesisTurnsRemaining: 'Telekinesis',
  embargoTurnsRemaining: 'Embargo',
  throatChopTurns: 'Throat Chop',
} as const;

/** Deterministic residual projection. Unobserved counters are ranges, never invented facts. */
/** `only`: double battles run the end of the turn once per Pokémon; this side's Pokémon only. */
export function resolveEndTurn(start: Battle, range: 'min' | 'max' = 'max', picks: Partial<Record<Side, Assume>> = {}, only?: Side) {
  const battle = clone(start),
    events: EndTurnEvent[] = [],
    warnings: string[] = [];
  const mon = (s: Side): Mon =>
    s === 'player' ? battle.team[battle.active] : battle.foes[battle.opponent];
  const hp = (s: Side) => pokemon(mon(s), battle.mode).originalCurHP as number;
  const max = (s: Side) => pokemon(mon(s), battle.mode).maxHP() as number;
  const label = (s: Side) => mon(s).nickname || mon(s).species;
  const held = (s: Side, item: string) =>
    mon(s).item === item && !mon(s).itemSuppressed && mon(s).ability !== 'Klutz';
  const change = (s: Side, amount: number, source: string) => {
    const before = hp(s);
    if (!before) return 0;
    if (amount > 0 && mon(s).healBlockTurnsRemaining) {
      if (before < max(s)) events.push({ phase: 'recovery', text: `${label(s)} · ${source}: no healing under Heal Block.` });
      return 0;
    }
    const after = Math.max(0, Math.min(max(s), before + amount));
    if (after !== before) {
      mon(s).hp = (after * 100) / max(s);
      events.push({
        phase: 'recovery',
        text: `${label(s)} · ${source}: ${after > before ? '+' : '−'}${Math.abs(after - before)} HP. ${before} → ${after} / ${max(s)} HP${after === 0 ? ' · fainted' : ''}.`,
      });
    }
    return Math.abs(after - before);
  };
  const heal = (s: Side, fraction: number, source: string) =>
    change(s, Math.max(1, Math.floor(max(s) * fraction)), source);
  if (battle.mode !== 'rnb')
    return {
      battle,
      events,
      warnings: ['Automatic residual resolution is currently Run & Bun only.'],
    };
  const [ps, fs] = battleSpeeds(battle);
  const order: Side[] = (ps >= fs ? ['player', 'foe'] : ['foe', 'player']).filter((s) => !only || s === only) as Side[];
  if (ps === fs && !only)
    warnings.push(
      'Equal-speed residual order assumes your Pokémon first; order-sensitive residual KOs need both branches.',
    );
  // Weather expires before its final damage check in the matched Run & Bun ROM.
  const weatherExpires = battle.effectTurns?.weather === 1;
  const suppressed = order.some(
    (s) => hp(s) > 0 && ['Cloud Nine', 'Air Lock'].includes(mon(s).ability),
  );
  // A binding ends as soon as the Pokémon that holds it leaves the field (switched out or fainted).
  for (const s of order) {
    const m = mon(s), holder = mon(s === 'player' ? 'foe' : 'player');
    if (m.trappedBy && (holder?.id !== m.trappedBy.id || !hp(s === 'player' ? 'foe' : 'player'))) {
      events.push({ phase: 'timer', text: `${label(s)} is freed from ${m.trappingMove || 'the binding'}.` });
      delete m.trappingTurnsRemaining;
      delete m.trappingMove;
      delete m.trappedBy;
      delete m.trappingUnsure;
    }
  }
  // A binding of unknown length (4 or 5 turns) may end a turn early: never assumed, the player picks it.
  for (const s of order) {
    const m = mon(s);
    if (!m.trappingUnsure || m.trappingTurnsRemaining !== 2 || !hp(s)) continue;
    if (picks[s]?.freed) {
      m.trappingTurnsRemaining = 1;
      events.push({ phase: 'timer', text: `${label(s)}'s ${m.trappingMove || 'binding'} was the 4-turn one (chosen; ${pct(BINDING_SHORT_CHANCE)} chance).` });
    } else events.push({ phase: 'timer', text: `${label(s)}'s ${m.trappingMove || 'binding'} may end now (${pct(BINDING_SHORT_CHANCE)}, if it was the 4-turn one) · not assumed.` });
  }
  // Hydration and Shed Skin act before poison and burn damage.
  for (const s of order) {
    const m = mon(s);
    if (!hp(s) || !m.status) continue;
    if (m.ability === 'Hydration' && !suppressed && !weatherExpires && ['Rain', 'Heavy Rain'].includes(battle.weather)) {
      events.push({ phase: 'timer', text: `${label(s)} · Hydration cures its ${CURED[m.status]}.` });
      m.status = '';
      delete m.toxicCounter;
      delete m.sleepTurnsElapsed;
      delete m.sleepTurnsRemaining;
    } else if (m.ability === 'Shed Skin' && picks[s]?.shedSkin) {
      events.push({ phase: 'timer', text: `${label(s)} · Shed Skin cures its ${CURED[m.status]} (chosen; 1 in 3 chance).` });
      m.status = '';
      delete m.toxicCounter;
      delete m.sleepTurnsElapsed;
      delete m.sleepTurnsRemaining;
    } else if (m.ability === 'Shed Skin')
      events.push({ phase: 'note', text: `${label(s)} · Shed Skin: 1 in 3 chance to cure its ${CURED[m.status]} · not assumed.` });
  }
  const forecasts = Object.fromEntries(order.map((s) => [s, residualDamage(battle, s)])) as Record<
    Side,
    ReturnType<typeof residualDamage>
  >;
  for (const s of order) warnings.push(...forecasts[s].warnings);
  for (const s of order) {
    if (!weatherExpires)
      for (const source of forecasts[s].sources.filter((x) =>
        ['Hail', 'Sandstorm'].includes(x.name),
      ))
        change(s, -source[range], source.name);
  }
  // Future Sight / Doom Desire land on whoever is in the targeted spot (expansion: before Wish).
  for (const s of order)
    landFuture(battle, s, () => hp(s), (amount, reason) => change(s, amount, reason), (text) => events.push({ phase: 'note', text }));
  // Wish lands at the end of the turn after it was used, on whoever is in by then.
  for (const s of order) {
    const field = s === 'player' ? battle.playerSide : battle.foeSide;
    if (!field.wishTurns) continue;
    field.wishTurns--;
    if (field.wishTurns) continue;
    const amount = field.wishHp;
    delete field.wishTurns;
    delete field.wishHp;
    if (!hp(s)) continue;
    if (!change(s, amount, 'Wish') && !mon(s).healBlockTurnsRemaining)
      events.push({ phase: 'recovery', text: `${label(s)} · Wish: HP is already full.` });
  }
  for (const s of order) {
    if (!hp(s)) continue;
    const m = mon(s),
      types = pokemon(m, battle.mode).types;
    if (!suppressed && !weatherExpires) {
      if (m.ability === 'Rain Dish' && ['Rain', 'Heavy Rain'].includes(battle.weather))
        heal(s, 1 / 16, 'Rain Dish');
      if (m.ability === 'Ice Body' && battle.weather === 'Hail') heal(s, 1 / 16, 'Ice Body');
      if (m.ability === 'Dry Skin' && ['Rain', 'Heavy Rain'].includes(battle.weather))
        heal(s, 1 / 8, 'Dry Skin');
      if (
        ['Sun', 'Harsh Sunshine'].includes(battle.weather) &&
        ['Dry Skin', 'Solar Power'].includes(m.ability) &&
        m.ability !== 'Magic Guard'
      )
        change(s, -Math.max(1, Math.floor(max(s) / 8)), m.ability);
    }
    // Shields Down, Power Construct, Hunger Switch (expansion ENDTURN_ABILITIES: after weather damage, before Leftovers).
    endTurnForms(battle, m, (text) => events.push({ phase: 'timer', text: text + '.' }));
    if (battle.terrain === 'Grassy' && grounded(battle, m)) heal(s, 1 / 16, 'Grassy Terrain');
    if (held(s, 'Leftovers')) heal(s, 1 / 16, 'Leftovers at end of turn');
    if (held(s, 'Black Sludge') && types.includes('Poison')) heal(s, 1 / 16, 'Black Sludge');
    if (m.ingrained) change(s, bigRoot(m, Math.max(1, Math.floor(max(s) / 16))), 'Ingrain');
    if (m.aquaRing) change(s, bigRoot(m, Math.max(1, Math.floor(max(s) / 16))), 'Aqua Ring');
  }
  for (const s of order) {
    const other: Side = s === 'player' ? 'foe' : 'player';
    for (const source of forecasts[s].sources.filter((x) => x.name === 'Leech Seed')) {
      const lost = change(s, -source[range], source.name);
      if (lost && hp(other))
        change(
          other,
          mon(s).ability === 'Liquid Ooze' ? -lost : lost,
          mon(s).ability === 'Liquid Ooze' ? 'Liquid Ooze' : 'Leech Seed recovery',
        );
    }
  }
  for (const s of order) {
    const m = mon(s);
    if (m.ability === 'Poison Heal' && ['psn', 'tox'].includes(m.status))
      heal(s, 1 / 8, 'Poison Heal');
    for (const source of forecasts[s].sources.filter(
      (x) => !['Hail', 'Sandstorm', 'Leech Seed'].includes(x.name),
    )) {
      if (source.min !== source.max)
        warnings.push(
          `${label(s)} · ${source.name}: ${range} residual assumption (${source.min}–${source.max} HP).`,
        );
      change(s, -source[range], source.name);
    }
    if (hp(s) > 0 && m.status === 'tox' && m.toxicCounter !== undefined)
      m.toxicCounter = Math.min(15, m.toxicCounter + 1);
    for (const key of [
      'trappingTurnsRemaining',
      'encoreTurnsRemaining',
      'disableTurnsRemaining',
      'tauntTurnsRemaining',
      'healBlockTurnsRemaining',
      'magnetRiseTurnsRemaining',
      'telekinesisTurnsRemaining',
      'embargoTurnsRemaining',
      'throatChopTurns',
    ] as const) {
      if (m[key] && hp(s) > 0) {
        m[key]!--;
        if (!m[key]) {
          if (key === 'trappingTurnsRemaining') {
            delete m.trappingMove;
            delete m.trappedBy;
            delete m.trappingUnsure;
          }
          if (key === 'encoreTurnsRemaining') delete m.encoreMove;
          if (key === 'disableTurnsRemaining') delete m.disabledMove;
          if (key === 'embargoTurnsRemaining') delete m.itemSuppressed;
          events.push({
            phase: 'timer',
            text: `${label(s)} · ${TIMER_NAMES[key]} expired.`,
          });
        }
      }
    }
    if (hp(s) > 0 && m.octolocked)
      for (const text of octolockDrop(battle, m, mon(s === 'player' ? 'foe' : 'player')))
        events.push({ phase: 'timer', text: `${text} · Octolock.` });
    if (hp(s) > 0 && m.ability === 'Speed Boost' && m.firstTurn === false && m.boosts.spe < 6) {
      m.boosts.spe++;
      events.push({ phase: 'timer', text: `${label(s)} · Speed Boost: Speed +1 (now +${m.boosts.spe}).` });
    }
    const moody = picks[s]?.moody?.split(':');
    if (hp(s) > 0 && m.ability === 'Moody' && moody && moody[0] !== moody[1]) {
      const texts = applyBoosts(battle, m, m, { [moody[0]]: 2, [moody[1]]: -1 }, false, s === 'player' ? 'playerSide' : 'foeSide');
      events.push({ phase: 'timer', text: `${label(s)} · Moody (chosen): ${texts.join(' · ')}.` });
    } else if (hp(s) > 0 && m.ability === 'Moody')
      events.push({ phase: 'note', text: `${label(s)} · Moody: one random stat +2 and a different one −1 (Attack, Defense, Sp. Atk, Sp. Def, Speed, Accuracy or Evasion in Run & Bun; 1 in 7 each, skipping stats already at the limit) · not assumed.` });
    // Harvest: a used-up berry grows back at the end of the turn, always in sun, else half the time
    // (pokeemerald-expansion ABILITY_HARVEST). It is eaten as usual once its condition is met.
    if (hp(s) > 0 && m.ability === 'Harvest' && !m.item && / Berry$/.test(m.previousItem ?? '')) {
      if (['Sun', 'Harsh Sunshine'].includes(battle.weather) && !suppressed) {
        m.item = m.previousItem!;
        events.push({ phase: 'timer', text: `${label(s)} · Harvest: its ${m.item} grows back (sun).` });
      } else if (picks[s]?.harvest) {
        m.item = m.previousItem!;
        events.push({ phase: 'timer', text: `${label(s)} · Harvest: its ${m.item} grows back (chosen; 50% chance).` });
      } else events.push({ phase: 'note', text: `${label(s)} · Harvest: 50% chance its ${m.previousItem} grows back · not assumed.` });
    }
    if (m.yawnTurnsRemaining && hp(s) > 0) {
      m.yawnTurnsRemaining--;
      if (!m.yawnTurnsRemaining) {
        delete m.yawnTurnsRemaining;
        const why = statusBlocked(battle, mon(s === 'player' ? 'foe' : 'player'), m, 'slp', '');
        events.push({
          phase: 'timer',
          text: why ? `${label(s)} · Yawn: doesn't fall asleep (${why}).` : `${inflict(m, 'slp')} · Yawn.`,
        });
      }
    }
    if (m.perishCount !== undefined && hp(s) > 0) {
      if (m.perishCount === 0) {
        delete m.perishCount;
        const before = hp(s);
        m.hp = 0;
        events.push({ phase: 'recovery', text: `${label(s)} · Perish Song: perish count 0 · fainted. ${before} → 0 / ${max(s)} HP.` });
      } else {
        events.push({ phase: 'timer', text: `${label(s)} · Perish Song: perish count ${m.perishCount}.` });
        m.perishCount--;
      }
    }
    // The orbs act last, so the new status does no damage this turn.
    const orb = held(s, 'Flame Orb') ? 'Flame Orb' : held(s, 'Toxic Orb') ? 'Toxic Orb' : '';
    const orbStatus = orb === 'Flame Orb' ? 'brn' : 'tox';
    if (hp(s) > 0 && orb && !statusBlocked(battle, m, m, orbStatus, ''))
      events.push({ phase: 'timer', text: `${inflict(m, orbStatus)} · ${orb}.` });
    // Sleep and confusion count attempted actions, not end-of-turn ticks.
    const side = s === 'player' ? 'playerSide' : 'foeSide';
    if (fieldUnknown(battle, side + '.isSeeded'))
      warnings.push(`${label(s)} · Leech Seed unknown.`);
  }
  if (battle.liveInfo?.unknown.length)
    warnings.push('Unknown live fields can change this projected result.');
  return { battle, events, warnings: [...new Set(warnings)] };
}
