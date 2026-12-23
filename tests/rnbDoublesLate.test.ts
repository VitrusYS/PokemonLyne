// Victory Road, Route 123 and the League, double battles row by row (rnb-coverage).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction, type TurnInput } from '../src/turns';
import { trainerRoster } from '../src/trainers';
import { startOfBattle } from '../src/rnbFields';
import { withDefaultLeads } from '../src/doubles';

const foesOf = (name: string, order: number[]) => {
  const r = trainerRoster(name) as unknown as { species: string; level: number; ability: string; item?: string; nature: string; moves: string[] }[];
  return order.map((i) => r[i]).map((m) => makeMon(m.species, 'rnb', { level: m.level, ability: m.ability, item: m.item ?? '', nature: m.nature, moves: m.moves, pp: [10, 10, 10, 10] }));
};
const own = (species: string, level: number, extra: Partial<Mon> = {}) => makeMon(species, 'rnb', { level, moves: ['Splash'], pp: [10], ...extra });
const start = (team: Mon[], foes: Mon[], id: string) => startOfBattle(withDefaultLeads({
  mode: 'rnb', turn: 1, team, foes, box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: true, trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
} as unknown as Battle), id);
const act = (move: string, target?: ['player' | 'foe', 0 | 1]): TurnAction => ({ move, outcome: 'max', critical: false, manualDamage: 0, note: '', ...(target ? { target: { side: target[0], slot: target[1] } } : {}) } as TurnAction);
const skip = (): TurnAction => ({ move: '', outcome: 'skip', critical: false, manualDamage: 0, note: '' } as TurnAction);
const turn = (b: Battle, p: TurnAction, p2: TurnAction, f: TurnAction, f2: TurnAction) => {
  const r = resolveTurn(b, { player: p, player2: p2, foe: f, foe2: f2, first: 'auto', remaining: {} } as TurnInput);
  assert.equal(r.error, undefined, r.error);
  return r;
};
const texts = (r: { events: { text: string }[] }) => r.events.map((e) => e.text).join('\n');

const team = (level: number, second = 'Machamp') => [own('Snorlax', level, { moves: ['Body Slam'], pp: [10] }), own(second, level, { moves: ['Energy Ball'], pp: [10] }), own('Pikachu', level)];

test('Wendy & Braxton: Rage Powder draws your move but not a Grass type’s; Stuff Cheeks eats the Starf Berry (+2 Def, random +2 not assumed)', () => {
  const b = start(team(95, 'Venusaur'), foesOf('Cool Trainer Wendy & Braxton', [2, 4]), 'victory-road:route123optional:cooltrainerwendycooltrainerbraxton:double').battle;
  const r = turn(b, act('Body Slam', ['foe', 1]), act('Energy Ball', ['foe', 1]), act('Rage Powder'), act('Stuff Cheeks'));
  const t = texts(r);
  assert.match(t, /Vivillon's Rage Powder draws Body Slam to it/);
  assert.match(t, /Venusaur uses Energy Ball · max roll: \d+ HP \([\d.]+%\) to Swalot/);
  assert.match(t, /Starf Berry: a random stat \+2 · not assumed/);
  assert.equal(r.battle.foes[1].boosts.def, 2);
});

test('Miu & Yuki: Sharpedo’s Destiny Bond takes down the Pokémon that knocks it out', () => {
  const b = start(team(95, 'Venusaur'), foesOf('Twins Miu And Yuki', [0, 2]), 'victory-road:route123optional:twinsmiuandyuki:double').battle;
  b.foes[0].hp = 10;
  const r = turn(b, skip(), act('Energy Ball', ['foe', 0]), act('Destiny Bond'), skip());
  assert.equal(r.battle.team[1].hp, 0);
  assert.match(texts(r), /took Venusaur down with it/);
});

test('Hope & Albert: Mamoswine’s Earthquake doesn’t affect its Levitate partner Hydreigon', () => {
  const b = start(team(95), foesOf('Cool Trainer Hope & Albert', [0, 5]), 'victory-road:victoryroad:cooltrainerhopecooltraineralbert:double').battle;
  const r = turn(b, skip(), skip(), act('Earthquake'), skip());
  assert.match(texts(r), /Earthquake · it doesn't affect Hydreigon/);
});

test('Chase & Allison: Bruxish’s Aqua Jet on its partner Coalossal sets off Steam Engine and Weakness Policy before Heat Wave', () => {
  const b = start(team(89), foesOf('Triathlete Chase & Allison', [0, 3]), 'juan:route129erraticweather:triathletechasetriathleteallison:double').battle;
  const r = turn(b, skip(), skip(), act('Heat Wave'), act('Aqua Jet', ['foe', 0]));
  assert.deepEqual([r.battle.foes[0].boosts.spe, r.battle.foes[0].boosts.spa], [6, 2]);
  assert.match(texts(r), /New order after the Speed change: Coalossal/);
});

test('Phoebe (double): Blastoise’s Follow Me; Lunala’s Power Herb Meteor Beam', () => {
  const b = start(team(99), foesOf('Elite Four PhoebeDouble', [2, 3]), 'league::elitefourphoebe:double').battle;
  const r = turn(b, act('Body Slam', ['foe', 1]), skip(), act('Follow Me'), act('Meteor Beam', ['player', 0]));
  assert.match(texts(r), /Blastoise's Follow Me draws Body Slam to it/);
  assert.match(texts(r), /Meteor Beam strikes at once/);
});
