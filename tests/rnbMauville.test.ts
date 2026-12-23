// Run & Bun accuracy checks for Wattson's split, part 2: Route 111 (Bianca, Hayden), Route 110 (Dale, Edward) and the
// Mauville Gym (Kirk, Vivian, Ben, Leader Wattson; level cap 35). Teams come from src/data/trainers.json.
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
const own = (species: string, opts: Partial<Mon> = {}) => makeMon(species, 'rnb', { level: 35, pp: [10, 10, 10, 10], ...opts });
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
const BIANCA = 'Picnicker Bianca', HAYDEN = 'Kindler Hayden', DALE = 'Fisherman Dale', EDWARD = 'Psychic Edward', KIRK = 'Guitarist Kirk',
  VIVIAN = 'Battle Girl Vivian', BEN = 'Youngster Ben', WATTSON = 'Leader Wattson';
export const MAUVILLE = [BIANCA, HAYDEN, DALE, EDWARD, KIRK, VIVIAN, BEN, WATTSON];
const marshtomp = (opts: Partial<Mon> = {}) => own('Marshtomp', { moves: ['Water Gun', 'Growl', 'Mud Shot', 'Tackle'], ...opts });
const snorlax = (opts: Partial<Mon> = {}) => own('Snorlax', { moves: ['Tackle', 'Growl'], ...opts });

test('Bianca: Tinted Lens doubles a not-very-effective hit; White Herb undoes Leaf Storm’s drop', () => {
  const heatran = own('Heatran', { moves: ['Growl'] });
  assert.equal(damage(battle(heatran, foeOf(BIANCA, 'Butterfree')), 'foe', 'Bug Buzz').max, 2 * damage(battle(heatran, foeOf(BIANCA, 'Butterfree', { ability: 'Compound Eyes' })), 'foe', 'Bug Buzz').max);
  const r = turn(battle(snorlax(), foeOf(BIANCA, 'Simisage')), act('Growl', 'skip'), act('Leaf Storm'));
  assert.equal(r.battle.foes[0].boosts.spa, 0);
  assert.equal(r.battle.foes[0].item, '');
});

test('Hayden: Dancer copies your Swords Dance (not Calm Mind); Fire Lash −1 Def; Explosion faints its user, Damp stops it', () => {
  const r = turn(battle(own('Scizor', { moves: ['Swords Dance'] }), foeOf(HAYDEN, 'Oricorio-Sensu')), act('Swords Dance'), act('Calm Mind'), 'player');
  assert.equal(r.battle.foes[0].boosts.atk, 2);
  const calm = turn(battle(own('Espeon', { moves: ['Calm Mind'] }), foeOf(HAYDEN, 'Oricorio-Sensu')), act('Calm Mind'), act('Air Slash'), 'player');
  assert.equal(calm.battle.foes[0].boosts.spa, 0);
  assert.equal(turn(battle(marshtomp(), foeOf(HAYDEN, 'Heatmor')), act('Growl', 'skip'), act('Fire Lash')).battle.team[0].boosts.def, -1);
  assert.equal(turn(battle(marshtomp(), foeOf(HAYDEN, 'Camerupt')), act('Growl', 'skip'), act('Explosion')).battle.foes[0].hp, 0);
  assert.match(texts(turn(battle(own('Quagsire', { ability: 'Damp', moves: ['Growl'] }), foeOf(HAYDEN, 'Camerupt')), act('Growl', 'skip'), act('Explosion'))), /Damp stops it/);
});

test('Dale: the Fighting Gem is used up; Freeze-Dry hits Water types super-effectively; Endeavor cuts you to its HP', () => {
  assert.match(texts(turn(battle(snorlax(), foeOf(DALE, 'Golduck')), act('Growl', 'skip'), act('Cross Chop'))), /Fighting Gem strengthened the move and is used up/);
  assert.ok(damage(battle(marshtomp(), foeOf(DALE, 'Dewgong')), 'foe', 'Freeze-Dry').max > 2 * damage(battle(snorlax(), foeOf(DALE, 'Dewgong')), 'foe', 'Freeze-Dry').max);
  const swanna = foeOf(DALE, 'Swanna', { hp: 20 });
  const r = turn(battle(marshtomp(), swanna), act('Growl', 'skip'), act('Endeavor'));
  assert.match(texts(r), /Endeavor/);
  assert.ok(r.battle.team[0].hp < 30);
});

test('Edward: Swoobat’s Simple doubles Calm Mind (+2 / +2)', () => {
  const r = turn(battle(marshtomp(), foeOf(EDWARD, 'Swoobat')), act('Growl', 'skip'), act('Calm Mind'));
  assert.deepEqual([r.battle.foes[0].boosts.spa, r.battle.foes[0].boosts.spd], [2, 2]);
});

test('Kirk: Electric Surge for good at the start; Rising Voltage doubles in it; Drifblim’s Electric Seed fires on entry and sets off Unburden', () => {
  const b = startOfBattle(battle(snorlax(), foeOf(KIRK, 'Pincurchin'), {}, [foeOf(KIRK, 'Drifblim')])).battle;
  assert.equal(b.terrain, 'Electric');
  assert.equal(b.effectTurns?.terrain, undefined);
  assert.ok(damage(b, 'foe', 'Rising Voltage').max > 1.8 * damage({ ...b, terrain: '' }, 'foe', 'Rising Voltage').max);
  const r = turn(b, act('Growl', 'skip'), act('', 'switch', { switchIndex: 1 }));
  assert.equal(r.battle.foes[1].boosts.def, 1);
  assert.match(texts(r), /Unburden: its Speed doubles/);
});

test('Kirk: Surge Surfer doubles Speed in Electric Terrain; Punk Rock powers up sound moves', () => {
  const [, terrain] = battleSpeeds(battle(snorlax(), foeOf(KIRK, 'Raichu-Alola'), { terrain: 'Electric' }));
  const [, plain] = battleSpeeds(battle(snorlax(), foeOf(KIRK, 'Raichu-Alola')));
  assert.equal(terrain, plain * 2);
  assert.ok(damage(battle(snorlax(), foeOf(KIRK, 'Toxtricity')), 'foe', 'Overdrive').max > damage(battle(snorlax(), foeOf(KIRK, 'Toxtricity', { ability: 'Plus' })), 'foe', 'Overdrive').max);
});

test('Vivian: Tail Glow +3 Sp. Atk, Baton Pass hands it to the next Pokémon', () => {
  const r1 = turn(battle(marshtomp(), foeOf(VIVIAN, 'Volbeat'), {}, [foeOf(VIVIAN, 'Jolteon')]), act('Growl', 'skip'), act('Tail Glow'));
  const r2 = turn(r1.battle, act('Growl', 'skip'), act('Baton Pass', 'max', { switchIndex: 1 }));
  assert.equal(r2.battle.opponent, 1);
  assert.equal(r2.battle.foes[1].boosts.spa, 3);
});

test('Ben: Galvanize turns Normal moves Electric; Download raises Sp. Atk against a low Sp. Def', () => {
  assert.equal(damage(battle(snorlax(), foeOf(BEN, 'Golem-Alola')), 'foe', 'Body Slam').type, 'Electric');
  const r = turn(battle(own('Shuckle', { moves: ['Growl'] }), foeOf(BEN, 'Rotom'), {}, [foeOf(BEN, 'Porygon')]), act('Growl', 'skip'), act('', 'switch', { switchIndex: 1 }));
  assert.equal(r.battle.foes[1].boosts.spa + r.battle.foes[1].boosts.atk, 1);
});

test('Wattson: Plasma Fists makes your Normal move Electric for the rest of the turn (Volt Absorb takes it)', () => {
  const r = turn(battle(snorlax(), foeOf(WATTSON, 'Zeraora')), act('Tackle'), act('Plasma Fists'), 'foe');
  assert.match(texts(r), /Plasma Fists: Normal-type moves become Electric/);
  assert.match(texts(r), /Volt Absorb takes Tackle/);
  assert.equal(r.battle.foes[0].hp, 100);
  // Before it, Tackle is a Normal move.
  const before = turn(battle(snorlax(), foeOf(WATTSON, 'Zeraora')), act('Tackle'), act('Plasma Fists'), 'player');
  assert.ok(before.battle.foes[0].hp < 100);
});

test('Wattson: Magnezone’s Custap Berry moves it first at 1/4 HP or less; Mega Ampharos’s Rest sleeps 2 turns', () => {
  const r = turn(battle(own('Garchomp', { level: 40, moves: ['Earthquake'] }), foeOf(WATTSON, 'Magnezone', { hp: 20 })), act('Earthquake'), act('Flash Cannon'));
  assert.match(texts(r), /Magnezone moves first in its priority bracket: its Custap Berry/);
  assert.match(texts(turn(battle(marshtomp(), foeOf(WATTSON, 'Ampharos-Mega', { hp: 40 })), act('Growl', 'skip'), act('Rest'))), /asleep for 2 turns/);
});
