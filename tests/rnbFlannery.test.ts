// Run & Bun accuracy checks for Flannery's split (singles): the Winstrates, Routes 111–115 and 112, Mt. Chimney, Jagged
// Pass and the Lavaridge Gym trainers (level cap 56). Teams come from src/data/trainers.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleSpeeds, damage, makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { startOfBattle } from '../src/rnbFields';
import { trainerRoster } from '../src/trainers';

type TrainerMon = { species: string; level: number; ability: string; item?: string; nature: string; moves: string[] };
const foeOf = (trainer: string, species: string, opts: Partial<Mon> = {}): Mon => {
  const m = (trainerRoster(trainer) as unknown as TrainerMon[]).find((x) => x.species === species);
  assert.ok(m, `${trainer} has no ${species}`);
  return makeMon(m.species, 'rnb', { level: m.level, ability: m.ability, item: m.item ?? '', nature: m.nature, moves: m.moves, pp: [10, 10, 10, 10], ...opts });
};
const own = (species: string, opts: Partial<Mon> = {}) => makeMon(species, 'rnb', { level: 50, pp: [10, 10, 10, 10], ...opts });
const battle = (player: Mon, foe: Mon, extra: Partial<Battle> = {}, bench: Mon[] = [own('Wurmple')]): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, own('Zigzagoon')], foes: [foe, ...bench], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...extra,
  }) as Battle;
const act = (move: string, outcome: TurnAction['outcome'] = 'max', extra: Partial<TurnAction> = {}): TurnAction =>
  ({ move, outcome, critical: false, manualDamage: 0, note: '', ...extra });
const turn = (b: Battle, player: TurnAction, foe: TurnAction, first: 'player' | 'foe' | 'auto' = 'auto') => {
  const r = resolveTurn(b, { player, foe, first: first as 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  return r;
};
const texts = (r: ReturnType<typeof resolveTurn>) => r.events.map((e) => e.text).join('\n');
const snorlax = (opts: Partial<Mon> = {}) => own('Snorlax', { moves: ['Tackle', 'Growl'], ...opts });

test('Beau: Shore Up heals 2/3 in a sandstorm, 1/2 otherwise', () => {
  assert.match(texts(turn(battle(snorlax(), foeOf('Camper Beau', 'Palossand', { hp: 30 }), { weather: 'Sand' }), act('Growl', 'skip'), act('Shore Up'))), /Shore Up: \+94 HP/);
  assert.match(texts(turn(battle(snorlax(), foeOf('Camper Beau', 'Palossand', { hp: 30 })), act('Growl', 'skip'), act('Shore Up'))), /Shore Up: \+71 HP/);
});

test('Santos: Solar Blade strikes at once in sun, charges a turn without', () => {
  assert.match(texts(turn(battle(snorlax(), foeOf('Rich Boy Santos', 'Shiftry'), { weather: 'Sun' }), act('Growl', 'skip'), act('Solar Blade'))), /strikes at once/);
  assert.match(texts(turn(battle(snorlax(), foeOf('Rich Boy Santos', 'Shiftry')), act('Growl', 'skip'), act('Solar Blade'))), /strikes next turn/);
});

test('John: Delphox’s Sticky Barb sticks to your Snorlax when it touches it; Heavy Metal doubles Copperajah’s weight for Heavy Slam', () => {
  const r = turn(battle(snorlax(), foeOf('Collector John', 'Delphox')), act('Tackle'), act('Psyshock'), 'player');
  assert.equal(r.battle.team[0].item, 'Sticky Barb');
  assert.ok(damage(battle(snorlax(), foeOf('Collector John', 'Copperajah')), 'foe', 'Heavy Slam').max > damage(battle(snorlax(), foeOf('Collector John', 'Copperajah', { ability: 'Sheer Force' })), 'foe', 'Heavy Slam').max);
});

test('Eli: Arcanine’s Burn Up uses up the Fire Gem and leaves it without its Fire type; a second Burn Up fails', () => {
  const r1 = turn(battle(snorlax(), foeOf('Hiker Eli', 'Arcanine')), act('Growl', 'skip'), act('Burn Up'));
  assert.match(texts(r1), /no longer a Fire type/);
  assert.match(texts(turn(r1.battle, act('Growl', 'skip'), act('Burn Up'))), /isn't a Fire type/);
});

test('Vicky: Krookodile’s Moxie +1 Atk on a KO; Coby: Grav Apple ×1.5 under Gravity', () => {
  const r = turn(battle(snorlax({ hp: 5 }), foeOf('Winstrate Vicky', 'Krookodile')), act('Tackle'), act('Earthquake'), 'foe');
  assert.equal(r.battle.foes[0].boosts.atk, 1);
  assert.ok(damage(battle(snorlax(), foeOf('Bird Keeper Coby', 'Flapple'), { gravity: true }), 'foe', 'Grav Apple').max > 1.4 * damage(battle(snorlax(), foeOf('Bird Keeper Coby', 'Flapple')), 'foe', 'Grav Apple').max);
});

test('Nancy: Eldegoss’s Cotton Down lowers your Speed, then its Eject Button switches it out (the switch-in AI pick is named)', () => {
  const r = turn(battle(snorlax(), foeOf('Expert Nancy', 'Eldegoss')), act('Tackle'), act('Leech Seed'), 'player');
  assert.equal(r.battle.team[0].boosts.spe, -1);
  assert.match(texts(r), /Eject Button switches it out · the switch-in AI sends/);
});
