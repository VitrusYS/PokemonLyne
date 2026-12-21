// R&B post-KO switch-in AI: scores from the Post-KO Switch-in AI sheet, chances from the AI's random damage rolls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { chanceText, switchInPrediction } from '../src/switchInAi';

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
  assert.equal(p.sure, 2, JSON.stringify(p));
  assert.deepEqual(p.chances.map((c) => [c.species, chanceText(c)]), [['Magikarp', '0%'], ['Garchomp', '100%']]);
  const chomp = p.scores.find((s) => s.index === 2)!;
  assert.deepEqual([chomp.min, chomp.max], [5, 5]);
  const karp = p.scores.find((s) => s.index === 1)!;
  assert.deepEqual([karp.min, karp.max], [-1, -1]);
});

test('ties go to the first Pokémon in party order', () => {
  const b = battle(pikachu(), [fainted(mon('Zigzagoon', 30, ['Tackle'])), mon('Garchomp', 80, ['Earthquake']), mon('Garchomp', 80, ['Earthquake'])]);
  const p = switchInPrediction(b, 0)!;
  assert.equal(p.sure, 1);
});

test('the fainted (leaving) Pokémon is never picked, and no choice means no prediction', () => {
  const b = battle(pikachu(), [fainted(mon('Garchomp', 80, ['Earthquake'])), mon('Magikarp', 10, ['Splash'])]);
  const p = switchInPrediction(b, 0)!;
  assert.equal(p.sure, 1);
  assert.equal(switchInPrediction(battle(pikachu(), [fainted(mon('Magikarp', 10, ['Splash']))]), 0), null);
});

test('Ditto scores +2, over a Pokémon that only outspeeds (+1)', () => {
  const b = battle(pikachu(), [fainted(mon('Zigzagoon', 30, ['Tackle'])), mon('Jolteon', 30, ['Growl']), mon('Ditto', 30, ['Transform'])]);
  const p = switchInPrediction(b, 0)!;
  assert.deepEqual(p.scores.map((s) => [s.species, s.min, s.max]), [['Jolteon', 1, 1], ['Ditto', 2, 2]]);
  assert.equal(p.sure, 2);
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

test('when the damage roll decides, each Pokémon gets its chance from the rolls', () => {
  // Ditto (+2, first in party) against a Machamp whose high rolls OHKO (+4) and low rolls don't (+2: Ditto wins the tie).
  let found: ReturnType<typeof switchInPrediction> = null;
  for (let level = 10; level <= 60 && !found; level++) {
    const b = battle(mon('Pikachu', 30, ['Growl']), [fainted(mon('Zigzagoon', 30, ['Tackle'])), mon('Ditto', 30, ['Transform']), mon('Machamp', level, ['Close Combat'], { nature: 'Jolly' })]);
    const p = switchInPrediction(b, 0)!;
    if (p.sure === undefined && p.chances.length) found = p;
  }
  assert.ok(found, 'a roll-dependent level exists');
  const [ditto, champ] = found!.chances;
  assert.ok(ditto.max > 0 && champ.max > 0, JSON.stringify(found));
  assert.ok(Math.abs(ditto.max + champ.max - 1) < 1e-9);
  // Machamp's chance is the share of its 16 rolls that OHKO: a multiple of 1/16.
  assert.ok(Math.abs(champ.max * 16 - Math.round(champ.max * 16)) < 1e-9, String(champ.max));
});

test('the AI rolls each move on its own: two moves that each may OHKO give 1 − Π(1 − p)', async () => {
  const { damage } = await import('../src/engine');
  // Find a level where Machamp's two moves each OHKO on some rolls; the chance of any OHKO is 1 − Π(1 − p).
  for (let level = 10; level <= 70; level++) {
    const foe = mon('Machamp', level, ['Close Combat', 'Superpower'], { nature: 'Jolly' });
    const b = battle(mon('Pikachu', 30, ['Growl']), [fainted(mon('Zigzagoon', 30, ['Tackle'])), mon('Ditto', 30, ['Transform']), foe]);
    const view = { ...b, opponent: 2 } as Battle;
    const hp = 100 * 0 + (await import('../src/engine')).pokemon(b.team[0], 'rnb').originalCurHP;
    const ps = ['Close Combat', 'Superpower'].map((m) => damage(view, 'foe', m).rollOdds!.reduce((t, [v, q]) => (v >= hp ? t + q : t), 0));
    if (ps.every((x) => x > 0 && x < 1)) {
      const p = switchInPrediction(b, 0)!;
      const expected = 1 - (1 - ps[0]) * (1 - ps[1]);
      assert.ok(Math.abs(p.chances[1].max - expected) < 1e-9, `${p.chances[1].max} vs ${expected}`);
      return;
    }
  }
  assert.fail('no level where both moves OHKO on some rolls');
});

test('Focus Sash on your Pokémon: the AI may or may not count it, so the chance is a range', () => {
  // Slower Golem: OHKO and not OHKO'd → +4 beats Ditto; if the Sash counts, only "more damage" → +2 and Ditto (first) wins.
  const b = battle(mon('Pikachu', 30, ['Growl'], { item: 'Focus Sash' }), [fainted(mon('Zigzagoon', 30, ['Tackle'])), mon('Ditto', 30, ['Transform']), mon('Golem', 40, ['Earthquake'])]);
  const p = switchInPrediction(b, 0)!;
  const chomp = p.chances[1];
  assert.ok(chomp.min < chomp.max, JSON.stringify(p.chances));
  assert.equal(p.sure, undefined);
  assert.match(chanceText(chomp), /–/);
});

test('Trick Room makes speed uncertain to the AI', () => {
  const b = battle(pikachu(), [fainted(mon('Zigzagoon', 30, ['Tackle'])), mon('Jolteon', 30, ['Growl'])], { trickRoom: true });
  const p = switchInPrediction(b, 0)!;
  assert.ok(p.scores[0].min < p.scores[0].max);
  assert.equal(p.sure, 1, 'the only choice is still certain');
});

test('after the AI’s Eject Button, the turn names the switch-in AI’s pick when it’s certain', async () => {
  const { resolveTurn } = await import('../src/turns');
  const act = (move: string) => ({ move, outcome: 'min' as const, critical: false, manualDamage: 0, note: '' });
  const b = battle(mon('Pikachu', 30, ['Tackle']), [mon('Snorlax', 30, ['Splash'], { item: 'Eject Button' }), mon('Magikarp', 10, ['Splash']), mon('Garchomp', 80, ['Earthquake'])]);
  const r = resolveTurn(b, { player: act('Tackle'), foe: act('Splash'), first: 'player', remaining: {} });
  assert.match(r.events.map((e) => e.text).join('\n'), /Eject Button switches it out · the switch-in AI sends Garchomp/);
});

test('double battles: each AI slot looks at your Pokémon in the same slot; the partner out is never picked', () => {
  // Your slot 1 is Pikachu (OHKO'd by Garchomp), slot 2 a bulky Snorlax. The AI's slot 2 fainted.
  const team = [mon('Pikachu', 30, ['Thunderbolt']), mon('Snorlax', 60, ['Body Slam'])];
  const foes = [mon('Ditto', 30, ['Transform']), fainted(mon('Zigzagoon', 30, ['Tackle'])), mon('Garchomp', 50, ['Earthquake']), mon('Magikarp', 10, ['Splash'])];
  const b = battle(team[0], foes, { doubles: true, team, active: 0, active2: 1, opponent: 0, opponent2: 1, emptyFoe2: true } as Partial<Battle>);
  const p = switchInPrediction(b, 1)!;
  assert.ok(!p.chances.some((c) => c.index === 0), 'Ditto (out in slot 1) isn’t a choice');
  // Looking at Snorlax (same slot), not Pikachu.
  const chomp = p.scores.find((s) => s.index === 2)!;
  assert.ok(!/OHKOs you/.test(chomp.why), chomp.why);
});
