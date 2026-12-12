import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, pokemon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { protectStreak } from '../src/protect';
import { residualDamage } from '../src/battleEffects';
import { CURSED_BIT, NIGHTMARE_BIT } from '../src/statusActions';
import { describeAction } from '../src/lines';

const battle = (player: Mon, foe: Mon, extra: Partial<Battle> = {}): Battle =>
  ({
    mode: 'rnb',
    turn: 1,
    team: [player, makeMon('Zigzagoon', 'rnb', { level: 30 })],
    foes: [foe, makeMon('Zigzagoon', 'rnb', { level: 30 })],
    box: [],
    active: 0,
    opponent: 0,
    weather: '',
    terrain: '',
    doubles: false,
    trickRoom: false,
    gravity: false,
    playerSide: {},
    foeSide: {},
    ...extra,
  }) as Battle;
const mon = (species: string, moves: string[], opts: any = {}) => makeMon(species, 'rnb', { level: 50, moves, ...opts });
const act = (move: string, extra: Partial<TurnAction> = {}): TurnAction => ({ move, outcome: 'max', critical: false, manualDamage: 0, note: '', ...extra });
const turn = (b: Battle, player: TurnAction, foe: TurnAction, first: 'auto' | 'player' | 'foe' = 'auto') => {
  const r = resolveTurn(b, { player, foe, first, remaining: {} });
  assert.equal(r.error, undefined, r.error);
  return { ...r, text: r.events.map((e) => e.text).join('\n') };
};
const hpOf = (b: Battle, m: Mon) => pokemon(m, b.mode).originalCurHP as number;
const maxOf = (b: Battle, m: Mon) => pokemon(m, b.mode).maxHP() as number;

test('Protect blocks the other side\'s attack and fails when its user moves last', () => {
  const b = battle(mon('Machamp', ['Tackle']), mon('Snorlax', ['Protect', 'Body Slam']));
  const r = turn(b, act('Tackle'), act('Protect'));
  assert.match(r.text, /Snorlax uses Protect · it protects itself/);
  assert.match(r.text, /Machamp uses Tackle · Snorlax protected itself/);
  assert.equal(r.battle.foes[0].hp, 100);
  assert.equal(r.battle.foes[0].protectStreak, 1);

  // Moving last (a faster priority move first) means Protect does nothing.
  const late = turn(b, act('Tackle'), act('Protect'), 'player');
  assert.match(late.text, /it fails: it moved last/);
  assert.ok(late.battle.foes[0].hp < 100);
  assert.equal(late.battle.foes[0].protectStreak, 0);
});

test('a second Protect in a row is assumed to work unless the branch says it fails', () => {
  const foe = mon('Snorlax', ['Protect', 'Body Slam'], { previousMove: 'Protect' });
  assert.equal(protectStreak(foe), 1);
  assert.equal(protectStreak({ ...foe, protectPreviousTwo: true }), 2);
  assert.equal(protectStreak({ ...foe, previousMove: 'Body Slam', protectStreak: 3 }), 0);
  const b = battle(mon('Machamp', ['Tackle']), foe);
  const works = turn(b, act('Tackle'), act('Protect'));
  assert.match(works.text, /may fail when used twice in a row; assumed it works/);
  assert.equal(works.battle.foes[0].hp, 100);
  assert.equal(works.battle.foes[0].protectStreak, 2);
  const fails = turn(b, act('Tackle'), act('Protect', { protect: 'fails' }));
  assert.match(fails.text, /it fails: used again right after Protect/);
  assert.ok(fails.battle.foes[0].hp < 100);
  assert.equal(describeAction(b, 'foe', act('Protect', { protect: 'fails' })), 'Protect (fails, highest roll)');
});

test('shield variants punish contact; King\'s Shield lets status moves through', () => {
  const kings = battle(mon('Machamp', ['Close Combat', 'Will-O-Wisp']), mon('Skarmory', ["King's Shield"]));
  const hit = turn(kings, act('Close Combat'), act("King's Shield"));
  assert.match(hit.text, /Skarmory protected itself/);
  assert.equal(hit.battle.team[0].boosts.atk, -1);
  const status = turn(kings, act('Will-O-Wisp'), act("King's Shield"));
  assert.equal(status.battle.foes[0].status, 'brn');

  const spiky = battle(mon('Machamp', ['Close Combat']), mon('Chesnaught', ['Spiky Shield']));
  const r = turn(spiky, act('Close Combat'), act('Spiky Shield'));
  const max = maxOf(r.battle, r.battle.team[0]);
  assert.equal(hpOf(r.battle, r.battle.team[0]), max - Math.floor(max / 8));

  const bunker = battle(mon('Machamp', ['Close Combat', 'Focus Blast']), mon('Toxapex', ['Baneful Bunker']));
  assert.equal(turn(bunker, act('Close Combat'), act('Baneful Bunker')).battle.team[0].status, 'psn');
  assert.equal(turn(bunker, act('Focus Blast'), act('Baneful Bunker')).battle.team[0].status, '');

  // Unseen Fist goes through protection with contact moves.
  const fist = battle(mon('Machamp', ['Close Combat'], { ability: 'Unseen Fist' }), mon('Snorlax', ['Protect']));
  assert.ok(turn(fist, act('Close Combat'), act('Protect')).battle.foes[0].hp < 100);
});

test('High Jump Kick into Protect crashes for half the user\'s HP', () => {
  const b = battle(mon('Hitmonlee', ['High Jump Kick']), mon('Snorlax', ['Protect']));
  const r = turn(b, act('High Jump Kick'), act('Protect'));
  const max = maxOf(r.battle, r.battle.team[0]);
  assert.equal(hpOf(r.battle, r.battle.team[0]), max - Math.floor(max / 2));
  assert.match(r.text, /crashes/);
});

test('Endure leaves at least 1 HP this turn', () => {
  const b = battle(mon('Machamp', ['Close Combat'], { level: 100 }), mon('Pichu', ['Endure'], { level: 5 }));
  const r = turn(b, act('Close Combat'), act('Endure'));
  assert.equal(hpOf(r.battle, r.battle.foes[0]), 1);
  assert.match(r.text, /Pichu endures the hit/);
});

test('Explosion and similar moves make their user faint', () => {
  const b = battle(mon('Machamp', ['Bulk Up']), mon('Golem', ['Explosion', 'Memento']));
  const boom = turn(b, act('Bulk Up'), act('Explosion'));
  assert.equal(boom.battle.foes[0].hp, 0);
  assert.match(boom.text, /Golem faints from using Explosion/);
  assert.equal(boom.battle.emptyFoe, true);
  // It faints even when it misses or hits a Protect; Damp stops the move entirely.
  assert.equal(turn(b, act('Bulk Up'), act('Explosion', { outcome: 'miss' })).battle.foes[0].hp, 0);
  const shielded = battle(mon('Snorlax', ['Protect']), mon('Golem', ['Explosion']));
  const blocked = turn(shielded, act('Protect'), act('Explosion'), 'player');
  assert.equal(blocked.battle.team[0].hp, 100);
  assert.equal(blocked.battle.foes[0].hp, 0);
  const damp = battle(mon('Quagsire', ['Recover'], { ability: 'Damp' }), mon('Golem', ['Explosion']));
  const stopped = turn(damp, act('Recover'), act('Explosion'));
  assert.match(stopped.text, /Damp stops it/);
  assert.equal(stopped.battle.foes[0].hp, 100);
  // Memento faints after it lands; Final Gambit only when it hits.
  assert.equal(turn(b, act('Bulk Up'), act('Memento')).battle.foes[0].hp, 0);
  const gambit = battle(mon('Gengar', ['Shadow Ball']), mon('Machamp', ['Final Gambit']));
  assert.equal(turn(gambit, act('Shadow Ball', { outcome: 'min' }), act('Final Gambit')).battle.foes[0].hp > 0, true);
});

test('both sides fainting on the last Pokémon says so once', () => {
  const b = { ...battle(mon('Machamp', ['Bulk Up'], { level: 5 }), mon('Golem', ['Explosion'])), team: [mon('Machamp', ['Bulk Up'], { level: 5 })], foes: [mon('Golem', ['Explosion'])] } as Battle;
  const r = turn(b, act('Bulk Up'), act('Explosion'));
  assert.match(r.text, /Both sides have no Pokémon left/);
  assert.doesNotMatch(r.text, /you win|battle is lost/);
});

test('Curse: Ghost types trade half their HP for a curse that drains 1/4 each turn', () => {
  const b = battle(mon('Gengar', ['Curse']), mon('Snorlax', ['Curse']));
  const r = turn(b, act('Curse'), act('Curse'));
  const gengar = r.battle.team[0],
    snorlax = r.battle.foes[0];
  const gMax = maxOf(r.battle, gengar),
    sMax = maxOf(r.battle, snorlax);
  assert.equal(hpOf(r.battle, gengar), gMax - Math.floor(gMax / 2));
  assert.ok(snorlax.volatileStatus! & CURSED_BIT);
  assert.equal(hpOf(r.battle, snorlax), sMax - Math.floor(sMax / 4));
  // Snorlax isn't a Ghost: its Curse raises Attack and Defense and lowers Speed.
  assert.deepEqual([snorlax.boosts.atk, snorlax.boosts.def, snorlax.boosts.spe], [1, 1, -1]);
  // A second curse on the same target fails.
  const again = turn(r.battle, act('Curse'), act('Curse'));
  assert.match(again.text, /already cursed/);
});

test('Nightmare and curse show in the end-of-turn forecast', () => {
  const b = battle(mon('Gengar', ['Curse']), mon('Snorlax', ['Rest'], { status: 'slp', volatileStatus: NIGHTMARE_BIT | CURSED_BIT }));
  const names = residualDamage(b, 'foe').sources.map((s) => s.name);
  assert.deepEqual(names, ['Nightmare', 'Curse']);
  const awake = battle(mon('Gengar', ['Curse']), mon('Snorlax', ['Rest'], { volatileStatus: NIGHTMARE_BIT }));
  assert.deepEqual(residualDamage(awake, 'foe').sources, []);
});

test('Counter, Mirror Coat and Metal Burst return the damage taken this turn', () => {
  const b = battle(mon('Wobbuffet', ['Counter', 'Mirror Coat'], { level: 60 }), mon('Machamp', ['Tackle', 'Shadow Ball', 'Swords Dance']));
  const r = turn(b, act('Counter'), act('Tackle'));
  const lost = maxOf(b, b.team[0]) - hpOf(r.battle, r.battle.team[0]);
  assert.ok(lost > 0);
  assert.equal(maxOf(b, b.foes[0]) - hpOf(r.battle, r.battle.foes[0]), Math.min(maxOf(b, b.foes[0]), lost * 2));
  assert.match(r.text, /2× the damage it took/);
  // Wrong category, no hit, or an immune target: it fails.
  assert.match(turn(b, act('Mirror Coat'), act('Tackle')).text, /it fails: it wasn't hit by a special move/);
  assert.match(turn(b, act('Counter'), act('Swords Dance')).text, /it fails: it wasn't hit by a physical move/);
  const ghost = battle(mon('Wobbuffet', ['Counter']), mon('Gengar', ['Tackle']));
  assert.match(turn(ghost, act('Counter'), act('Tackle')).text, /Ghost types are immune/);
});
