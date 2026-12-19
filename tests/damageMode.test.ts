// Damage mode setting: High / Average / Low / Worst case pick the roll and hit count of planned turns.
import test from 'node:test';
import assert from 'node:assert/strict';
import { damage, makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { hitsForRoll, rollFor } from '../src/damageMode';
import { initialWorkspace, validateWorkspace } from '../src/workspace';

const act = (move: string, outcome: TurnAction['outcome'] = 'max'): TurnAction => ({ move, outcome, critical: false, manualDamage: 0, note: '' });
const mon = (species: string, moves: string[], extra: Record<string, unknown> = {}) => makeMon(species, 'rnb', { level: 50, moves, pp: [10, 10, 10, 10], ...extra });
const battle = (player: Mon, foe: Mon): Battle => ({
  mode: 'rnb', turn: 1, team: [player], foes: [foe], box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: false,
  trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
} as unknown as Battle);
const texts = (r: { events: { text: string }[] }) => r.events.map((e) => e.text).join('\n');

test('each mode picks a roll per side', () => {
  assert.deepEqual(['high', 'average', 'low', 'worst', undefined].map((m) => [rollFor(m as never, 'player'), rollFor(m as never, 'foe')]),
    [['max', 'max'], ['mid', 'mid'], ['min', 'min'], ['min', 'max'], ['max', 'max']]);
});

test('hit counts: High 5, Average 3, Low 2; Loaded Dice 4–5 → Average 4', () => {
  assert.deepEqual(['max', 'mid', 'min'].map((r) => hitsForRoll([2, 3, 4, 5], r)), [5, 3, 2]);
  assert.equal(hitsForRoll([4, 5], 'mid'), 4);
});

test('the middle roll is the 8th of the 16 rolls and sits between lowest and highest', () => {
  const b = battle(mon('Snorlax', ['Body Slam']), mon('Machamp', ['Bulk Up']));
  const r = damage(b, 'player', 'Body Slam');
  assert.equal(r.rolls.length, 16);
  assert.equal(r.mid, r.rolls[7]);
  assert.ok(r.min < r.mid! && r.mid! < r.max);
});

test('an Average planned turn deals the middle roll', () => {
  const b = battle(mon('Snorlax', ['Body Slam']), mon('Blissey', ['Calm Mind']));
  const roll = damage(b, 'player', 'Body Slam');
  const r = resolveTurn(b, { player: act('Body Slam', 'mid'), foe: act('Calm Mind'), first: 'player', remaining: {} });
  assert.equal(r.error, undefined);
  assert.match(texts(r), new RegExp(`mid roll: ${roll.mid} HP`));
});

test('Average plans 2–5 hit moves as 3 hits, Low as 2', () => {
  const b = battle(mon('Cloyster', ['Icicle Spear']), mon('Blissey', ['Calm Mind']));
  const mid = resolveTurn(b, { player: act('Icicle Spear', 'mid'), foe: act('Calm Mind'), first: 'player', remaining: {} });
  assert.match(texts(mid), /planned as 3\b/);
  const low = resolveTurn(b, { player: act('Icicle Spear', 'min'), foe: act('Calm Mind'), first: 'player', remaining: {} });
  assert.match(texts(low), /planned as 2\b/);
});

test('a move the turn adds itself (Instruct repeating last turn’s move) follows the mode', () => {
  const b = battle(mon('Oranguru', ['Instruct']), mon('Zigzagoon', ['Growl', 'Tackle'], { previousMove: 'Tackle' }));
  const r = resolveTurn(b, { player: act('Instruct', 'min'), foe: act('Growl', 'min'), first: 'player', remaining: {}, damageMode: 'average' });
  assert.equal(r.error, undefined, r.error);
  assert.match(texts(r), /Zigzagoon uses Tackle · mid roll/);
});

test('Future Sight lands with the roll planned when it was used', () => {
  let b = battle(mon('Snorlax', ['Curse']), mon('Alakazam', ['Future Sight', 'Calm Mind'], { level: 40 }));
  let r = resolveTurn(b, { player: act('Curse'), foe: act('Future Sight', 'min'), first: 'auto', remaining: {} });
  for (let i = 0; i < 2; i++) r = resolveTurn(r.battle, { player: act('Curse'), foe: act('Calm Mind'), first: 'auto', remaining: {} });
  assert.match(texts(r), /Future Sight \(lowest roll/);
});

test('the setting is kept when the workspace loads, and dropped when invalid', () => {
  const ws = (damageMode: unknown) => { const w = initialWorkspace(0); return { ...w, settings: { ...w.settings, damageMode } }; };
  assert.equal(validateWorkspace(ws('worst')).settings.damageMode, 'worst');
  assert.equal(validateWorkspace(ws('chaos')).settings.damageMode, undefined);
});
