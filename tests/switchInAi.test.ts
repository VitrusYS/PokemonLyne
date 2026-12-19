// R&B post-KO switch-in AI: scores from the Post-KO Switch-in AI sheet; a Pokémon is only named when it wins
// under every damage roll and every reading of the sheet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { switchInPrediction } from '../src/switchInAi';

const mon = (species: string, level: number, moves: string[], extra: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level, moves, pp: moves.map(() => 10), ...extra });
const battle = (player: Mon, foes: Mon[], extra: Partial<Battle> = {}): Battle => ({
  mode: 'rnb', turn: 1, team: [player], foes, box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: false,
  trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...extra,
} as unknown as Battle);
const fainted = (m: Mon) => ({ ...m, hp: 0 });

const pikachu = () => mon('Pikachu', 30, ['Thunderbolt', 'Quick Attack']);

test('a faster Pokémon that OHKOs (+5) beats one that is slower and OHKO’d (−1)', () => {
  const b = battle(pikachu(), [fainted(mon('Zigzagoon', 30, ['Tackle'])), mon('Magikarp', 10, ['Splash']), mon('Garchomp', 80, ['Earthquake'])]);
  const p = switchInPrediction(b, 0)!;
  assert.equal(p.sure, true, JSON.stringify(p));
  assert.equal(p.sure && p.index, 2);
  const chomp = p.scores.find((s) => s.index === 2)!;
  assert.deepEqual([chomp.min, chomp.max], [5, 5]);
  const karp = p.scores.find((s) => s.index === 1)!;
  assert.deepEqual([karp.min, karp.max], [-1, -1]);
});

test('ties go to the first Pokémon in party order', () => {
  const b = battle(pikachu(), [fainted(mon('Zigzagoon', 30, ['Tackle'])), mon('Garchomp', 80, ['Earthquake']), mon('Garchomp', 80, ['Earthquake'])]);
  const p = switchInPrediction(b, 0)!;
  assert.equal(p.sure && p.index, 1);
});

test('the fainted (leaving) Pokémon is never picked, and no choice means no prediction', () => {
  const b = battle(pikachu(), [fainted(mon('Garchomp', 80, ['Earthquake'])), mon('Magikarp', 10, ['Splash'])]);
  const p = switchInPrediction(b, 0)!;
  assert.equal(p.sure && p.index, 1);
  assert.equal(switchInPrediction(battle(pikachu(), [fainted(mon('Magikarp', 10, ['Splash']))]), 0), null);
});

test('Ditto scores +2, over a Pokémon that only outspeeds (+1)', () => {
  const b = battle(pikachu(), [fainted(mon('Zigzagoon', 30, ['Tackle'])), mon('Jolteon', 30, ['Growl']), mon('Ditto', 30, ['Transform'])]);
  const p = switchInPrediction(b, 0)!;
  assert.deepEqual(p.scores.map((s) => [s.species, s.min, s.max]), [['Jolteon', 1, 1], ['Ditto', 2, 2]]);
  assert.equal(p.sure && p.index, 2);
});

test('Wobbuffet: +2, but −1 when slower and OHKO’d', () => {
  const safe = switchInPrediction(battle(mon('Pikachu', 30, ['Growl']), [fainted(mon('Zigzagoon', 30, ['Tackle'])), mon('Wobbuffet', 30, ['Counter', 'Mirror Coat'])]), 0)!;
  assert.deepEqual([safe.scores[0].min, safe.scores[0].max], [2, 2]);
  const dead = switchInPrediction(battle(mon('Garchomp', 100, ['Earthquake']), [fainted(mon('Zigzagoon', 30, ['Tackle'])), mon('Wobbuffet', 10, ['Splash'])]), 0)!;
  assert.deepEqual([dead.scores[0].min, dead.scores[0].max], [-1, -1]);
});

test('a speed tie counts as faster for the AI', () => {
  const b = battle(mon('Pikachu', 30, ['Growl']), [fainted(mon('Zigzagoon', 30, ['Tackle'])), mon('Pikachu', 30, ['Growl'])]);
  const p = switchInPrediction(b, 0)!;
  assert.deepEqual([p.scores[0].min, p.scores[0].max], [1, 1]);
});

test('when the damage roll decides, nothing is named: the possible Pokémon are listed', () => {
  // Ditto (+2, first in party) against a Machamp whose best roll OHKOs (+4) and worst doesn't (+2: it wins only with the roll).
  let found: ReturnType<typeof switchInPrediction> = null;
  for (let level = 10; level <= 60 && !found; level++) {
    const b = battle(mon('Pikachu', 30, ['Growl']), [fainted(mon('Zigzagoon', 30, ['Tackle'])), mon('Ditto', 30, ['Transform']), mon('Machamp', level, ['Close Combat'], { nature: 'Jolly' })]);
    const p = switchInPrediction(b, 0)!;
    const champ = p.scores.find((s) => s.index === 2);
    if (champ && champ.min < champ.max && champ.max >= 4) found = p;
  }
  assert.ok(found, 'a roll-dependent level exists');
  assert.equal(found!.sure, false);
  assert.ok(!found!.sure && found!.candidates.includes(2) && found!.reason.includes('roll'));
});

test('Trick Room makes speed uncertain to the AI', () => {
  const b = battle(pikachu(), [fainted(mon('Zigzagoon', 30, ['Tackle'])), mon('Jolteon', 30, ['Growl'])], { trickRoom: true });
  const p = switchInPrediction(b, 0)!;
  assert.ok(p.scores[0].min < p.scores[0].max);
});

test('after the AI’s Eject Button, the turn names the switch-in AI’s pick when it’s certain', async () => {
  const { resolveTurn } = await import('../src/turns');
  const act = (move: string) => ({ move, outcome: 'min' as const, critical: false, manualDamage: 0, note: '' });
  const b = battle(mon('Pikachu', 30, ['Tackle']), [mon('Snorlax', 30, ['Splash'], { item: 'Eject Button' }), mon('Magikarp', 10, ['Splash']), mon('Garchomp', 80, ['Earthquake'])]);
  const r = resolveTurn(b, { player: act('Tackle'), foe: act('Splash'), first: 'player', remaining: {} });
  assert.match(r.events.map((e) => e.text).join('\n'), /Eject Button switches it out · the switch-in AI sends Garchomp/);
});
