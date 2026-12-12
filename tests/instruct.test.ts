import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { instructFails } from '../src/callMoves';
import { resolveTurn, type TurnAction } from '../src/turns';
import { repeatEffectOptions } from '../src/aiPrediction';

const battle = (team: Mon[], foes: Mon[]): Battle =>
  ({
    mode: 'rnb', turn: 1, team, foes, box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false,
    playerSide: {}, foeSide: {},
  }) as Battle;
const act = (move: string, extra: Partial<TurnAction> = {}) =>
  ({ move, outcome: 'max', critical: false, manualDamage: 0, note: '', ...extra }) as TurnAction;
const mon = (species: string, moves: string[], opts: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level: 30, moves, pp: moves.map(() => 10), ...opts });
const texts = (r: { events: { text: string }[] }) => r.events.map((e) => e.text).join('\n');

test('Instruct after the target moved makes it use that move again, spending its PP', () => {
  const b = battle([mon('Oranguru', ['Instruct'])], [mon('Zigzagoon', ['Growl', 'Tackle'])]);
  const r = resolveTurn(b, { player: act('Instruct'), foe: act('Growl'), first: 'foe', remaining: {} });
  assert.ok(!r.error, r.error);
  assert.match(texts(r), /uses Instruct · .* uses Growl again/);
  assert.equal(r.battle.team[0].boosts.atk, -2, 'Growl lands twice');
  assert.equal(r.battle.foes[0].pp![0], 8, 'both Growls spend PP');
  assert.equal(r.battle.team[0].pp![0], 9);
});

test('Instruct before the target moves repeats its move from last turn, then it acts as planned', () => {
  const b = battle([mon('Oranguru', ['Instruct'])], [mon('Zigzagoon', ['Growl', 'Tackle'], { previousMove: 'Tackle' })]);
  const r = resolveTurn(b, { player: act('Instruct'), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  const log = texts(r);
  assert.match(log, /Zigzagoon uses Tackle .* HP/);
  assert.ok(log.indexOf('uses Tackle') < log.indexOf('uses Growl'), log);
  assert.equal(r.battle.team[0].boosts.atk, -1);
  assert.equal(r.battle.foes[0].previousMove, 'Growl');
});

test('Instruct uses the roll planned for the same move', () => {
  const b = battle([mon('Oranguru', ['Instruct'])], [mon('Zigzagoon', ['Tackle'])]);
  const min = resolveTurn(b, { player: act('Instruct'), foe: act('Tackle', { outcome: 'min' }), first: 'foe', remaining: {} });
  const hits = min.events.filter((e) => /uses Tackle ·/.test(e.text)).map((e) => e.text);
  assert.equal(hits.length, 2, texts(min));
  assert.ok(hits.every((t) => t.includes('min roll')), hits.join('\n'));
});

test('Instruct fails without a last move, on moves that cannot be repeated and on a sleeping target', () => {
  const none = battle([mon('Oranguru', ['Instruct'])], [mon('Zigzagoon', ['Growl'])]);
  const r = resolveTurn(none, { player: act('Instruct'), foe: act('Growl'), first: 'player', remaining: {} });
  assert.match(texts(r), /Instruct · it fails: the target hasn't used a move yet/);
  assert.match(instructFails(mon('Salamence', ['Outrage'], { previousMove: 'Outrage' }), false)!, /Outrage can't be repeated/);
  assert.match(instructFails(mon('Sunflora', ['Solar Beam'], { previousMove: 'Solar Beam' }), false)!, /can't be repeated/);
  assert.match(instructFails(mon('Snorlax', ['Hyper Beam'], { previousMove: 'Hyper Beam' }), false)!, /can't be repeated/);
  assert.match(instructFails(mon('Zigzagoon', ['Tackle'], { previousMove: 'Tackle', pp: [0] }), false)!, /no PP/);
  assert.equal(instructFails(mon('Zigzagoon', ['Tackle'], { previousMove: 'Tackle' }), false), undefined);
  const sleepy = battle([mon('Oranguru', ['Instruct'])], [mon('Zigzagoon', ['Tackle'], { previousMove: 'Tackle', status: 'slp', sleepTurnsRemaining: 3 })]);
  const s = resolveTurn(sleepy, { player: act('Instruct'), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.match(texts(s), /is asleep and can't use Tackle/);
});

test('Enemy AI odds count Instruct as failing when your Pokémon has no move to repeat', () => {
  const fails = Object.keys(repeatEffectOptions(battle([mon('Treecko', ['Pound'])], [mon('Oranguru', ['Instruct'])])));
  assert.ok(fails.includes('knownFailure:Instruct'));
  const works = Object.keys(repeatEffectOptions(battle([mon('Treecko', ['Pound'], { previousMove: 'Pound' })], [mon('Oranguru', ['Instruct'])])));
  assert.ok(!works.includes('knownFailure:Instruct'));
});
