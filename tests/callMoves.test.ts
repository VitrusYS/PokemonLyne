import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { assistChoices, copycatChoices, mirrorMoveChoices } from '../src/callMoves';
import { resolveTurn, validateTurnInput, type TurnAction } from '../src/turns';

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

test('Mirror Move copies the move the target just used; it fails on a move that cannot be mirrored', () => {
  const b = battle([mon('Pidgeotto', ['Mirror Move'])], [mon('Zigzagoon', ['Tackle', 'Growl'])]);
  const r = resolveTurn(b, { player: act('Mirror Move'), foe: act('Tackle'), first: 'foe', remaining: {} });
  assert.ok(!r.error, r.error);
  assert.ok(r.events.some((e) => e.text.includes('uses Mirror Move · copies Tackle')), texts(r));
  assert.ok(r.battle.foes[0].hp < 100, 'the copied Tackle hits');
  assert.equal(r.battle.team[0].pp![0], 9, 'Mirror Move spends its own PP');
  const none = resolveTurn(b, { player: act('Mirror Move'), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.ok(none.events.some((e) => e.text.includes('it fails: the target has no last move it can copy')), texts(none));
  const self = battle([mon('Pidgeotto', ['Mirror Move'])], [mon('Zigzagoon', ['Swords Dance'], { previousMove: 'Swords Dance' })]);
  assert.deepEqual(mirrorMoveChoices(self, 'player'), []);
});

test('Copycat copies the last move used in the battle, including earlier this turn', () => {
  const b = battle([mon('Togepi', ['Copycat'])], [mon('Zigzagoon', ['Growl', 'Tackle'])]);
  const r = resolveTurn(b, { player: act('Copycat'), foe: act('Growl'), first: 'foe', remaining: {} });
  assert.ok(r.events.some((e) => e.text.includes('uses Copycat · copies Growl')), texts(r));
  assert.equal(r.battle.lastMoveUsed, 'Growl');
  assert.equal(r.battle.foes[0].boosts.atk, -1);
  // Next turn Copycat moves first: the last move is still Growl from the turn before.
  const next = resolveTurn(r.battle, { player: act('Copycat'), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.ok(next.events.some((e) => e.text.includes('uses Copycat · copies Growl')), texts(next));
  const empty = resolveTurn(b, { player: act('Copycat'), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(empty.events.some((e) => e.text.includes('it fails: no move it can copy has been used yet')), texts(empty));
});

test('Copycat from a Live position offers both last moves when the order is unknown', () => {
  const b = battle([mon('Togepi', ['Copycat', 'Pound'], { previousMove: 'Pound' })], [mon('Zigzagoon', ['Growl'], { previousMove: 'Growl' })]);
  assert.deepEqual(copycatChoices(b, 'player'), ['Pound', 'Growl']);
  const open = resolveTurn(b, { player: act('Copycat'), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(open.events.some((e) => e.text.includes('copies Pound or Growl, whichever was used last · not assumed')), texts(open));
  const chosen = resolveTurn(b, { player: act('Copycat', { calledMove: 'Pound' }), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(chosen.events.some((e) => e.text.includes('uses Copycat · copies Pound')), texts(chosen));
  assert.ok(chosen.battle.foes[0].hp < 100);
});

test('Assist calls a move of another party Pokémon; Assist-proof moves are left out', () => {
  const b = battle(
    [mon('Skitty', ['Assist']), mon('Zigzagoon', ['Tackle', 'Protect']), mon('Wingull', ['Water Gun', 'Tackle'])],
    [mon('Poochyena', ['Growl'])],
  );
  assert.deepEqual(assistChoices(b, 'player'), ['Tackle', 'Water Gun']);
  const r = resolveTurn(b, { player: act('Assist', { calledMove: 'Water Gun' }), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(r.events.some((e) => e.text.includes('uses Assist · calls Water Gun (1 in 2)')), texts(r));
  assert.ok(r.battle.foes[0].hp < 100);
  const alone = battle([mon('Skitty', ['Assist'])], [mon('Poochyena', ['Growl'])]);
  const f = resolveTurn(alone, { player: act('Assist'), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(f.events.some((e) => e.text.includes('it fails: no other Pokémon in the party has a move it can call')), texts(f));
});

test('Metronome assumes nothing unless a move is chosen; called moves pass the turn check', () => {
  const b = battle([mon('Clefairy', ['Metronome'])], [mon('Zigzagoon', ['Growl'])]);
  const r = resolveTurn(b, { player: act('Metronome'), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(r.events.some((e) => e.text.includes('it calls a random move · not assumed')), texts(r));
  assert.equal(r.battle.foes[0].hp, 100);
  const hit = resolveTurn(b, { player: act('Metronome', { calledMove: 'Ember' }), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(hit.events.some((e) => e.text.includes('uses Metronome · calls Ember')), texts(hit));
  assert.ok(validateTurnInput({ player: act('Assist', { calledMove: 'Tackle' }), foe: act('Growl'), first: 'player', remaining: {} }));
  assert.ok(!validateTurnInput({ player: act('Tackle', { calledMove: 'Ember' }), foe: act('Growl'), first: 'player', remaining: {} }));
});

test('Transform copies stats except HP, types, ability, stat changes and moves with 5 PP; a switch gives them back', () => {
  const ditto = mon('Ditto', ['Transform'], { ability: 'Limber' });
  const target = mon('Machop', ['Karate Chop', 'Leer'], { ability: 'Guts' });
  target.boosts.atk = 2;
  const b = battle([ditto, mon('Zigzagoon', ['Tackle'])], [target]);
  const r = resolveTurn(b, { player: act('Transform'), foe: act('Leer'), first: 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  const d = r.battle.team[0];
  assert.ok(r.events.some((e) => e.text.includes('Ditto transforms into Machop')), texts(r));
  assert.deepEqual(d.moves, ['Karate Chop', 'Leer']);
  assert.deepEqual(d.pp, [5, 5]);
  assert.equal(d.ability, 'Guts');
  assert.deepEqual(d.currentTypes, ['Fighting']);
  assert.equal(d.boosts.atk, 2);
  assert.equal(d.transformed?.species, 'Machop');
  assert.ok(d.battleStats!.atk > d.battleStats!.hp / 2 && d.battleStats!.hp < 80, JSON.stringify(d.battleStats));
  // Karate Chop now works from the transformed Ditto.
  const hit = resolveTurn(r.battle, { player: act('Karate Chop'), foe: act('Leer'), first: 'player', remaining: {} });
  assert.ok(!hit.error, hit.error);
  assert.ok(hit.battle.foes[0].hp < 100);
  assert.equal(hit.battle.team[0].pp![0], 4);
  const again = resolveTurn(r.battle, { player: act('Leer'), foe: act('Leer'), first: 'player', remaining: {} });
  assert.ok(!again.error);
  const out = resolveTurn(r.battle, { player: { ...act(''), outcome: 'switch', switchIndex: 1 } as TurnAction, foe: act('Leer'), first: 'player', remaining: {} });
  assert.ok(!out.error, out.error);
  const back = resolveTurn(out.battle, { player: { ...act(''), outcome: 'switch', switchIndex: 0 } as TurnAction, foe: act('Leer'), first: 'player', remaining: {} });
  assert.ok(!back.error, back.error);
  const restored = back.battle.team[0];
  assert.deepEqual(restored.moves, ['Transform']);
  assert.equal(restored.ability, 'Limber');
  assert.equal(restored.transformed, undefined);
  assert.equal(restored.battleStats, undefined);
});

test('Transform fails when the user or the target has already transformed', () => {
  const b = battle([mon('Ditto', ['Transform'])], [mon('Ditto', ['Transform'])]);
  const first = resolveTurn(b, { player: act('Transform'), foe: act('Transform'), first: 'player', remaining: {} });
  assert.ok(first.events.some((e) => e.text.includes('has transformed itself')), texts(first));
});

test('Imprison stops the opponent from using moves its user also knows until the user leaves', () => {
  const b = battle([mon('Abra', ['Imprison', 'Tackle']), mon('Zigzagoon', ['Growl'])], [mon('Poochyena', ['Tackle', 'Growl'])]);
  const r = resolveTurn(b, { player: act('Imprison'), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  assert.ok(r.events.some((e) => e.text.includes("Poochyena can't use Tackle while Abra stays in")), texts(r));
  assert.ok(r.events.some((e) => e.text.includes("cannot use Tackle: Abra's Imprison")), texts(r));
  assert.equal(r.battle.team[0].hp, 100);
  const blocked = resolveTurn(r.battle, { player: act('Tackle'), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.match(blocked.error ?? '', /Imprisoned/);
  const free = resolveTurn(r.battle, { player: act('Tackle'), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(!free.error, free.error);
  const again = resolveTurn(r.battle, { player: act('Imprison'), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(again.events.some((e) => e.text.includes('it fails: already in effect')), texts(again));
  const out = resolveTurn(r.battle, { player: { ...act(''), outcome: 'switch', switchIndex: 1 } as TurnAction, foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(!out.error, out.error);
  const back = resolveTurn(out.battle, { player: { ...act(''), outcome: 'switch', switchIndex: 0 } as TurnAction, foe: act('Tackle'), first: 'player', remaining: {} });
  assert.ok(!back.error, back.error);
  assert.equal(back.battle.team[0].imprisoning, undefined);
});

test('Snatch takes the opponent\'s self-help move this turn', () => {
  const b = battle([mon('Absol', ['Snatch'])], [mon('Zigzagoon', ['Swords Dance', 'Tackle'])]);
  const r = resolveTurn(b, { player: act('Snatch'), foe: act('Swords Dance'), first: 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  assert.ok(r.events.some((e) => e.text.includes('Absol snatches it')), texts(r));
  assert.equal(r.battle.team[0].boosts.atk, 2);
  assert.equal(r.battle.foes[0].boosts.atk, 0);
  assert.equal(r.battle.playerSide.isSnatch, undefined, 'Snatch ends with the turn');
  const late = resolveTurn(b, { player: act('Snatch'), foe: act('Swords Dance'), first: 'foe', remaining: {} });
  assert.equal(late.battle.foes[0].boosts.atk, 2, 'a move used before Snatch is not stolen');
  const attack = resolveTurn(b, { player: act('Snatch'), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.ok(attack.battle.team[0].hp < 100, 'attacks are not snatched');
});

test('Mimic copies the target\'s last move until a switch; Sketch keeps it', () => {
  const b = battle([mon('Mr. Mime', ['Mimic', 'Sketch', 'Tackle']), mon('Zigzagoon', ['Growl'])], [mon('Poochyena', ['Bite', 'Sand Attack'], { previousMove: 'Bite' })]);
  const r = resolveTurn(b, { player: act('Mimic'), foe: act('Sand Attack'), first: 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  assert.ok(r.events.some((e) => e.text.includes('Mr. Mime learns Bite until it switches out')), texts(r));
  assert.deepEqual(r.battle.team[0].moves, ['Bite', 'Sketch', 'Tackle']);
  assert.equal(r.battle.team[0].pp![0], 25);
  const sketch = resolveTurn(r.battle, { player: act('Sketch'), foe: act('Bite'), first: 'foe', remaining: {} });
  assert.ok(sketch.events.some((e) => e.text.includes('it fails: Mr. Mime already knows Bite')), texts(sketch));
  const sand = resolveTurn(r.battle, { player: act('Sketch'), foe: act('Bite'), first: 'player', remaining: {} });
  assert.ok(sand.events.some((e) => e.text.includes('Mr. Mime sketches Sand Attack for good')), texts(sand));
  const out = resolveTurn(sand.battle, { player: { ...act(''), outcome: 'switch', switchIndex: 1 } as TurnAction, foe: act('Bite'), first: 'player', remaining: {} });
  const back = resolveTurn(out.battle, { player: { ...act(''), outcome: 'switch', switchIndex: 0 } as TurnAction, foe: act('Bite'), first: 'player', remaining: {} });
  assert.ok(!back.error, back.error);
  assert.deepEqual(back.battle.team[0].moves, ['Mimic', 'Sand Attack', 'Tackle']);
  assert.equal(back.battle.team[0].pp![0], 9);
});

test('Mirror Move copies the move a sleeping target called with Sleep Talk, not Sleep Talk itself', () => {
  const b = battle([mon('Pidgeotto', ['Mirror Move'])], [mon('Snorlax', ['Sleep Talk', 'Body Slam'], { status: 'slp' })]);
  const r = resolveTurn(b, {
    player: act('Mirror Move'), foe: act('Sleep Talk', { calledMove: 'Body Slam' }), first: 'foe', remaining: {},
  });
  assert.ok(!r.error, r.error);
  assert.equal(r.battle.foes[0].previousMove, 'Sleep Talk', 'Encore and Disable still see Sleep Talk');
  assert.ok(r.events.some((e) => e.text.includes('uses Mirror Move · copies Body Slam')), texts(r));
  // A stale record from an earlier call is ignored once the last move changes.
  const later = battle([mon('Pidgeotto', ['Mirror Move'])], [mon('Snorlax', ['Tackle'], { previousMove: 'Tackle', calledBy: { via: 'Sleep Talk', move: 'Body Slam' } })]);
  assert.deepEqual(mirrorMoveChoices(later, 'player'), ['Tackle']);
});
