// Enemy AI odds in double battles (AI Document 1.07): the AI scores each of its moves against each of your
// Pokémon and picks the highest-scoring move and target; ties are random. Each target's scores come from the
// same model as single battles (rolled per target), with the doubles rules switched on; the tables for the
// two targets are combined into the chance of each move and target.
import { aiInputs, type PredictionSettings } from './aiPrediction';
import { generateMoveScores } from '../vendor/run-and-bun/src/ai';
import { battleSpeeds, generation, pokemon, type Battle, type Mon } from './engine';
import { grounded } from './battleEffects';
import { typeFactor } from './heldItems';
import { pairView, slotIndex } from './doubles';
import MOVE_TARGETS from './data/move-targets.json';

export type DoublesMoveOdds = {
  slot: number;
  name: string;
  probability: number;
  unavailable: boolean;
  /** Single-target moves: the chance per target (your slot 0 / 1). */
  targets?: Partial<Record<0 | 1, number>>;
  /** Chance it aims this move at its own partner (Weakness Policy plans, Fling, Role Play). */
  ally?: number;
};
export type DoublesPrediction = {
  enemies: { slot: 0 | 1; species: string; moves: DoublesMoveOdds[] }[];
  warnings: string[];
};

type Table = { scores: number[]; p: number }[];
const moveId = (m: string) => m.toLowerCase().replace(/[^a-z0-9]/g, '');
const kind = (m: string) => (MOVE_TARGETS as Record<string, string>)[moveId(m)] ?? 'selected';
const singleTarget = (m: string) => ['selected', 'random'].includes(kind(m));

/**
 * Chance of each (move, target) pair being picked: for every combination of the targets' score tables, the
 * highest score over all pairs wins; ties split evenly.
 */
export function combineTargets(tables: Table[], moves: number): number[][] {
  const out = Array.from({ length: moves }, () => tables.map(() => 0));
  const walk = (t: number, picked: Table, p: number) => {
    if (t === tables.length) {
      let best = -Infinity;
      const winners: [number, number][] = [];
      picked.forEach((row, ti) =>
        row.scores.forEach((score, m) => {
          if (score > best) {
            best = score;
            winners.length = 0;
          }
          if (score === best) winners.push([m, ti]);
        }),
      );
      for (const [m, ti] of winners) out[m][ti] += p / winners.length;
      return;
    }
    for (const row of tables[t]) walk(t + 1, [...picked, row], p * row.p);
  };
  walk(0, [], 1);
  return out;
}

/** A score that never wins: moves the AI doesn't aim at its partner. */
const NEVER = -1000;
const WP_PRIORITY = ['Shadow Sneak', 'Aqua Jet', 'Ice Shard'];
const PARTNER_POWER = ['Huge Power', 'Pure Power', 'Protean', 'Tough Claws'];
/** The AI Document's score for `move` aimed at the AI mon's own partner, or undefined when it never does that. */
export function partnerScore(b: Battle, enemy: Mon, partner: Mon | undefined, move: string): number | undefined {
  if (!partner || partner.hp <= 0) return undefined;
  const typeOf = (m: string) => generation(b.mode).moves.get(moveId(m) as any)?.type ?? 'Normal';
  const policy = partner.item === 'Weakness Policy' && !partner.itemSuppressed && partner.ability !== 'Klutz';
  const superEffective = (m: string) => typeFactor(b, enemy, partner, typeOf(m)) > 1;
  if (WP_PRIORITY.includes(move)) return policy && superEffective(move) ? 12 : undefined;
  if (move === 'Fling') return enemy.item === 'Salac Berry' && enemy.ability !== 'Klutz' ? (policy && superEffective(move) ? 12 : 9) : undefined;
  if (move === 'Role Play') return PARTNER_POWER.includes(partner.ability) && !PARTNER_POWER.includes(enemy.ability) ? 9 : -20;
  return undefined;
}

export function predictDoublesEnemyMoves(b: Battle, settings: PredictionSettings): DoublesPrediction {
  if (!b.doubles) throw new Error('Not a double battle.');
  if (b.mode !== 'rnb') throw new Error('Enemy AI estimates are only available for Run & Bun.');
  const foeIdx = ([0, 1] as const).map((s) => slotIndex(b, 'foe', s));
  const ownIdx = ([0, 1] as const).map((s) => slotIndex(b, 'player', s));
  const aliveFoe = ([0, 1] as const).filter((s) => foeIdx[s] !== undefined && b.foes[foeIdx[s]!].hp > 0);
  const aliveOwn = ([0, 1] as const).filter((s) => ownIdx[s] !== undefined && b.team[ownIdx[s]!].hp > 0);
  if (!aliveFoe.length || !aliveOwn.length) throw new Error('Select the active Pokémon.');
  const speedOf = (side: 'player' | 'foe', i: number) => {
    const view = side === 'player' ? pairView(b, i, foeIdx[aliveFoe[0]]!) : pairView(b, ownIdx[aliveOwn[0]]!, i);
    const [ps, fs] = battleSpeeds(view);
    return side === 'player' ? ps : fs;
  };
  // Tailwind / Trick Room: the AI mon or its partner is slower than any of your Pokémon out.
  const slowest = Math.min(...aliveFoe.map((s) => speedOf('foe', foeIdx[s]!)));
  const fastest = Math.max(...aliveOwn.map((s) => speedOf('player', ownIdx[s]!)));
  const doublesSlower = slowest < fastest;

  const predictOne = (aSlot: 0 | 1, partnerStatus: boolean) => {
    const enemy = b.foes[foeIdx[aSlot]!];
    const partnerSlot = (1 - aSlot) as 0 | 1;
    const partner: Mon | undefined = aliveFoe.includes(partnerSlot) ? b.foes[foeIdx[partnerSlot]!] : undefined;
    const types = (m: Mon) => (m.currentTypes ?? (pokemon(m, b.mode).types as string[]));
    const eqPartnerScore = !partner ? 0 : !grounded(b, partner) ? 2 : types(partner).some((t) => ['Fire', 'Poison', 'Electric', 'Rock'].includes(t)) ? -10 : -3;
    const stage = (n?: number) => n ?? 0;
    const coachingScore = partner && partner.ability !== 'Contrary'
      ? 6 + (stage(partner.boosts.atk) < 2 ? 1 - stage(partner.boosts.atk) : 0) + (stage(partner.boosts.def) < 2 ? 1 - stage(partner.boosts.def) : 0)
      : undefined;
    const extra = {
      doublesAiOpt: true,
      doublesSlowerAiOpt: doublesSlower,
      partnerStatusMoveAiOpt: partnerStatus,
      partnerHexAiOpt: !!partner?.moves.includes('Hex'),
      eqPartnerScore,
      ...(coachingScore !== undefined ? { coachingScore } : {}),
      spreadMoves: enemy.moves.filter((m) => ['foes', 'foesAndAlly'].includes(kind(m))),
    };
    let available: { slot: number; name: string }[] | undefined, slots: { slot: number; name: string; unavailable: boolean }[] = [];
    const tables: Table[] = [];
    for (const t of aliveOwn) {
      const view = pairView(b, ownIdx[t]!, foeIdx[aSlot]!);
      const inputs = aiInputs(view, settings, 'Doubles');
      if (available && inputs.available.map((m) => m.slot).join() !== available.map((m) => m.slot).join())
        throw new Error('The enemy’s usable moves differ between targets; odds are not shown.');
      available = inputs.available;
      slots = inputs.slots;
      tables.push(generateMoveScores(inputs.damageResults, { ...inputs.options, ...extra }));
    }
    // Moves aimed at its own partner (AI Document 1.07, special cases): a priority move on a Weakness Policy
    // partner it hits super effectively +12; Fling with a speed-raising berry +9 (+12 onto a Weakness Policy
    // partner it hits super effectively); Role Play +9 when the partner has Huge Power, Pure Power, Protean or
    // Tough Claws and the AI mon has none of them, else −20. Other moves are never aimed at the partner.
    const allyScores = available!.map((m) => partnerScore(b, enemy, partner, m.name));
    for (const table of tables)
      for (const row of table)
        available!.forEach((m, k) => {
          if (m.name === 'Role Play') row.scores[k] = -20;
        });
    if (partner && allyScores.some((x) => x !== undefined)) tables.push([{ scores: allyScores.map((x) => x ?? NEVER), p: 1 }]);
    const pairs = combineTargets(tables, available!.length);
    const total = pairs.flat().reduce((x, y) => x + y, 0);
    if (!Number.isFinite(total) || Math.abs(total - 1) > 0.0001)
      throw new Error('The AI model could not produce a complete distribution for this position. No percentages are shown.');
    return slots.map((m) => {
      const k = available!.findIndex((a) => a.slot === m.slot);
      const row = k < 0 ? [] : pairs[k];
      const probability = row.reduce((x, y) => x + y, 0);
      const ally = row[aliveOwn.length] ?? 0;
      const targets = !m.unavailable && singleTarget(m.name) && (aliveOwn.length > 1 || ally > 0)
        ? Object.fromEntries(aliveOwn.map((t, ti) => [t, row[ti] ?? 0])) as Partial<Record<0 | 1, number>>
        : undefined;
      return { ...m, probability: m.unavailable ? 0 : probability, ...(targets ? { targets } : {}), ...(ally > 0 && !m.unavailable ? { ally } : {}) };
    });
  };

  // The left enemy chooses first; the right one knows its partner's choice (Helping Hand / Follow Me
  // aren't used next to a partner's status move), so its odds mix both cases.
  const enemies: DoublesPrediction['enemies'] = [];
  let firstStatus = 0;
  for (const aSlot of aliveFoe) {
    const enemy = b.foes[foeIdx[aSlot]!];
    let moves: DoublesMoveOdds[];
    if (aSlot === aliveFoe[0] || aliveFoe.length === 1) {
      moves = predictOne(aSlot, false);
      const gen = generation(b.mode);
      firstStatus = moves.reduce((s, m) => s + (gen.moves.get(moveId(m.name))?.category === 'Status' ? m.probability : 0), 0);
    } else {
      const free = predictOne(aSlot, false), blocked = firstStatus > 0 ? predictOne(aSlot, true) : free;
      moves = free.map((m, i) => {
        const o = blocked[i];
        const mix = (x: number, y: number) => x * (1 - firstStatus) + y * firstStatus;
        const targets = m.targets && { ...Object.fromEntries(Object.entries(m.targets).map(([k, v]) => [k, mix(v!, o.targets?.[+k as 0 | 1] ?? 0)])) };
        const ally = mix(m.ally ?? 0, o.ally ?? 0);
        return { ...m, probability: mix(m.probability, o.probability), ...(targets ? { targets } : {}), ...(ally > 0 ? { ally } : {}) };
      });
    }
    enemies.push({ slot: aSlot, species: enemy.species, moves });
  }
  return {
    enemies,
    warnings: [
      'Double battles: each move is scored against each of your Pokémon and the best move and target wins (AI Document 1.07).',
      'Not included yet: Magnet Rise for Earthquake.',
      'Uses the bundled SylmarDev model with the doubles rules added; compatibility with this ROM’s exact AI is unverified.',
    ],
  };
}
