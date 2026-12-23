// Chances that decide whether a Pokémon acts, for planned turns. Nothing here is assumed: a
// planned turn keeps the status going until its end is guaranteed, unless the player picks
// the outcome. Run & Bun follows Gen 8 for these (Mechanic Changes: "assume Generation 8").
import { generation, type Battle, type Mon } from './engine';
import { moveEffects } from './moveEffects';
import { RNB_RULES } from './rnbRules';
import { FOCUS_ENERGY_BIT } from './changeMoves';
import { MOLD_BREAKERS } from './abilityTriggers';
import { CONFUSION_SELF_HIT, snapOutChance } from './actionChance';

/** Sleep counter set by a sleep move (expansion, Gen 5+): 2–4, one less per attempt to move; it wakes and acts at 0. */
const SLEEP_COUNTERS = [2, 3, 4];
export const THAW_CHANCE = 0.2;
export const FULL_PARA_CHANCE = 0.25;
export const INFATUATION_CHANCE = 0.5;
export { CONFUSION_SELF_HIT };

/** What the player chose for this turn's chances; anything left out keeps the status going. */
export type Assume = {
  wake?: boolean;
  thaw?: boolean;
  snapOut?: boolean;
  selfHit?: boolean;
  fullPara?: boolean;
  infatuated?: boolean;
  /** The move lands a critical hit (see critOdds). */
  crit?: boolean;
  /** A binding of unknown length was the 4-turn one: it ends this turn. */
  freed?: boolean;
  /** Quick Claw (20%) or Quick Draw (30%) went off: it moves first in its priority bracket. */
  movesFirst?: boolean;
  /** The target's Focus Band (10%) let it hang on with 1 HP. */
  focusBand?: boolean;
  /** A 2–5 hit move: how many times it hits. */
  hits?: number;
  /** A rampage (Outrage, Thrash …) on its second turn was the 2-turn one: it ends after this turn. */
  rampageEnds?: boolean;
  /** The move misses (see hitOdds in accuracy.ts). */
  miss?: boolean;
  /** The move's added effect happens (burn, paralysis, stat change …; see addedEffectOdds in effectOdds.ts). */
  effect?: boolean;
  /** The target flinches (the move's own chance, Stench or King's Rock; see flinchOdds). */
  flinch?: boolean;
  /** A contact ability's effect happens: "attacker:par", "defender:psn", "attacker:attract" … (see contactOptions). */
  contact?: string;
  /** Shed Skin cures its status at the end of this turn (1 in 3). */
  shedSkin?: boolean;
  /** Harvest regrows its berry at the end of this turn (50% outside sun). */
  harvest?: boolean;
  /** The target's Cursed Body disables this move (1 in 3). */
  cursedBody?: boolean;
  /** Tri Attack's added effect, one of the three: 'brn', 'par' or 'frz'. */
  triAttack?: string;
  /** Doubles: its Healer cures the partner's status at the end of this turn (30%). */
  healer?: boolean;
  /** Moody at the end of this turn: "up:down" stats (atk, def, spa, spd, spe, accuracy, evasion), e.g. "spe:def". */
  moody?: string;
  /** Doubles: it wins a Speed tie (50%) and moves before the Pokémon it ties with. */
  tieFirst?: boolean;
  /** Metronome: the move it calls (random; the player picks one to plan with). */
  metronome?: string;
};
export const ASSUME_KEYS = ['wake', 'thaw', 'snapOut', 'selfHit', 'fullPara', 'infatuated', 'crit', 'freed', 'movesFirst', 'focusBand', 'rampageEnds', 'miss', 'effect', 'flinch', 'shedSkin', 'harvest', 'cursedBody', 'healer', 'tieFirst'] as const;
/** A rampage lasts 2 or 3 turns, 1 in 2 each (expansion RNG_RAMPAGE_TURNS). */
export const RAMPAGE_END_CHANCE = 0.5;
/** Focus Band: 10% chance to hang on with 1 HP (expansion HOLD_EFFECT_FOCUS_BAND, param 10). */
export const FOCUS_BAND_CHANCE = 0.1;
/** King's Rock / Razor Fang: 10% flinch chance per hit, doubled by Serene Grace (expansion B_SERENE_GRACE_BOOST Gen 5+). */
export const KINGS_ROCK_CHANCE = 0.1;
/** A binding move's 4–5 turns: on its 4th end of turn the 4-turn binding (1 in 2) ends. */
export const BINDING_SHORT_CHANCE = 0.5;

export type SleepOdds = {
  /** Chance (0–1) it wakes up on this attempt to move. */
  wake: number;
  /** It wakes this turn for sure. */
  certain: boolean;
  /** At most this many more turns asleep, counting this one (0 when it surely wakes now). */
  maxLeft: number;
  /** The counter was read from the game, so the wake turn is exact. */
  known: boolean;
};

/** Sleep odds for this attempt to move; undefined when it isn't asleep. */
export function sleepOdds(mon: Pick<Mon, 'status' | 'sleepTurnsRemaining' | 'sleepTurnsElapsed' | 'ability'>): SleepOdds | undefined {
  if (mon.status !== 'slp') return undefined;
  const step = mon.ability === 'Early Bird' ? 2 : 1;
  if (mon.sleepTurnsRemaining !== undefined) {
    const attempts = Math.max(1, Math.ceil(mon.sleepTurnsRemaining / step));
    return { wake: attempts === 1 ? 1 : 0, certain: attempts === 1, maxLeft: attempts - 1, known: true };
  }
  // Unknown counter: which starting counters are still possible after the attempts already spent asleep.
  const tried = mon.sleepTurnsElapsed ?? 0;
  const wakesOn = SLEEP_COUNTERS.map((n) => Math.ceil(n / step)).filter((k) => k > tried);
  if (!wakesOn.length) return { wake: 1, certain: true, maxLeft: 0, known: false };
  const now = wakesOn.filter((k) => k === tried + 1).length / wakesOn.length;
  return { wake: now, certain: now === 1, maxLeft: Math.max(...wakesOn) - tried - 1, known: false };
}

/** Confusion odds for this attempt; undefined when it isn't confused. */
export function confusionOdds(mon: Pick<Mon, 'volatileStatus' | 'confusionTurnsElapsed'>, counter: number) {
  if (counter > 0) return { snapOut: counter === 1 ? 1 : 0, certain: counter === 1, maxLeft: counter - 1, known: true };
  if (mon.confusionTurnsElapsed === undefined) return undefined;
  const snap = snapOutChance(mon.confusionTurnsElapsed);
  return { snapOut: snap, certain: snap >= 1, maxLeft: Math.max(0, 4 - mon.confusionTurnsElapsed), known: false };
}

export const pct = (p: number) => `${Math.round(p * 100)}%`;

/**
 * Chance it moves first in its priority bracket: Quick Draw (30%, damaging moves) is rolled first, then Quick Claw
 * (20%) — both together 44% (expansion GetWhichBattlerFasterArgs). Undefined when neither applies.
 */
export function movesFirstOdds(quickDraw: boolean, quickClaw: boolean): { chance: number; why: string } | undefined {
  if (quickDraw && quickClaw) return { chance: 0.3 + 0.7 * 0.2, why: 'Quick Draw or Quick Claw' };
  if (quickDraw) return { chance: 0.3, why: 'Quick Draw' };
  if (quickClaw) return { chance: 0.2, why: 'Quick Claw' };
}

export type CritOdds = { chance: number; /** Stage 0–4, when a stage decides it. */ stage?: number; why: string };
const holds = (m: Mon, item: string, b: Battle) => m.item === item && !m.itemSuppressed && m.ability !== 'Klutz' && !b.magicRoom;

/**
 * Chance (0–1) that a damaging move lands a critical hit, as expansion's CalcCritChanceStageArgs with
 * Run & Bun's table (RNB_RULES.critChanceByStage). Undefined for status moves. A planned turn never
 * assumes the crit; the player picks it.
 */
export function critOdds(b: Battle, side: 'player' | 'foe', move: string): CritOdds | undefined {
  const user = side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  const target = side === 'player' ? b.foes[b.opponent] : b.team[b.active];
  const data: any = generation(b.mode).moves.get(move.toLowerCase().replace(/[^a-z0-9]/g, '') as any);
  if (!user || !target || !data || data.category === 'Status') return undefined;
  const targetSide = side === 'player' ? b.foeSide : b.playerSide;
  if ((targetSide as any)?.isLuckyChant) return { chance: 0, why: 'Lucky Chant stops critical hits' };
  // Battle Armor and the like also stop always-crit moves and Laser Focus (Gen 8, expansion 1.3.0 and the R&B
  // calculator; expansion 1.6.0 checks them later).
  if ((RNB_RULES.critBlockers as readonly string[]).includes(target.ability) && !MOLD_BREAKERS.includes(user.ability))
    return { chance: 0, why: `${target.ability} stops critical hits` };
  if (data.willCrit || user.laserFocusTurns || (user.ability === 'Merciless' && ['psn', 'tox'].includes(target.status)))
    return { chance: 1, why: data.willCrit ? `${move} always lands a critical hit` : user.laserFocusTurns ? 'Laser Focus' : 'Merciless vs a poisoned target' };
  const why: string[] = [];
  let stage = 0;
  const add = (n: number, label: string) => { stage += n; why.push(label); };
  if ((user.volatileStatus ?? 0) & FOCUS_ENERGY_BIT) add(2, 'Focus Energy');
  const ratio = moveEffects(move)?.critRatio ?? 1;
  if (ratio > 1) add(ratio - 1, `${move} is a high-crit move`);
  if (holds(user, 'Scope Lens', b) || holds(user, 'Razor Claw', b)) add(1, user.item);
  if (holds(user, 'Leek', b) && /^(Farfetch’d|Farfetch'd|Sirfetch’d|Sirfetch'd)/.test(user.species)) add(2, 'Leek');
  if (holds(user, 'Lucky Punch', b) && user.species === 'Chansey') add(2, 'Lucky Punch');
  if (user.ability === 'Super Luck') add(1, 'Super Luck');
  const table = RNB_RULES.critChanceByStage;
  stage = Math.min(stage, table.length - 1);
  return { chance: table[stage], stage, why: why.join(', ') };
}
