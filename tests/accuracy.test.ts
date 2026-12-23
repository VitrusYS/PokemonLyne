// Hit chance (rnb-missing E4): pokeemerald-expansion 1.6.0 AccuracyCalcHelper + GetTotalAccuracy, R&B accuracy data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { hitOdds } from '../src/accuracy';

const act = (move: string, extra: Partial<TurnAction> = {}): TurnAction => ({ move, outcome: 'max', critical: false, manualDamage: 0, note: '', ...extra } as TurnAction);
const mon = (species: string, level: number, moves: string[], extra: Record<string, unknown> = {}) =>
  makeMon(species, 'rnb', { level, moves, pp: moves.map(() => 10), ...extra });
const battle = (team: Mon[], foes: Mon[], field: Partial<Battle> = {}): Battle => ({
  mode: 'rnb', turn: 1, team, foes, box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: false,
  trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...field,
} as unknown as Battle);
const turn = (b: Battle, p: TurnAction, f: TurnAction) => {
  const r = resolveTurn(b, { player: p, foe: f, first: 'auto', remaining: {} });
  assert.equal(r.error, undefined, r.error);
  return r;
};
const texts = (r: { events: { text: string }[] }) => r.events.map((e) => e.text).join('\n');
const odds = (user: Mon, target: Mon, move: string, field: Partial<Battle> = {}, opts = {}) => hitOdds(battle([user], [target], field), user, target, move, opts)?.chance;

test('base accuracy, never-miss moves, stages and the stage table', () => {
  const user = () => mon('Gengar', 50, ['Hypnosis']), target = () => mon('Snorlax', 50, ['Splash']);
  assert.equal(odds(user(), target(), 'Hypnosis'), 0.7);
  assert.equal(odds(user(), target(), 'Tackle'), undefined); // 100%
  assert.equal(odds(user(), target(), 'Aerial Ace'), undefined); // never misses
  assert.equal(odds(user(), target(), 'Swords Dance'), undefined); // not aimed at the target
  assert.equal(odds(user(), target(), 'Fissure'), undefined); // one-hit KO moves have their own rule
  assert.equal(odds(user(), Object.assign(target(), { evasion: 1 }), 'Hypnosis'), 0.52); // R&B Hypnosis 70 × 75/100
  assert.equal(odds(Object.assign(user(), { accuracy: -1 }), target(), 'Stone Edge'), 0.63); // R&B Stone Edge 85 × 75/100
  assert.equal(odds(Object.assign(user(), { accuracy: 1 }), target(), 'Stone Edge'), undefined); // 113 → sure
  assert.equal(odds(Object.assign(user(), { accuracy: 2 }), Object.assign(target(), { evasion: 6 }), 'Hypnosis'), 0.3); // −4: 70 × 43/100
  // Keen Eye / Unaware ignore the target's evasion; an Unaware target ignores the user's accuracy.
  assert.equal(odds(Object.assign(user(), { ability: 'Keen Eye' }), Object.assign(target(), { evasion: 2 }), 'Hypnosis'), 0.7);
  assert.equal(odds(Object.assign(user(), { accuracy: 1 }), Object.assign(target(), { ability: 'Unaware' }), 'Hypnosis'), 0.7);
  assert.equal(odds(user(), Object.assign(target(), { evasion: 3 }), 'Sacred Sword'), undefined);
});

test('abilities, items, weather and Gravity change the hit chance', () => {
  const user = (extra = {}) => mon('Clefairy', 50, ['Sleep Powder'], extra), target = (extra = {}) => mon('Snorlax', 50, ['Splash'], extra);
  assert.equal(odds(user({ ability: 'Compound Eyes' }), target(), 'Sleep Powder'), undefined); // R&B 80 × 1.3 → sure
  assert.equal(odds(user({ ability: 'Compound Eyes' }), target(), 'Hypnosis'), 0.91);
  assert.equal(odds(user({ ability: 'Hustle' }), target(), 'Stone Edge'), 0.68); // physical × 0.8
  assert.equal(odds(user({ ability: 'Hustle' }), target(), 'Hypnosis'), 0.7); // not physical
  assert.equal(odds(user({ item: 'Wide Lens' }), target(), 'Hypnosis'), 0.77);
  assert.equal(odds(user({ item: 'Zoom Lens' }), target(), 'Hypnosis', {}, { targetMoved: true }), 0.84);
  assert.equal(odds(user({ item: 'Zoom Lens' }), target(), 'Hypnosis'), 0.7);
  assert.equal(odds(user(), target({ item: 'Bright Powder' }), 'Thunder'), 0.72);
  assert.equal(odds(user(), target({ ability: 'Sand Veil' }), 'Thunderbolt', { weather: 'Sand' }), 0.8);
  assert.equal(odds(user(), target({ ability: 'Sand Veil' }), 'Thunderbolt'), undefined);
  assert.equal(odds(user(), target({ ability: 'Snow Cloak' }), 'Hypnosis', { weather: 'Hail' }), 0.56);
  assert.equal(odds(user(), target({ ability: 'Wonder Skin' }), 'Thunder Wave'), 0.5);
  assert.equal(odds(user(), target(), 'Hypnosis', { gravity: true }), undefined); // 70 × 5/3
  assert.equal(odds(user(), target(), 'Thunder', { weather: 'Rain' }), undefined);
  assert.equal(odds(user(), target(), 'Hurricane', { weather: 'Sun' }), 0.5);
  assert.equal(odds(user(), target({ item: 'Utility Umbrella' }), 'Thunder', { weather: 'Rain' }), 0.8);
  assert.equal(odds(user(), target(), 'Blizzard', { weather: 'Hail' }), undefined);
  assert.equal(odds(user(), target(), 'Thunder', { weather: 'Rain' }, { out: [user({ ability: 'Cloud Nine' })] }), 0.8);
  assert.equal(odds(user({ ability: 'No Guard' }), target(), 'Dynamic Punch'), undefined);
  assert.equal(odds(user(), target({ ability: 'No Guard' }), 'Dynamic Punch'), undefined);
});

test('Run & Bun: Thunder Wave never misses for an Electric user; Toxic never misses for a Poison user', () => {
  const target = mon('Snorlax', 50, ['Splash']);
  assert.equal(odds(mon('Pikachu', 50, ['Thunder Wave']), target, 'Thunder Wave'), undefined);
  assert.equal(odds(mon('Clefairy', 50, ['Thunder Wave']), target, 'Thunder Wave'), 0.9);
  assert.equal(odds(mon('Nidorina', 50, ['Toxic']), target, 'Toxic'), undefined);
  assert.equal(odds(mon('Clefairy', 50, ['Toxic']), target, 'Toxic'), 0.9);
});

test('planned turns show the hit chance, plan a hit, and miss only when the player picks it', () => {
  const b = () => battle([mon('Gengar', 50, ['Hypnosis'], { item: 'Blunder Policy' })], [mon('Snorlax', 50, ['Splash'])]);
  const planned = turn(b(), act('Hypnosis'), act('Splash'));
  assert.match(texts(planned), /Gengar's Hypnosis: 70% chance to hit · a hit is planned\./);
  assert.equal(planned.battle.foes[0].status, 'slp');
  const missed = turn(b(), act('Hypnosis', { assume: { miss: true } }), act('Splash'));
  assert.match(texts(missed), /Gengar uses Hypnosis · misses, 0 damage · chosen; 70% chance to hit\./);
  assert.equal(missed.battle.foes[0].status, '');
  assert.equal(missed.battle.team[0].boosts.spe, 2); // Blunder Policy after a miss
  // A move that can't miss ignores the pick.
  const sure = turn(battle([mon('Gengar', 50, ['Sludge Bomb'])], [mon('Snorlax', 50, ['Splash'])]), act('Sludge Bomb', { assume: { miss: true } }), act('Splash'));
  assert.doesNotMatch(texts(sure), /miss/);
  assert.ok(sure.battle.foes[0].hp < 100);
});

test('Triple Axel: each hit checks accuracy; 3 hits are planned, fewer only when picked, and the damage follows the count', () => {
  const b = () => battle([mon('Weavile', 50, ['Triple Axel'])], [mon('Snorlax', 50, ['Splash'])]);
  const full = turn(b(), act('Triple Axel'), act('Splash'));
  assert.match(texts(full), /Triple Axel hits 1–3 times \(1: 10%, 2: 9%, 3: 81% once the first hit lands; each hit checks accuracy\) · planned as 3\./);
  assert.match(texts(full), /Weavile's Triple Axel: 90% chance to hit/);
  const lost = (r: { battle: Battle }) => 100 - r.battle.foes[0].hp;
  const two = turn(b(), act('Triple Axel', { assume: { hits: 2 } }), act('Splash'));
  assert.match(texts(two), /planned as 2 \(chosen\)/);
  const one = turn(b(), act('Triple Axel', { assume: { hits: 1 } }), act('Splash'));
  assert.ok(Math.abs(lost(two) / lost(full) - 0.5) < 0.06, `${lost(two)} vs ${lost(full)}`); // 20+40 of 20+40+60
  assert.ok(Math.abs(lost(one) / lost(full) - 1 / 6) < 0.04, `${lost(one)} vs ${lost(full)}`);
  // Skill Link: one accuracy check for all three hits.
  const link = turn(battle([mon('Weavile', 50, ['Triple Axel'], { ability: 'Skill Link' })], [mon('Snorlax', 50, ['Splash'])]), act('Triple Axel'), act('Splash'));
  assert.doesNotMatch(texts(link), /hits 1–3 times/);
});
