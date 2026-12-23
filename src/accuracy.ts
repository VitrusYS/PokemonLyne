// Chance that a move hits, as pokeemerald-expansion 1.6.0 works it out (AccuracyCalcHelper + GetTotalAccuracy in
// battle_script_commands.c). Run & Bun's own accuracy values live in src/data/move-rng.json (0 = never misses);
// R&B's one rule change here (Move Changes: Thunder Wave never misses when an Electric type uses it) is in
// RNB_ACCURACY_RULES. A planned turn never assumes a miss: the chance is shown and the player picks it.
import moveFacts from './data/move-rng.json';
import { generation, pokemon, OHKO_MOVES, type Battle, type Mon } from './engine';
import { isConfused } from './actionChance';

/** Run & Bun accuracy changes from the Move Changes sheet (game-specific; keep them here). */
export const RNB_ACCURACY_RULES = {
  /** Moves that never miss when the user has this type. Toxic is the Gen 6+ rule every game uses. */
  sureHitForType: { 'Thunder Wave': 'Electric', Toxic: 'Poison' } as Record<string, string>,
};

/** Accuracy stage multipliers −6 … +6 (expansion gAccuracyStageRatios). */
const STAGE_RATIOS: [number, number][] = [[33, 100], [36, 100], [43, 100], [50, 100], [60, 100], [75, 100], [1, 1], [133, 100], [166, 100], [2, 1], [233, 100], [133, 50], [3, 1]];

const keyOf = (move: string) => move.toLowerCase().replace(/[^a-z0-9]/g, '');
const holds = (m: Mon, item: string, b: Battle) => m.item === item && !m.itemSuppressed && m.ability !== 'Klutz' && !b.magicRoom;

export type HitOdds = { chance: number; why: string };

/**
 * The chance (0–1) that `move` from `user` hits `target`, with the reasons that changed it. Undefined when the move
 * never misses here (accuracy 0, No Guard, weather, Toxic from a Poison type …), for one-hit KO moves (worked out
 * with their own rule in engine.damage) and for moves that don't target the opponent. `out` are the Pokémon on the
 * field (for Cloud Nine / Air Lock and an ally's Victory Star); `targetMoved` says whether the target already moved
 * this turn (Zoom Lens).
 */
export function hitOdds(b: Battle, user: Mon, target: Mon, move: string, opts: { out?: Mon[]; ally?: Mon; targetMoved?: boolean } = {}): HitOdds | undefined {
  if (!user || !target || !move || OHKO_MOVES.includes(move)) return undefined;
  const base = (moveFacts as Record<string, { accuracy?: number }>)[keyOf(move)]?.accuracy;
  if (!base) return undefined;
  const data: any = generation(b.mode).moves.get(keyOf(move) as any);
  if (!data || ['self', 'allySide', 'allyTeam', 'adjacentAlly', 'adjacentAllyOrSelf', 'all', 'foeSide', 'allies'].includes(data.target)) return undefined;
  const types = (m: Mon) => pokemon(m, b.mode).types as string[];
  const sure = RNB_ACCURACY_RULES.sureHitForType[move];
  if (sure && types(user).includes(sure)) return undefined;
  if (user.ability === 'No Guard' || target.ability === 'No Guard') return undefined;
  const out = opts.out ?? [user, target];
  const weather = out.some((m) => m && m.hp > 0 && ['Cloud Nine', 'Air Lock'].includes(m.ability)) ? '' : b.weather;
  const umbrella = holds(target, 'Utility Umbrella', b);
  const rain = !umbrella && ['Rain', 'Heavy Rain'].includes(weather), sun = !umbrella && ['Sun', 'Harsh Sunshine'].includes(weather);
  const stormMove = move === 'Thunder' || move === 'Hurricane';
  if (stormMove && rain) return undefined;
  if (move === 'Blizzard' && weather === 'Hail') return undefined;
  const why: string[] = [];
  // Stages: Keen Eye / Unaware (attacker) and Chip Away / Sacred Sword / Darkest Lariat ignore evasion; an Unaware
  // target ignores accuracy; Miracle Eye ignores evasion altogether.
  let acc = user.accuracy ?? 0, eva = target.evasion ?? 0;
  if (['Unaware', 'Keen Eye'].includes(user.ability) && eva) { why.push(`${user.ability} ignores evasion`); eva = 0; }
  if (['Chip Away', 'Sacred Sword', 'Darkest Lariat'].includes(move) && eva) { why.push(`${move} ignores evasion`); eva = 0; }
  if (target.ability === 'Unaware' && acc) { why.push('Unaware ignores accuracy'); acc = 0; }
  if (target.miracleEyed) eva = 0;
  const stage = Math.max(-6, Math.min(6, acc - eva));
  if (stage) why.push(`accuracy ${stage > 0 ? '+' : ''}${stage}`);
  let moveAcc = base;
  if (stormMove && sun) { moveAcc = 50; why.push('50% in sun'); }
  if (target.ability === 'Wonder Skin' && data.category === 'Status' && moveAcc > 50) { moveAcc = 50; why.push('Wonder Skin'); }
  const [num, den] = STAGE_RATIOS[stage + 6];
  let calc = Math.floor((num * moveAcc) / den);
  const scale = (pctOf: number, label: string) => { calc = Math.floor((calc * pctOf) / 100); why.push(label); };
  if (user.ability === 'Compound Eyes') scale(130, 'Compound Eyes');
  else if (user.ability === 'Victory Star') scale(110, 'Victory Star');
  else if (user.ability === 'Hustle' && data.category === 'Physical') scale(80, 'Hustle');
  if (target.ability === 'Sand Veil' && weather === 'Sand') scale(80, 'Sand Veil');
  else if (target.ability === 'Snow Cloak' && weather === 'Hail') scale(80, 'Snow Cloak');
  else if (target.ability === 'Tangled Feet' && isConfused(target)) scale(50, 'Tangled Feet');
  if (opts.ally && opts.ally.hp > 0 && opts.ally.ability === 'Victory Star') scale(110, "partner's Victory Star");
  if (holds(user, 'Wide Lens', b)) scale(110, 'Wide Lens');
  else if (holds(user, 'Zoom Lens', b) && opts.targetMoved) scale(120, 'Zoom Lens');
  if (holds(target, 'Bright Powder', b) || holds(target, 'Lax Incense', b)) scale(90, target.item);
  if (b.gravity) scale(500 / 3, 'Gravity');
  if (calc >= 100) return undefined;
  return { chance: Math.max(0, calc) / 100, why: why.join(', ') };
}
