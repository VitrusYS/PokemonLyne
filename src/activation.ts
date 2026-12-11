import { clone, pokemon, statWithModifier, type Battle, type Mon } from './engine';
import moveFacts from './data/move-rng.json';
import type { TurnActivation, TurnSide } from './turns';
import { CONFUSION_SELF_HIT, snapOutChance } from './actionChance';

const active = (b: Battle, side: TurnSide) =>
  side === 'player' ? b.team[b.active] : b.foes[b.opponent];
/** The game's "must recharge" bit (Hyper Beam and similar moves that hit last turn). */
export const MUST_RECHARGE = 0x400000;
const INFATUATED = 0xf0000;
export const confusionCount = (m: Mon) => m.confusionTurnsRemaining ?? (m.volatileStatus ?? 0) & 7;
/**
 * Truant loafs on every other turn. Like the Live cue, a known last move after its first turn out
 * means it acted last turn; a loafing turn leaves no last move, so it acts on the next one.
 */
export const loafsThisTurn = (m: Mon, firstTurnOut: boolean) =>
  m.ability === 'Truant' && !firstTurnOut && !!m.previousMove;
const thawMove = (move: string) =>
  (moveFacts as Record<string, { thawsUser?: boolean }>)[
    move.toLowerCase().replace(/[^a-z0-9]/g, '')
  ]?.thawsUser;
export const setConfusion = (m: Mon, n: number) => {
  delete m.confusionTurnsElapsed;
  m.confusionTurnsRemaining = n;
  if (m.volatileStatus !== undefined) m.volatileStatus = ((m.volatileStatus & ~7) | n) >>> 0;
};

/**
 * One confused action with an unread counter: counts it, and once four confused actions have
 * passed the counter is known to end on the next one.
 */
export function countUnknownConfusion(m: Mon) {
  const elapsed = (m.confusionTurnsElapsed ?? 0) + 1;
  if (elapsed >= 4) setConfusion(m, 1);
  else m.confusionTurnsElapsed = elapsed;
}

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
  firstTurnOut = active(b, side).firstTurn !== false,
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
  if (loafsThisTurn(m, firstTurnOut)) {
    delete m.previousMove;
    if ((m.volatileStatus ?? 0) & MUST_RECHARGE)
      m.volatileStatus = (m.volatileStatus! & ~MUST_RECHARGE) >>> 0;
    return { blocked: 'loafing', events: [...events, 'Loafing around (Truant)'] };
  }
  if ((m.volatileStatus ?? 0) & MUST_RECHARGE) {
    m.volatileStatus = (m.volatileStatus! & ~MUST_RECHARGE) >>> 0;
    return { blocked: 'recharging', events: [...events, 'Recharges'] };
  }
  if ((m.volatileStatus ?? 0) & 8) {
    m.volatileStatus = (m.volatileStatus! & ~8) >>> 0;
    return { blocked: 'flinched', events: [...events, 'Flinches'] };
  }
  const confusion = confusionCount(m),
    unknown = m.confusionTurnsElapsed;
  let confused = false;
  if (confusion > 0) {
    setConfusion(m, confusion - 1);
    if (confusion === 1) events.push('Snaps out of confusion');
    else confused = true;
  } else if (unknown !== undefined) {
    if (selected.confusion === 'snapOut') {
      if (snapOutChance(unknown) === 0)
        return fail("Confusion can't end on its first turn.");
      delete m.confusionTurnsElapsed;
      events.push('Snaps out of confusion');
    } else {
      countUnknownConfusion(m);
      confused = true;
    }
  }
  if (confused) {
    if (selected.confusion === 'selfHit') {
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
  if ((m.volatileStatus ?? 0) & INFATUATED) {
    if (selected.infatuation === 'blocked')
      return { blocked: 'infatuation', events: [...events, 'Immobilized by love'] };
    if (selected.infatuation !== 'act') return fail('Choose an infatuation outcome.');
  }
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
    if (
      base.activation.thaw === false ||
      (m.volatileStatus ?? 0) & (MUST_RECHARGE | 8) ||
      loafsThisTurn(m, m.firstTurn !== false)
    ) {
      choices.push(base);
      continue;
    }
    // The action resolver applies wake/thaw before accuracy, crits and damage.
    const confusion = confusionCount(m),
      unknown = confusion === 0 && m.confusionTurnsElapsed !== undefined;
    const snap = unknown ? snapOutChance(m.confusionTurnsElapsed!) : 0;
    const afterConfusion: ActivationChoice[] = [];
    if (snap > 0)
      afterConfusion.push({
        activation: { ...base.activation, confusion: 'snapOut' },
        probability: base.probability * snap,
      });
    if (snap < 1) {
      if (confusion > 1 || unknown) {
        const chance = CONFUSION_SELF_HIT,
          stays = base.probability * (1 - snap);
        const rolls = confusionDamageRolls(b, side);
        // Include one unresolved self-hit choice when special modifiers are not supported.
        for (let i = 0; i < (rolls ? 16 : 1); i++)
          choices.push({
            activation: { ...base.activation, confusion: 'selfHit', selfHitRollIndex: i },
            probability: (stays * chance) / (rolls ? 16 : 1),
          });
        afterConfusion.push({
          activation: { ...base.activation, confusion: 'act' },
          probability: stays * (1 - chance),
        });
      } else afterConfusion.push(base);
    }
    const acting: ActivationChoice[] = [];
    for (const next of afterConfusion) {
      if (m.status === 'par') {
        choices.push({
          activation: { ...next.activation, paralysis: 'blocked' },
          probability: next.probability / 4,
        });
        acting.push({
          activation: { ...next.activation, paralysis: 'act' },
          probability: (next.probability * 3) / 4,
        });
      } else acting.push(next);
    }
    for (const choice of acting) {
      if (!((m.volatileStatus ?? 0) & INFATUATED)) choices.push(choice);
      else
        choices.push(
          { activation: { ...choice.activation, infatuation: 'blocked' }, probability: choice.probability / 2 },
          { activation: { ...choice.activation, infatuation: 'act' }, probability: choice.probability / 2 },
        );
    }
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
