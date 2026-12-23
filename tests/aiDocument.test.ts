// The AI's move scores against Run & Bun's AI Document (1.07): the cases where the bundled model differed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { aiInputs, automaticAIOptions, predictEnemyMoves } from '../src/aiPrediction';
import { generateMoveDist } from '../vendor/run-and-bun/src/ai';

const settings = { options: {}, excluded: [] as number[], acceptUnknown: false };
const mon = (species: string, level: number, moves: string[], extra: Record<string, unknown> = {}) =>
  makeMon(species, 'rnb', { level, moves, ...extra });
const battle = (own: Mon, foe: Mon, field: Partial<Battle> = {}): Battle => ({
  mode: 'rnb', turn: 1, team: [own, mon('Zigzagoon', 5, ['Tackle'])], foes: [foe, mon('Zigzagoon', 5, ['Tackle'])], box: [], active: 0, opponent: 0,
  weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...field,
} as unknown as Battle);
/** The chance of each score the AI can give `move` (summed over the other moves' scores). */
function scores(b: Battle, move: string, options: Record<string, unknown> = {}) {
  const { damageResults, options: base } = aiInputs(b, settings);
  const table = generateMoveDist(damageResults, { ...base, ...options, lyneReturnScores: true }) as unknown as { key: string; value: number }[];
  const out: Record<number, number> = {};
  for (const { key, value } of table) {
    const part = key.split('/').find((p) => p.startsWith(move + ':'))!;
    const score = Number(part.split(':')[1]);
    out[score] = (out[score] ?? 0) + value;
  }
  for (const k of Object.keys(out)) out[+k] = Math.round(out[+k] * 1000) / 1000;
  return out;
}

test('Terrain moves: only the terrain already up is useless (+8 with another terrain up)', () => {
  const b = battle(mon('Snorlax', 30, ['Tackle']), mon('Indeedee', 30, ['Psychic Terrain', 'Tackle']), { terrain: 'Grassy' });
  assert.deepEqual(scores(b, 'Psychic Terrain'), { 8: 1 });
  const same = battle(mon('Snorlax', 30, ['Tackle']), mon('Indeedee', 30, ['Psychic Terrain', 'Tackle']), { terrain: 'Psychic' });
  assert.ok(Object.keys(scores(same, 'Psychic Terrain')).every((k) => +k < 0));
});

test('Thunder Wave: +8 when the AI has a move that flinches (AI Document: "Hex or a move that flinches")', () => {
  // A faster AI (no speed incentive), no Hex: only the flinching Bite gives the +8; then −1 half the time.
  const b = battle(mon('Snorlax', 30, ['Tackle']), mon('Jolteon', 30, ['Thunder Wave', 'Bite']));
  assert.deepEqual(scores(b, 'Thunder Wave'), { 7: 0.5, 8: 0.5 });
  const plain = battle(mon('Snorlax', 30, ['Tackle']), mon('Jolteon', 30, ['Thunder Wave', 'Thunderbolt']));
  assert.deepEqual(scores(plain, 'Thunder Wave'), { 6: 0.5, 7: 0.5 });
});

test('Toxic: +2 (38% of the time) with Venoshock when your Pokémon has no damaging move', () => {
  const b = battle(mon('Chansey', 30, ['Growl']), mon('Seviper', 30, ['Toxic', 'Venoshock']));
  assert.deepEqual(scores(b, 'Toxic'), { 6: 0.62, 8: 0.38 });
});

test('Nasty Plot: +1 when you can\'t 3HKO it, +1 more when it is faster; −1 at +2 Sp. Atk or higher', () => {
  const b = battle(mon('Zigzagoon', 10, ['Tackle']), mon('Gengar', 50, ['Nasty Plot', 'Shadow Ball']));
  assert.deepEqual(scores(b, 'Nasty Plot'), { 8: 1 });
  const boosted = battle(mon('Zigzagoon', 10, ['Tackle']), mon('Gengar', 50, ['Nasty Plot', 'Shadow Ball'], { boosts: { atk: 0, def: 0, spa: 2, spd: 0, spe: 0 } }));
  assert.deepEqual(scores(boosted, 'Nasty Plot'), { 7: 1 });
});

test('Cosmic Power: +2 (95%) while Defense or Sp. Def is below +2', () => {
  const boosts = { atk: 0, def: 2, spa: 0, spd: 0, spe: 0 };
  const b = battle(mon('Zigzagoon', 10, ['Tackle']), mon('Clefable', 50, ['Cosmic Power', 'Moonblast'], { boosts }));
  assert.deepEqual(scores(b, 'Cosmic Power'), { 6: 0.05, 8: 0.95 });
});

test('Rest: +1 with Shed Skin when the AI decides to recover', () => {
  // Slower AI below 50%: it recovers for sure → 5 + 2 + 1 (Shed Skin).
  const b = battle(mon('Jolteon', 50, ['Tackle']), mon('Seviper', 30, ['Rest', 'Bite'], { ability: 'Shed Skin', hp: 40 }));
  assert.deepEqual(scores(b, 'Rest'), { 8: 1 });
});

test('Morning Sun in sun counts 67% healing: a hit worth 79% means it shouldn\'t recover', () => {
  // Faster Espeon at half HP; Tyranitar's Crunch does up to 79% of its max HP — more than the 67% it would heal.
  const b = battle(mon('Tyranitar', 28, ['Crunch']), mon('Espeon', 40, ['Morning Sun', 'Psychic'], { hp: 50 }), { weather: 'Sun' });
  assert.deepEqual(scores(b, 'Morning Sun'), { 5: 1 });
});

test('the AI still picks its highest score when every score is negative', () => {
  const b = battle(mon('Snorlax', 30, ['Tackle']), mon('Skarmory', 30, ['Stealth Rock', 'Spikes']), { playerSide: { isSR: true, spikes: 3 } } as Partial<Battle>);
  const r = predictEnemyMoves(b, settings);
  assert.ok(Math.abs(r.moves.reduce((a, m) => a + m.probability, 0) - 1) < 1e-6);
});

test('Protect: the conditions it checks (curse, infatuation, Perish Song, Leech Seed, Yawn) are read from the battle', () => {
  const seeded = battle(mon('Snorlax', 30, ['Tackle'], { yawnTurnsRemaining: 1 }), mon('Kubfu', 30, ['Protect', 'Brick Break']), { foeSide: { isSeeded: true } } as Partial<Battle>);
  const o = automaticAIOptions(seeded);
  assert.equal(o.protectDisincentiveAiOpt, true);
  assert.equal(o.protectIncentiveAiOpt, true);
  const detect = battle(mon('Snorlax', 30, ['Tackle']), mon('Kubfu', 30, ['Detect', 'Brick Break'], { previousMove: 'Detect' }));
  assert.equal(automaticAIOptions(detect).protectLastAiOpt, true);
});
