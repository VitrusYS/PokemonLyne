// Roxanne's split, double battles row by row (rnb-coverage rows 31 and 36): Gina & Mia, Jerry & Johnson.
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
const moves = ['Leaf Blade', 'Karate Chop', 'Rock Slide', 'Ember'];
const own = (species: string, level: number, extra: Partial<Mon> = {}) => makeMon(species, 'rnb', { level, moves, pp: [10, 10, 10, 10], ...extra });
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
const GM = 'roxanne:route104:twinsginaandmia:double', JJ = 'roxanne:route116:schoolkidjerryyoungsterjohnson:double';
const team = () => [own('Grovyle', 24), own('Machop', 24)];

test('Gina & Mia: Follow Me draws both single-target moves but not Electroweb, which slows both of yours', () => {
  const b = start(team(), foesOf('Twins Gina And Mia', [0, 1, 2, 3]), GM).battle;
  const r = turn(b, act('Leaf Blade', ['foe', 0]), act('Karate Chop', ['foe', 0]), act('Electroweb'), act('Follow Me'));
  const t = texts(r);
  assert.match(t, /^Order: Clefairy/);
  assert.match(t, /Follow Me draws Leaf Blade/);
  assert.match(t, /Follow Me draws Karate Chop/);
  assert.equal(r.battle.foes[0].hp, 100);
  assert.deepEqual([r.battle.team[0].boosts.spe, r.battle.team[1].boosts.spe], [-1, -1]);
});

test('Gina & Mia: Clefairy’s Friend Guard makes Dedenne take 3/4 damage; Helping Hand powers up Dazzling Gleam on both', () => {
  const hit = (ability: string) => {
    const foes = foesOf('Twins Gina And Mia', [0, 1, 2, 3]);
    foes[1].ability = ability;
    foes[0].item = '';
    return 100 - turn(start(team(), foes, GM).battle, act('Leaf Blade', ['foe', 0]), skip(), skip(), skip()).battle.foes[0].hp;
  };
  const guarded = hit('Friend Guard'), plain = hit('Cute Charm');
  assert.ok(guarded / plain > 0.7 && guarded / plain < 0.8, `${guarded} vs ${plain}`);
  const b = start(team(), foesOf('Twins Gina And Mia', [0, 1, 2, 3]), GM).battle;
  const hh = turn(b, skip(), skip(), act('Dazzling Gleam'), act('Helping Hand'));
  assert.match(texts(hh), /Helping Hand · Dedenne's move this turn is 1\.5× stronger/);
  const alone = turn(b, skip(), skip(), act('Dazzling Gleam'), skip());
  assert.ok(100 - hh.battle.team[0].hp > (100 - alone.battle.team[0].hp) * 1.4);
});

test('Gina & Mia: Dedenne’s Cheek Pouch heals 1/3 more when it eats its Sitrus Berry', () => {
  const b = start(team(), foesOf('Twins Gina And Mia', [0, 1, 2, 3]), GM).battle;
  b.foes[0].hp = 55;
  const t = texts(turn(b, act('Leaf Blade', ['foe', 0]), skip(), skip(), skip()));
  assert.match(t, /Dedenne · Sitrus Berry consumed: \+17 HP/);
  assert.match(t, /Dedenne · Cheek Pouch: \+22 HP \(\+32\.4%\)\. 26 → 48 \/ 68 HP/);
});

test('Gina & Mia: Togedemaru’s Fake Out goes first and flinches', () => {
  const b = start(team(), foesOf('Twins Gina And Mia', [2, 3, 0, 1]), GM).battle;
  const r = turn(b, act('Karate Chop', ['foe', 1]), skip(), skip(), act('Fake Out', ['player', 0]));
  assert.match(texts(r), /^Order: Togedemaru/);
  assert.match(texts(r), /Grovyle flinched and couldn't use Karate Chop/);
});

test('Jerry & Johnson: Masquerain’s Intimidate hits both leads; your Intimidate raises Defiant Purugly, Inner Focus Sneasel keeps its Attack', () => {
  const s = start(team(), foesOf('School Kid Jerry & Johnson', [0, 1, 2, 3]), JJ);
  assert.deepEqual([s.battle.team[0].boosts.atk, s.battle.team[1].boosts.atk], [-1, -1]);
  const s2 = start([own('Growlithe', 24, { ability: 'Intimidate' }), own('Machop', 24)], foesOf('School Kid Jerry & Johnson', [2, 3, 0, 1]), JJ);
  assert.deepEqual([s2.battle.foes[0].boosts.atk, s2.battle.foes[1].boosts.atk], [1, 0]);
});

test('Jerry & Johnson: Fake Out (+3) before Ice Shard (+1); Water Pledge alone is a plain 80-power hit; Icy Wind slows both and the order is recalculated', () => {
  const s = start([own('Growlithe', 24), own('Machop', 24)], foesOf('School Kid Jerry & Johnson', [2, 3, 0, 1]), JJ).battle;
  const r = turn(s, act('Ember', ['foe', 1]), act('Karate Chop', ['foe', 1]), act('Fake Out', ['player', 1]), act('Ice Shard', ['player', 0]));
  assert.match(texts(r), /^Order: Purugly \(\d+\) → Sneasel/);
  assert.match(texts(r), /Machop flinched/);
  const b = start(team(), foesOf('School Kid Jerry & Johnson', [0, 1, 2, 3]), JJ).battle;
  const p = turn(b, skip(), skip(), act('Water Pledge', ['player', 0]), skip());
  assert.match(texts(p), /Simipour uses Water Pledge · max roll: \d+ HP/);
  assert.doesNotMatch(texts(p), /rainbow|swamp|sea of fire/i);
  const w = turn(b, skip(), skip(), act('Icy Wind'), skip());
  assert.deepEqual([w.battle.team[0].boosts.spe, w.battle.team[1].boosts.spe], [-1, -1]);
});

test('Ripen doubles a Sitrus Berry’s healing (1/2); Cheek Pouch also heals after a resist berry', () => {
  const foes = foesOf('Twins Gina And Mia', [0, 1, 2, 3]);
  foes[0].ability = 'Ripen';
  const b = start(team(), foes, GM).battle;
  b.foes[0].hp = 55;
  assert.match(texts(turn(b, act('Leaf Blade', ['foe', 0]), skip(), skip(), skip())), /Dedenne · Sitrus Berry consumed: \+34 HP/);
  const g = foesOf('Twins Gina And Mia', [0, 1, 2, 3]);
  g[0].item = 'Shuca Berry';
  const r = start([own('Sandshrew', 24, { moves: ['Mud-Slap'] }), own('Machop', 24)], g, GM).battle;
  r.foes[0].hp = 60;
  const t = texts(turn(r, act('Mud-Slap', ['foe', 0]), skip(), skip(), skip()));
  assert.match(t, /Dedenne ate its Shuca Berry: the Ground hit was weakened\.\nDedenne · Cheek Pouch: \+22 HP/);
});

test('Gina & Mia: Abra and Togedemaru tie on Speed; the plan keeps the left one first unless the tie is picked for the other', () => {
  const b = start(team(), foesOf('Twins Gina And Mia', [2, 3, 0, 1]), GM).battle;
  const plain = turn(b, skip(), skip(), act('Psybeam', ['player', 0]), act('Zing Zap', ['player', 0]));
  assert.match(texts(plain), /Abra and Togedemaru tie on Speed: which goes first is random · planned with Abra first\./);
  const picked = turn(b, skip(), skip(), act('Psybeam', ['player', 0]), { ...act('Zing Zap', ['player', 0]), assume: { tieFirst: true } } as TurnAction);
  assert.match(texts(picked), /Togedemaru and Abra tie on Speed: which goes first is random · planned with Togedemaru first \(chosen; 50% chance\)\./);
  assert.ok(texts(picked).indexOf('Togedemaru uses Zing Zap') < texts(picked).indexOf('Abra uses Psybeam'));
});
