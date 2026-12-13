import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, pokemon, type Battle, type Mon } from '../src/engine';
import { statusAction } from '../src/statusActions';
import { resolveEndTurn } from '../src/endTurn';
import { switchEntry } from '../src/battleEffects';
import { repeatEffectOptions } from '../src/aiPrediction';
import { DESTINY_BOND_BIT, ESCAPE_BIT } from '../src/faintMoves';
import { resolveTurn, type TurnAction } from '../src/turns';

const battle = (player: Mon, foe: Mon): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, mon('Zigzagoon')], foes: [foe, mon('Poochyena')], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false,
    playerSide: {}, foeSide: {},
  }) as Battle;
const mon = (species: string, opts: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level: 50, pp: [10, 10, 10, 10], ...opts });
const hp = (b: Battle, m: Mon) => pokemon(m, b.mode).originalCurHP as number;
const act = (move: string, outcome: TurnAction['outcome'] = 'max'): TurnAction => ({ move, outcome, critical: false, manualDamage: 0, note: '' });

test('Destiny Bond takes the attacker down when it knocks the user out before the user moves again', () => {
  const b = battle(mon('Machamp', { moves: ['Knock Off'] }), mon('Duskull', { level: 10, moves: ['Destiny Bond', 'Astonish'] }));
  b.foes[0].volatileStatus = DESTINY_BOND_BIT;
  const r = resolveTurn(b, { player: act('Knock Off'), foe: act('Astonish'), first: 'player', remaining: {} });
  assert.equal(r.error, undefined, r.error);
  assert.equal(hp(r.battle, r.battle.foes[0]), 0);
  assert.equal(hp(r.battle, r.battle.team[0]), 0);
  assert.ok(r.events.some((e) => e.text.includes('took Machamp down with it · Destiny Bond')), JSON.stringify(r.events));

  // The bond ends once its user moves: moving first and then fainting doesn't trigger it.
  const late = resolveTurn(b, { player: act('Knock Off'), foe: act('Astonish', 'miss'), first: 'foe', remaining: {} });
  assert.equal(hp(late.battle, late.battle.foes[0]), 0);
  assert.ok(hp(late.battle, late.battle.team[0]) > 0);
});

test('Destiny Bond: using it sets the bond, and in Run & Bun it works twice in a row', () => {
  const b = battle(mon('Zigzagoon'), mon('Duskull', { moves: ['Destiny Bond'] }));
  assert.match(statusAction(b, 'foe', 'Destiny Bond')![0], /Destiny Bond · if a move knocks it out/);
  assert.ok(b.foes[0].volatileStatus! & DESTINY_BOND_BIT);
  b.foes[0].previousMove = 'Destiny Bond';
  assert.match(statusAction(b, 'foe', 'Destiny Bond')![0], /Destiny Bond · if a move knocks it out/);
  assert.ok(!repeatEffectOptions(b)['knownFailure:Destiny Bond']);
});

test('Perish Song: count 3, 2, 1, 0 at the end of each turn, then both faint; Soundproof and switching escape it', () => {
  const b = battle(mon('Lapras'), mon('Zigzagoon'));
  assert.match(statusAction(b, 'player', 'Perish Song')![0], /^Perish Song: Lapras and Zigzagoon faint after three more turns/);
  let pos = b;
  const counts: string[] = [];
  for (let i = 0; i < 4; i++) {
    const end = resolveEndTurn(pos);
    counts.push(end.events.filter((e) => e.text.startsWith('Lapras · Perish Song')).map((e) => e.text).join());
    pos = end.battle;
  }
  assert.deepEqual(counts.slice(0, 3), ['Lapras · Perish Song: perish count 3.', 'Lapras · Perish Song: perish count 2.', 'Lapras · Perish Song: perish count 1.']);
  assert.match(counts[3], /perish count 0 · fainted/);
  assert.equal(pos.team[0].hp, 0);
  assert.equal(pos.foes[0].hp, 0);

  const proof = battle(mon('Lapras'), mon('Whismur', { ability: 'Soundproof' }));
  assert.match(statusAction(proof, 'player', 'Perish Song')![0], /Lapras faints after three more turns .*Whismur: Soundproof/);
  assert.equal(proof.foes[0].perishCount, undefined);
  const out = switchEntry(switchEntry(proof, 'player', 1).battle, 'player', 0).battle;
  assert.equal(out.team[0].perishCount, undefined);
});

test('Mean Look keeps the target in until the trapper leaves; Ghost types and Shed Shell escape', () => {
  const b = battle(mon('Zigzagoon'), mon('Umbreon', { moves: ['Mean Look'] }));
  assert.deepEqual(statusAction(b, 'foe', 'Mean Look'), ["Zigzagoon can't switch out while Umbreon stays in"]);
  assert.ok(repeatEffectOptions(b)['knownFailure:Mean Look']);
  const r = resolveTurn(b, { player: { ...act(''), outcome: 'switch', switchIndex: 1 }, foe: act('Mean Look'), first: 'auto', remaining: {} });
  assert.match(r.error ?? '', /can't escape/);
  // The trapper switching out frees it.
  const freed = switchEntry(b, 'foe', 1).battle;
  assert.equal((freed.team[0].volatileStatus ?? 0) & ESCAPE_BIT, 0);

  const ghost = battle(mon('Duskull'), mon('Umbreon'));
  assert.deepEqual(statusAction(ghost, 'foe', 'Block'), ["Block failed: Ghost types can't be trapped"]);
  const shell = battle(mon('Zigzagoon', { item: 'Shed Shell' }), mon('Umbreon'));
  statusAction(shell, 'foe', 'Mean Look');
  const away = resolveTurn(shell, { player: { ...act(''), outcome: 'switch', switchIndex: 1 }, foe: act('Tackle', 'miss'), first: 'auto', remaining: {} });
  assert.equal(away.error, undefined, away.error);
});

test('Healing Wish: the user faints and the next hurt Pokémon to come in is fully healed', () => {
  const b = battle(mon('Clefairy', { moves: ['Healing Wish'] }), mon('Zigzagoon', { moves: ['Tackle'] }));
  b.team[1].hp = 20;
  b.team[1].status = 'psn';
  const r = resolveTurn(b, { player: act('Healing Wish'), foe: act('Tackle', 'miss'), first: 'player', remaining: {} });
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.battle.team[0].hp, 0);
  assert.equal(r.battle.playerSide.healingWish, 'Healing Wish');
  const next = switchEntry(r.battle, 'player', 1);
  assert.equal(next.battle.team[1].hp, 100);
  assert.equal(next.battle.team[1].status, '');
  assert.ok(next.report.events.includes('Healing Wish: fully healed'));
  assert.equal(next.battle.playerSide.healingWish, undefined);

  // Without anyone to switch in it fails and the user stays.
  const alone = battle(mon('Clefairy', { moves: ['Healing Wish'] }), mon('Zigzagoon', { moves: ['Tackle'] }));
  alone.team[1].hp = 0;
  const lone = resolveTurn(alone, { player: act('Healing Wish'), foe: act('Tackle', 'miss'), first: 'player', remaining: {} });
  assert.ok(lone.battle.team[0].hp > 0);
  assert.ok(lone.events.some((e) => e.text.includes('Healing Wish failed: no Pokémon left to switch in')));
});

test('Grudge: the move that knocks the user out before it moves again loses all its PP', () => {
  const b = battle(mon('Machamp', { moves: ['Knock Off', 'Tackle'] }), mon('Duskull', { level: 10, moves: ['Grudge'] }));
  const r = resolveTurn(b, { player: act('Knock Off'), foe: act('Grudge'), first: 'foe', remaining: {} });
  assert.equal(r.error, undefined, r.error);
  assert.equal(hp(r.battle, r.battle.foes[0]), 0);
  assert.equal(r.battle.team[0].pp![0], 0);
  assert.equal(r.battle.team[0].pp![1], 10);
  assert.ok(r.events.some((e) => e.text === "Machamp's Knock Off lost all its PP · Grudge."), JSON.stringify(r.events));
  // Moving again ends it.
  const later = resolveTurn(b, { player: act('Knock Off'), foe: act('Grudge'), first: 'player', remaining: {} });
  assert.equal(later.battle.team[0].pp![0], 9);
});
