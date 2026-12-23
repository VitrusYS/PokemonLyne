// Run & Bun accuracy checks for Winona's split (singles): Seashore House, Routes 105–109, the Abandoned Ship, Routes
// 118–120, the Weather Institute and the Fortree Gym (level cap 70). Teams come from src/data/trainers.json.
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
const own = (species: string, opts: Partial<Mon> = {}) => makeMon(species, 'rnb', { level: 65, pp: [10, 10, 10, 10], ...opts });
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
const snorlax = (opts: Partial<Mon> = {}) => own('Snorlax', { moves: ['Tackle', 'Growl', 'Ice Beam'], ...opts });

test('Brent: Wormadam-Sandy’s Fissure knocks you out on a hit (35% to hit), not through Sturdy', () => {
  assert.equal(turn(battle(snorlax(), foeOf('Bug Maniac Brent', 'Wormadam-Sandy')), act('Growl', 'skip'), act('Fissure')).battle.team[0].hp, 0);
  assert.equal(turn(battle(own('Golem', { ability: 'Sturdy', moves: ['Growl'] }), foeOf('Bug Maniac Brent', 'Wormadam-Sandy')), act('Growl', 'skip'), act('Fissure')).battle.team[0].hp, 100);
});

test('Robert: Vikavolt’s Guillotine has no effect on a higher-level Pokémon', () => {
  assert.match(texts(turn(battle(own('Snorlax', { level: 75, moves: ['Growl'] }), foeOf('Bird Keeper Robert', 'Vikavolt')), act('Growl', 'skip'), act('Guillotine'))), /higher level/);
});

test('Kent / Greg: Water Bubble doubles Water moves and halves Fire; Ice Scales halves special damage', () => {
  const arcanine = own('Arcanine', { moves: ['Flamethrower'] });
  assert.ok(damage(battle(arcanine, foeOf('Bug Catcher Kent', 'Araquanid')), 'player', 'Flamethrower').max * 1.8 < damage(battle(arcanine, foeOf('Bug Catcher Kent', 'Araquanid', { ability: 'Water Absorb' })), 'player', 'Flamethrower').max);
  assert.ok(damage(battle(snorlax(), foeOf('Bug Catcher Kent', 'Araquanid')), 'foe', 'Scald').max > 1.8 * damage(battle(snorlax(), foeOf('Bug Catcher Kent', 'Araquanid', { ability: 'Water Absorb' })), 'foe', 'Scald').max);
  assert.ok(damage(battle(snorlax(), foeOf('Bug Catcher Greg', 'Frosmoth')), 'player', 'Ice Beam').max * 1.8 < damage(battle(snorlax(), foeOf('Bug Catcher Greg', 'Frosmoth', { ability: 'Shield Dust' })), 'player', 'Ice Beam').max);
});

test('Winona: Aromatherapy cures the whole party; Fiery Dance 50% +1 Sp. Atk and Seed Flare 80% with Serene Grace (notes)', () => {
  const r = turn(battle(snorlax(), foeOf('Leader Winona', 'Shaymin-Sky', { status: 'par' }), {}, [foeOf('Leader Winona', 'Volcarona', { status: 'brn' })]), act('Growl', 'skip'), act('Aromatherapy'));
  assert.equal(r.battle.foes[0].status, '');
  assert.equal(r.battle.foes[1].status, '');
  assert.match(texts(turn(battle(snorlax(), foeOf('Leader Winona', 'Volcarona')), act('Growl', 'skip'), act('Fiery Dance'))), /50% chance Volcarona's SPA \+1/);
  assert.match(texts(turn(battle(snorlax(), foeOf('Leader Winona', 'Shaymin-Sky')), act('Growl', 'skip'), act('Seed Flare'))), /80% chance Snorlax's SPD -2/);
  assert.equal(damage(battle(snorlax(), foeOf('Leader Winona', 'Altaria-Mega')), 'foe', 'Hyper Voice').type, 'Fairy');
});

test('Hugh: Fly charges a turn; Whirlwind drags in the picked Pokémon', () => {
  assert.match(texts(turn(battle(snorlax(), foeOf('Bird Keeper Hugh', 'Pikachu')), act('Growl', 'skip'), act('Fly'))), /strikes next turn/);
  assert.equal(turn(battle(snorlax(), foeOf('Bird Keeper Hugh', 'Skarmory')), act('Growl', 'skip'), act('Whirlwind', 'max', { forcedIndex: 1 })).battle.active, 1);
});
