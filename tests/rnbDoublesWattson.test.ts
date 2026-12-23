// Wattson's split, double battles row by row (rnb-coverage): Brandi & Aisha, Anna & Meg, Tyron & Celina, Shawn & Angelo.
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

test('Brandi & Aisha: Fake Out flinches one target; Hypno’s Dark Void sleeps both; Bad Dreams costs each sleeper 1/8', () => {
  const b = start([own('Snorlax', 28), own('Machop', 28)], foesOf('Psychic Brandi & Aisha', [1, 3, 0, 2]), 'wattson:route117:psychicbrandibattlegirlaisha:double').battle;
  const r = turn(b, skip(), skip(), act('Dark Void'), act('Fake Out', ['player', 1]));
  const t = texts(r);
  assert.match(t, /Machop flinches/);
  assert.deepEqual([r.battle.team[0].status, r.battle.team[1].status], ['slp', 'slp']);
  assert.match(t, /Machop · Bad Dreams: −10 HP/);
  assert.match(t, /Snorlax · Bad Dreams: −17 HP/);
});

test('Anna & Meg: Discharge hits everyone around Emolga; Lanturn’s Volt Absorb takes it, a Ground type is unaffected; Lightning Rod draws Electric moves', () => {
  const b = start([own('Pikachu', 31, { moves: ['Thunderbolt'] }), own('Marshtomp', 31)], foesOf('Sr. And Jr. Anna And Meg', [0, 2, 1, 3]), 'wattson:route117:srandjrannaandmeg:double').battle;
  const r = turn(b, skip(), skip(), act('Discharge'), skip());
  const t = texts(r);
  assert.match(t, /Emolga's Discharge doesn't affect Marshtomp/);
  assert.match(t, /Lanturn's Volt Absorb takes Discharge/);
  assert.ok(r.battle.team[0].hp < 100);
  const rod = start([own('Pikachu', 31, { moves: ['Thunderbolt'] }), own('Marshtomp', 31)], foesOf('Sr. And Jr. Anna And Meg', [1, 3, 0, 2]), 'wattson:route117:srandjrannaandmeg:double').battle;
  const drawn = turn(rod, act('Thunderbolt', ['foe', 1]), skip(), skip(), skip());
  assert.match(texts(drawn), /Seaking's Lightning Rod draws Thunderbolt to it/);
  assert.equal(drawn.battle.foes[1].hp, 100);
  assert.equal(drawn.battle.foes[0].boosts.spa, 1);
});

test('Tyron & Celina: Arbok’s Intimidate lowers both of your leads’ Attack at the start', () => {
  const s = start([own('Snorlax', 33), own('Machop', 33)], foesOf('Camper Tyron & Celina', [2, 3, 0, 1, 4]), 'wattson:route111:campertyronaromaladycelina:double');
  assert.deepEqual([s.battle.team[0].boosts.atk, s.battle.team[1].boosts.atk], [-1, -1]);
});

test('Shawn & Angelo: Electric Terrain lasts 8 turns with the Terrain Extender; Plus with a Minus partner is 1.5×; Helping Hand', () => {
  const id = 'wattson:mauvillegym:guitaristshawnguitaristangelo:double';
  const b = start([own('Snorlax', 34), own('Snorlax', 34)], foesOf('Guitarist Shawn & Angelo', [2, 0, 1, 3]), id).battle;
  const r = turn(b, skip(), skip(), act('Electric Terrain'), skip());
  assert.equal(r.battle.terrain, 'Electric');
  assert.match(texts(r), /Electric Terrain: 8 turns/);
  const hit = (ability: string) => {
    const foes = foesOf('Guitarist Shawn & Angelo', [2, 0, 1, 3]);
    foes[0].ability = ability;
    const t = turn(start([own('Snorlax', 34), own('Snorlax', 34)], foes, id).battle, skip(), skip(), skip(), act('Thunderbolt', ['player', 0]));
    return 100 - t.battle.team[0].hp;
  };
  const plus = hit('Minus'), plain = hit('Static');
  assert.ok(plus / plain > 1.35 && plus / plain < 1.6, `${plus} vs ${plain}`);
  const hh = turn(b, skip(), skip(), act('Helping Hand'), act('Thunderbolt', ['player', 0]));
  assert.match(texts(hh), /Helping Hand · Plusle's move this turn is 1\.5× stronger/);
});

test('Shawn & Angelo: Rising Voltage doubles only against a grounded target in Electric Terrain', () => {
  const dmg = (terrain: string, target: Mon) => {
    const b = start([own('Snorlax', 34), target], foesOf('Guitarist Shawn & Angelo', [1, 3, 0, 2]), 'x').battle;
    b.terrain = terrain;
    return 100 - turn(b, skip(), skip(), skip(), act('Rising Voltage', ['player', 1])).battle.team[1].hp;
  };
  const floating = () => own('Bronzong', 50, { ability: 'Levitate' }), grounded = () => own('Bronzong', 50, { ability: 'Heatproof' });
  const lev = dmg('Electric', floating()) / dmg('', floating()), gr = dmg('Electric', grounded()) / dmg('', grounded());
  assert.ok(lev > 1.3 && lev < 1.7, `terrain only: ${lev}`);
  // A grounded target: power doubled and the terrain's 1.5× for the grounded attacker → about 3×.
  assert.ok(gr > 2.7 && gr < 3.2, `doubled + terrain: ${gr}`);
});
