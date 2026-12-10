import { clone, pokemon, statWithModifier, type Battle } from './engine';
import moveFacts from './data/move-rng.json';
import type { TurnActivation, TurnSide } from './turns';
import { CONFUSION_SELF_HIT } from './actionChance';

const active = (b: Battle, side: TurnSide) =>
  side === 'player' ? b.team[b.active] : b.foes[b.opponent];
const confusionCount = (b: Battle, side: TurnSide) => {
  const m = active(b, side);
  return m.confusionTurnsRemaining ?? (m.volatileStatus ?? 0) & 7;
};
const thawMove = (move: string) =>
  (moveFacts as Record<string, { thawsUser?: boolean }>)[
    move.toLowerCase().replace(/[^a-z0-9]/g, '')
  ]?.thawsUser;
const setConfusion = (b: Battle, side: TurnSide, n: number) => {
  const m = active(b, side);
  m.confusionTurnsRemaining = n;
  if (m.volatileStatus !== undefined) m.volatileStatus = ((m.volatileStatus & ~7) | n) >>> 0;
};

/** Supported neutral 40-BP typeless self-hit. Special stat/item/field modifiers stay unresolved. */
export function confusionDamageRolls(b: Battle, side: TurnSide): number[] | undefined {
  const m = active(b, side),
    field = side === 'player' ? b.playerSide : b.foeSide;
  const altered = [
    'Huge Power',
    'Pure Power',
    'Hustle',
    'Guts',
    'Defeatist',
    'Gorilla Tactics',
    'Slow Start',
    'Fur Coat',
    'Marvel Scale',
    'Grass Pelt',
    'Fluffy',
    'Simple',
    'Unaware',
    'Flower Gift',
    'Ice Face',
    'Multiscale',
    'Shadow Shield',
    'Dauntless Shield',
    'Intrepid Sword',
  ];
  const item = m.itemSuppressed || m.ability === 'Klutz' ? '' : m.item;
  if (
    altered.includes(m.ability) ||
    [
      'Choice Band',
      'Thick Club',
      'Light Ball',
      'Eviolite',
      'Metal Powder',
      'Life Orb',
      'Metronome',
    ].includes(item) ||
    m.status === 'brn' ||
    field.isReflect ||
    field.isAuroraVeil ||
    field.isHelpingHand
  )
    return undefined;
  const p = pokemon(m, b.mode);
  const attack = statWithModifier(p.rawStats.atk, m.boosts.atk);
  const defense = statWithModifier(p.rawStats.def, m.boosts.def);
  const base =
    Math.floor(Math.floor(((Math.floor((2 * m.level) / 5) + 2) * 40 * attack) / defense) / 50) + 2;
  return Array.from({ length: 16 }, (_, i) => Math.max(1, Math.floor((base * (100 - i)) / 100)));
}

export type ActivationResult = { blocked?: string; events: string[]; error?: string };
/** Mutates only the resolver's independent position. Counters advance only when their check is reached. */
export function applyActivation(
  b: Battle,
  side: TurnSide,
  move: string,
  selected: TurnActivation,
): ActivationResult {
  const m = active(b, side),
    events: string[] = [];
  const fail = (error: string): ActivationResult => ({ events, error });
  const selfThaw = m.status === 'frz' && !!thawMove(move);
  if (m.status === 'slp') {
    if (m.sleepTurnsRemaining === undefined)
      return fail(
        'Sleep countdown is unknown; capture a live position with its remaining counter.',
      );
    const remaining = Math.max(0, m.sleepTurnsRemaining - (m.ability === 'Early Bird' ? 2 : 1));
    if (remaining > 0) {
      m.sleepTurnsRemaining = remaining;
      if (m.sleepTurnsElapsed !== undefined)
        m.sleepTurnsElapsed = Math.min(7, m.sleepTurnsElapsed + 1);
      events.push(`Asleep · ${remaining} countdown remaining`);
      if (!['Snore', 'Sleep Talk'].includes(move)) return { blocked: 'asleep', events };
      if (move === 'Sleep Talk') return fail('Sleep Talk move selection is not modeled yet.');
    } else {
      m.status = '';
      delete m.sleepTurnsRemaining;
      delete m.sleepTurnsElapsed;
      if (m.volatileStatus !== undefined) m.volatileStatus = (m.volatileStatus & ~0x8000000) >>> 0; // Nightmare
      events.push('Wakes up');
    }
  }
  if (m.status === 'frz') {
    if (selfThaw) {
      // A thawing move cures freeze only after the earlier action checks succeed.
    } else if (selected.thaw === true) {
      m.status = '';
      events.push('Thaws out');
    } else if (selected.thaw === false)
      return { blocked: 'frozen', events: [...events, 'Remains frozen'] };
    else return fail('Choose a freeze outcome.');
  }
  if (m.ability === 'Truant') return fail('Truant loafing state is not imported yet.');
  if ((m.volatileStatus ?? 0) & 0x400000) {
    m.volatileStatus = (m.volatileStatus! & ~0x400000) >>> 0;
    return { blocked: 'recharging', events: [...events, 'Recharges'] };
  }
  if ((m.volatileStatus ?? 0) & 8) {
    m.volatileStatus = (m.volatileStatus! & ~8) >>> 0;
    return { blocked: 'flinched', events: [...events, 'Flinches'] };
  }
  const confusion = confusionCount(b, side);
  if (confusion > 0) {
    setConfusion(b, side, confusion - 1);
    if (confusion === 1) events.push('Snaps out of confusion');
    else if (selected.confusion === 'selfHit') {
      const rolls = confusionDamageRolls(b, side);
      if (!rolls) return fail('Confusion self-hit stat/item/field modifiers need manual review.');
      if (selected.selfHitRollIndex === undefined)
        return fail('Choose a confusion self-hit damage roll.');
      const p = pokemon(m, b.mode),
        amount = Math.min(p.originalCurHP, rolls[selected.selfHitRollIndex]);
      m.hp = ((p.originalCurHP - amount) * 100) / p.maxHP();
      return {
        blocked: 'confusion',
        events: [...events, `Confusion self-hit: −${amount} HP${m.hp === 0 ? ' · fainted' : ''}`],
      };
    } else if (selected.confusion === 'act') events.push('Acts through confusion');
    else return fail('Choose a confusion outcome.');
  }
  if (m.status === 'par') {
    if (selected.paralysis === 'blocked')
      return { blocked: 'paralysis', events: [...events, 'Fully paralyzed'] };
    if (selected.paralysis !== 'act') return fail('Choose a paralysis outcome.');
  }
  if ((m.volatileStatus ?? 0) & 0xf0000)
    return fail('Infatuation action checks are not modeled yet.');
  if (['Snore', 'Sleep Talk'].includes(move) && m.status !== 'slp')
    return fail(`${move} while awake needs a failed-move PP branch; not modeled yet.`);
  if (selfThaw) {
    m.status = '';
    events.push('Thaws out');
  }
  return { events };
}

export type ActivationChoice = { activation: TurnActivation; probability: number };
export function activationChoices(
  b: Battle,
  side: TurnSide,
  move: string,
): { choices: ActivationChoice[]; error?: string } {
  const m = active(b, side),
    initial: ActivationChoice = { activation: {}, probability: 1 };
  if (m.status === 'slp') {
    if (m.sleepTurnsRemaining === undefined)
      return {
        choices: [],
        error: 'Sleep countdown is unknown; the explorer does not guess its source or duration.',
      };
    if (m.sleepTurnsRemaining > (m.ability === 'Early Bird' ? 2 : 1)) {
      if (!['Snore', 'Sleep Talk'].includes(move)) return { choices: [initial] };
      if (move === 'Sleep Talk')
        return { choices: [], error: 'Sleep Talk move selection is not modeled yet.' };
    }
  }
  const frozen = m.status === 'frz' && !thawMove(move);
  const bases: ActivationChoice[] = frozen
    ? [
        { activation: { thaw: false }, probability: 1 - 13108 / 65536 },
        { activation: { thaw: true }, probability: 13108 / 65536 },
      ]
    : [initial];
  const choices: ActivationChoice[] = [];
  for (const base of bases) {
    if (base.activation.thaw === false || (m.volatileStatus ?? 0) & 0x400008) {
      choices.push(base);
      continue;
    }
    // The action resolver applies wake/thaw before accuracy, crits and damage.
    const confusion = confusionCount(b, side);
    if (confusion > 1) {
      const chance = CONFUSION_SELF_HIT;
      const rolls = confusionDamageRolls(b, side);
      // Include one unresolved self-hit choice when special modifiers are not supported.
      for (let i = 0; i < (rolls ? 16 : 1); i++)
        choices.push({
          activation: { ...base.activation, confusion: 'selfHit', selfHitRollIndex: i },
          probability: (base.probability * chance) / (rolls ? 16 : 1),
        });
      base.activation = { ...base.activation, confusion: 'act' };
      base.probability *= 1 - chance;
    }
    if (m.status === 'par') {
      choices.push({
        activation: { ...base.activation, paralysis: 'blocked' },
        probability: base.probability / 4,
      });
      choices.push({
        activation: { ...base.activation, paralysis: 'act' },
        probability: (base.probability * 3) / 4,
      });
    } else choices.push(base);
  }
  return { choices };
}

/** Prepare the action-time state for damage RNG without changing the source. */
export function activationPosition(
  b: Battle,
  side: TurnSide,
  move: string,
  activation: TurnActivation,
) {
  const position = clone(b);
  return { position, result: applyActivation(position, side, move, activation) };
}
