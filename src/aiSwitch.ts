// Run & Bun's mid-battle hard switch (AI Document 1.07, "Switch AI"), single battles only. The AI may switch
// when all of these hold:
//   1. every move it can use is ineffective (score −5 or lower: Encore, PP stalling, a Choice lock…);
//   2. a Pokémon in its party is faster than yours and not OHKO'd, or slower and not 2HKO'd — with the game's
//      bug: once it sees one faster Pokémon in party order, it treats every later one as faster too;
//   3. the Pokémon out is not below half HP.
// Then it switches half the time, to the Pokémon the post-KO switch-in AI picks among those that pass check 2.
import { battleSpeeds, damage, pokemon, type Battle } from './engine';
import { aiInputs, type PredictionSettings } from './aiPrediction';
import { generateMoveDist } from '../vendor/run-and-bun/src/ai';
import { switchInPrediction, type SwitchInPrediction } from './switchInAi';
import { escapeBlocked, trappingAbility } from './faintMoves';

export const HARD_SWITCH_CHANCE = 0.5;
export const INEFFECTIVE_SCORE = -5;

export type HardSwitch = {
  /** Chance (0–1) the AI switches out this turn, lowest and highest when a check depends on a damage roll. */
  min: number;
  max: number;
  /** Who it would send in (post-KO switch-in AI over the Pokémon that pass the check). */
  to: SwitchInPrediction | null;
  /** Party indexes that can be picked; `unsure` ones depend on a damage roll. */
  eligible: number[];
  unsure: number[];
};

/** Your Pokémon's best hit on the AI's Pokémon `index` (lowest and highest roll). */
function bestHit(b: Battle, index: number): { min: number; max: number } {
  const view = { ...b, opponent: index, emptyFoe: false } as Battle;
  let min = 0, max = 0;
  for (const move of b.team[b.active].moves.filter(Boolean)) {
    const r = damage(view, 'player', move);
    if (r.error || r.category === 'Status' || r.category === 'Manual') continue;
    min = Math.max(min, r.min);
    max = Math.max(max, r.max);
  }
  return { min, max };
}

/** The chance the AI hard-switches this turn, or null when it can't (doubles, a forced move, trapped, …). */
export function hardSwitchOdds(b: Battle, settings: PredictionSettings): HardSwitch | null {
  if (b.doubles || b.mode !== 'rnb') return null;
  const enemy = b.foes[b.opponent], own = b.team[b.active];
  if (!enemy || !own || enemy.hp <= 0 || own.hp <= 0) return null;
  // Check 3: not below half HP.
  const ai = pokemon(enemy, b.mode);
  if (ai.originalCurHP * 2 < ai.maxHP()) return null;
  if (escapeBlocked(b, enemy) || trappingAbility(b, enemy, own) || (enemy.trappedBy && !(ai.types as string[]).includes('Ghost')) || enemy.ingrained) return null;
  // Check 1: every usable move ineffective.
  let inputs;
  try {
    inputs = aiInputs(b, settings);
  } catch {
    return null;
  }
  const table = generateMoveDist(inputs.damageResults, { ...inputs.options, lyneReturnScores: true }) as unknown as { key: string; value: number }[];
  const ineffective = table.reduce((p, { key, value }) =>
    key.split('/').every((part) => Number(part.split(':')[1]) <= INEFFECTIVE_SCORE) ? p + value : p, 0);
  if (ineffective <= 0) return null;
  // Check 2, in party order with the "faster" bug.
  const eligible: number[] = [], unsure: number[] = [];
  let seenFaster = false;
  b.foes.forEach((m, i) => {
    if (i === b.opponent || !m || m.hp <= 0) return;
    const view = { ...b, opponent: i, emptyFoe: false } as Battle;
    const [ps, fs] = battleSpeeds(view);
    const reallyFaster = b.trickRoom ? fs <= ps : fs >= ps;
    const faster = seenFaster || reallyFaster;
    if (reallyFaster) seenFaster = true;
    const hp = pokemon(m, b.mode).originalCurHP;
    const hit = bestHit(b, i), hits = faster ? 1 : 2;
    if (hit.max * hits < hp) eligible.push(i);
    else if (hit.min * hits < hp) unsure.push(i);
  });
  if (!eligible.length && !unsure.length) return null;
  const chance = HARD_SWITCH_CHANCE * ineffective;
  return {
    min: eligible.length ? chance : 0,
    max: chance,
    to: switchInPrediction(b, b.opponent, [...eligible, ...unsure]),
    eligible,
    unsure,
  };
}
