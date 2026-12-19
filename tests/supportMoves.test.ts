import { test } from 'node:test';
import assert from 'node:assert/strict';
import { damage, makeMon, pokemon, type Battle, type Mon } from '../src/engine';
import { statusAction } from '../src/statusActions';
import { resolveTurn, advanceTurn, type TurnAction } from '../src/turns';
import { repeatEffectOptions } from '../src/aiPrediction';

const mon = (species: string, opts: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level: 50, pp: [10, 10, 10, 10], ...opts });
const battle = (player: Mon, foe: Mon, extra: Partial<Battle> = {}): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, mon('Zigzagoon')], foes: [foe, mon('Poochyena')], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false,
    playerSide: {}, foeSide: {}, ...extra,
  }) as Battle;
const act = (move: string, outcome: TurnAction['outcome'] = 'max'): TurnAction => ({ move, outcome, critical: false, manualDamage: 0, note: '' });
const texts = (r: { events: { text: string }[] }) => r.events.map((e) => e.text).join(' | ');
const hpOf = (b: Battle, m: Mon) => pokemon(m, b.mode).originalCurHP as number;

test('Floral Healing heals the target half, two thirds on Grassy Terrain', () => {
  const b = battle(mon('Comfey'), mon('Snorlax', { hp: 20 }));
  const max = pokemon(b.foes[0], 'rnb').maxHP();
  const before = hpOf(b, b.foes[0]);
  assert.match(statusAction(b, 'player', 'Floral Healing')![0], /^Floral Healing on Snorlax: \+/);
  assert.equal(hpOf(b, b.foes[0]), before + Math.floor(max / 2));
  const g = battle(mon('Comfey'), mon('Snorlax', { hp: 10 }), { terrain: 'Grassy' });
  const start = hpOf(g, g.foes[0]);
  statusAction(g, 'player', 'Floral Healing');
  assert.equal(hpOf(g, g.foes[0]), start + Math.floor((max * 2) / 3));
  assert.match(statusAction(battle(mon('Comfey'), mon('Snorlax')), 'player', 'Floral Healing')![0], /already full/);
});

test('Purify cures the target and heals the user; Jungle Healing heals a quarter and cures the user', () => {
  const b = battle(mon('Pyukumuku', { hp: 40 }), mon('Snorlax', { status: 'brn' }));
  const max = pokemon(b.team[0], 'rnb').maxHP();
  const before = hpOf(b, b.team[0]);
  const out = statusAction(b, 'player', 'Purify')!;
  assert.equal(b.foes[0].status, '');
  assert.match(out[0], /no longer burned/);
  assert.equal(hpOf(b, b.team[0]), before + Math.floor(max / 2));
  assert.match(statusAction(b, 'player', 'Purify')![0], /no status to cure/);

  const j = battle(mon('Celebi', { hp: 50, status: 'psn' }), mon('Snorlax'));
  const jMax = pokemon(j.team[0], 'rnb').maxHP();
  const jBefore = hpOf(j, j.team[0]);
  const jOut = statusAction(j, 'player', 'Jungle Healing')!;
  assert.equal(j.team[0].status, '');
  assert.equal(hpOf(j, j.team[0]), jBefore + Math.floor(jMax / 4));
  assert.equal(jOut.length, 2);
  assert.match(statusAction(battle(mon('Celebi'), mon('Snorlax')), 'player', 'Jungle Healing')![0], /failed/);
});

test('Corrosive Gas melts the target item unless Sticky Hold or a fixed item stops it', () => {
  const b = battle(mon('Salandit'), mon('Snorlax', { item: 'Leftovers' }));
  assert.deepEqual(statusAction(b, 'player', 'Corrosive Gas'), ["Snorlax's Leftovers melts away"]);
  assert.equal(b.foes[0].item, '');
  assert.equal(b.foes[0].previousItem, undefined);
  assert.match(statusAction(b, 'player', 'Corrosive Gas')![0], /holds no item/);
  const sticky = battle(mon('Salandit'), mon('Muk', { item: 'Black Sludge', ability: 'Sticky Hold' }));
  assert.match(statusAction(sticky, 'player', 'Corrosive Gas')![0], /Sticky Hold/);
  assert.equal(sticky.foes[0].item, 'Black Sludge');
});

test('Magic Powder makes the target Psychic; Grass types are immune to powder', () => {
  const b = battle(mon('Hatenna'), mon('Snorlax'));
  assert.deepEqual(statusAction(b, 'player', 'Magic Powder'), ['Snorlax becomes Psychic type']);
  assert.deepEqual(pokemon(b.foes[0], 'rnb').types, ['Psychic']);
  const grass = battle(mon('Hatenna'), mon('Treecko'));
  assert.match(statusAction(grass, 'player', 'Magic Powder')![0], /Grass types block powder/);
});

test('Camouflage follows the terrain and assumes nothing without one', () => {
  const b = battle(mon('Kecleon'), mon('Snorlax'), { terrain: 'Misty' });
  assert.deepEqual(statusAction(b, 'player', 'Camouflage'), ['Kecleon becomes Fairy type']);
  const plain = battle(mon('Kecleon'), mon('Snorlax'));
  assert.match(statusAction(plain, 'player', 'Camouflage')![0], /not assumed/);
  assert.deepEqual(pokemon(plain.team[0], 'rnb').types, ['Normal']);
});

test('Conversion 2 lists the types that resist the target\'s last move', () => {
  const b = battle(mon('Porygon2'), mon('Snorlax', { previousMove: 'Dragon Claw' }));
  assert.match(statusAction(b, 'player', 'Conversion 2')![0], /becomes (Steel or Fairy|Fairy or Steel) type at random \(resists Dragon\)/);
  // Already Steel: only Fairy is left, so that's the type.
  const steel = battle(mon('Porygon2', { currentTypes: ['Steel'] }), mon('Snorlax', { previousMove: 'Dragon Claw' }));
  assert.deepEqual(statusAction(steel, 'player', 'Conversion 2'), ['Porygon2 becomes Fairy type']);
  assert.match(statusAction(battle(mon('Porygon2'), mon('Snorlax')), 'player', 'Conversion 2')![0], /hasn't used a move/);
});

test('Flower Shield and Rototiller raise Grass types; Gear Up needs Plus or Minus', () => {
  const b = battle(mon('Treecko'), mon('Snorlax'));
  assert.deepEqual(statusAction(b, 'player', 'Flower Shield'), ["Treecko's Defense +1 (now +1)"]);
  assert.equal(b.foes[0].boosts.def, 0);
  assert.match(statusAction(battle(mon('Pikachu'), mon('Snorlax')), 'player', 'Rototiller')![0], /no grounded Grass-type/);
  const both = battle(mon('Treecko'), mon('Oddish'));
  statusAction(both, 'foe', 'Rototiller');
  assert.equal(both.team[0].boosts.atk, 1);
  assert.equal(both.foes[0].boosts.spa, 1);
  assert.match(statusAction(battle(mon('Pikachu'), mon('Snorlax')), 'player', 'Gear Up')![0], /Plus or Minus/);
  const plus = battle(mon('Plusle', { ability: 'Plus' }), mon('Snorlax'));
  statusAction(plus, 'player', 'Magnetic Flux');
  assert.equal(plus.team[0].boosts.def, 1);
  assert.equal(plus.team[0].boosts.spd, 1);
});

test('Court Change swaps screens, hazards and their timers between the sides', () => {
  const b = battle(mon('Cinderace'), mon('Snorlax'), {
    playerSide: { isSR: true, spikes: 2 } as any,
    foeSide: { isReflect: true } as any,
    effectTurns: { 'foeSide.isReflect': 3 },
  });
  assert.match(statusAction(b, 'player', 'Court Change')![0], /Reflect, Stealth Rock and Spikes/);
  assert.equal((b.playerSide as any).isReflect, true);
  assert.equal(b.effectTurns!['playerSide.isReflect'], 3);
  assert.equal(b.effectTurns!['foeSide.isReflect'], undefined);
  assert.equal((b.foeSide as any).isSR, true);
  assert.equal((b.foeSide as any).spikes, 2);
  assert.ok(!(b.playerSide as any).isSR);
});

test('Fairy Lock stops switching during the next turn, then wears off', () => {
  const b = battle(mon('Klefki', { moves: ['Fairy Lock', 'Tackle'] }), mon('Snorlax', { moves: ['Tackle'] }));
  const r = resolveTurn(b, { player: act('Fairy Lock'), foe: act('Tackle', 'miss'), first: 'auto', remaining: {} });
  assert.equal(r.battle.fairyLock, true, texts(r));
  const stuck = resolveTurn(r.battle, { player: { ...act(''), outcome: 'switch', switchIndex: 1 }, foe: act('Tackle', 'miss'), first: 'auto', remaining: {} });
  assert.match(stuck.error ?? '', /Fairy Lock/);
  const next = resolveTurn(r.battle, { player: act('Tackle', 'miss'), foe: act('Tackle', 'miss'), first: 'auto', remaining: {} });
  assert.ok(!next.battle.fairyLock, texts(next));
  const free = resolveTurn(next.battle, { player: { ...act(''), outcome: 'switch', switchIndex: 1 }, foe: act('Tackle', 'miss'), first: 'auto', remaining: {} });
  assert.equal(free.error, undefined);
});

test('Ion Deluge makes Normal moves Electric for the rest of the turn', () => {
  const b = battle(mon('Zigzagoon', { moves: ['Tackle'] }), mon('Gyarados'));
  const plain = damage(b, 'player', 'Tackle');
  statusAction(b, 'player', 'Ion Deluge');
  const shocked = damage(b, 'player', 'Tackle');
  assert.equal(shocked.type, 'Electric');
  assert.ok(shocked.max > plain.max * 2, `${shocked.max} vs ${plain.max}`);
  assert.equal(advanceTurn(b).ionDeluge, undefined);
});

test('Quick Guard, Wide Guard, Crafty Shield and Mat Block each block their kind of move', () => {
  const run = (guard: string, foeMove: string, extra: Partial<Mon> = {}) => {
    const b = battle(mon('Hitmontop', { moves: [guard, 'Tackle'], ...extra }), mon('Slowpoke', { moves: [foeMove] }));
    return resolveTurn(b, { player: act(guard), foe: act(foeMove), first: 'auto', remaining: {} });
  };
  assert.match(texts(run('Quick Guard', 'Quick Attack')), /protected itself/);
  assert.doesNotMatch(texts(run('Quick Guard', 'Tackle')), /protected itself/);
  assert.match(texts(run('Wide Guard', 'Earthquake')), /protected itself/);
  assert.doesNotMatch(texts(run('Wide Guard', 'Tackle')), /protected itself/);
  const shielded = run('Crafty Shield', 'Thunder Wave');
  assert.match(texts(shielded), /protected itself/);
  assert.equal(shielded.battle.team[0].status, '');
  assert.doesNotMatch(texts(run('Crafty Shield', 'Tackle')), /protected itself/);
  const mat = run('Mat Block', 'Tackle');
  assert.match(texts(mat), /blocks damaging moves/);
  assert.match(texts(mat), /protected itself/);
  // Mat Block only works on the first turn after coming in.
  const late = run('Mat Block', 'Tackle', { firstTurn: false });
  assert.match(texts(late), /only works on the first turn/);
});

test('Nature Power turns into the terrain move; After You and Quash fail in singles', () => {
  const b = battle(mon('Shiftry', { moves: ['Nature Power'] }), mon('Snorlax', { moves: ['Tackle'] }), { terrain: 'Electric' });
  const r = resolveTurn(b, { player: act('Nature Power'), foe: act('Tackle', 'miss'), first: 'auto', remaining: {} });
  assert.match(texts(r), /Nature Power · turns into Thunderbolt/);
  assert.ok(hpOf(r.battle, r.battle.foes[0]) < hpOf(b, b.foes[0]), texts(r));
  const plain = battle(mon('Shiftry', { moves: ['Nature Power'] }), mon('Snorlax', { moves: ['Tackle'] }));
  assert.match(texts(resolveTurn(plain, { player: act('Nature Power'), foe: act('Tackle', 'miss'), first: 'auto', remaining: {} })), /depends on where the battle takes place/);
  assert.deepEqual(statusAction(plain, 'player', 'After You'), ['After You fails in a single battle']);
  assert.deepEqual(statusAction(plain, 'player', 'Quash'), ['Quash fails in a single battle']);
});

test('Enemy AI odds count the new moves as failing when they would', () => {
  const moves = ['After You', 'Quash', 'Fairy Lock', 'Purify'];
  const b = battle(mon('Snorlax'), mon('Salandit', { moves }), { fairyLock: true });
  const b2 = battle(mon('Snorlax'), mon('Salandit', { moves: ['Corrosive Gas', 'Gear Up', 'Flower Shield', 'Conversion 2'] }));
  const failed = [...Object.keys(repeatEffectOptions(b)), ...Object.keys(repeatEffectOptions(b2))];
  for (const move of ['After You', 'Quash', 'Fairy Lock', 'Purify', 'Corrosive Gas', 'Gear Up', 'Flower Shield', 'Conversion 2'])
    assert.ok(failed.includes('knownFailure:' + move), move);
  const ok = Object.keys(repeatEffectOptions(battle(mon('Treecko', { status: 'par', item: 'Oran Berry', previousMove: 'Tackle' }), mon('Plusle', { ability: 'Plus', moves: ['Purify', 'Corrosive Gas', 'Gear Up', 'Flower Shield'] }))));
  for (const move of ['Purify', 'Corrosive Gas', 'Gear Up', 'Flower Shield', 'Conversion 2', 'Fairy Lock'])
    assert.ok(!ok.includes('knownFailure:' + move), move);
});

test('Me First copies the target\'s damaging move with 1.5× power when its user moves first', () => {
  const fast = () => battle(mon('Crobat', { moves: ['Me First'] }), mon('Snorlax', { moves: ['Body Slam', 'Yawn'] }));
  const b = fast();
  const r = resolveTurn(b, { player: act('Me First'), foe: act('Body Slam', 'miss'), first: 'auto', remaining: {} });
  assert.match(texts(r), /Me First · copies Body Slam with 1\.5× power/);
  const dealt = hpOf(b, b.foes[0]) - hpOf(r.battle, r.battle.foes[0]);
  const normal = damage(fast(), 'player', 'Body Slam').max;
  assert.ok(dealt > normal * 1.3 && dealt <= Math.ceil(normal * 1.6), `${dealt} vs ${normal}`);
  assert.equal(fast().team[0].moveEdits, undefined);
  assert.equal(r.battle.team[0].moveEdits, undefined);
  const status = resolveTurn(fast(), { player: act('Me First'), foe: act('Yawn'), first: 'auto', remaining: {} });
  assert.match(texts(status), /Me First · it fails: the target isn't using a damaging move/);
  const slow = battle(mon('Snorlax', { moves: ['Me First'] }), mon('Crobat', { moves: ['Wing Attack'] }));
  assert.match(texts(resolveTurn(slow, { player: act('Me First'), foe: act('Wing Attack', 'miss'), first: 'auto', remaining: {} })), /Me First · it fails: it moved last/);
});

test('Howl raises its user, not the opponent; partner-only moves fail in a single battle', () => {
  const b = battle(mon('Poochyena'), mon('Zigzagoon'));
  assert.deepEqual(statusAction(b, 'player', 'Howl'), ["Poochyena's Attack +1 (now +1)"]);
  assert.equal(b.team[0].boosts.atk, 1);
  assert.equal(b.foes[0].boosts.atk, 0);
  for (const move of ['Helping Hand', 'Follow Me', 'Rage Powder', 'Spotlight', 'Aromatic Mist', 'Coaching']) {
    const c = battle(mon('Clefairy'), mon('Zigzagoon'));
    assert.deepEqual(statusAction(c, 'player', move), [`${move} fails in a single battle`]);
    assert.deepEqual(c.foes[0].boosts, b.foes[0].boosts, move);
  }
  const moves = ['Helping Hand', 'Follow Me', 'Coaching', 'Howl'];
  const failed = Object.keys(repeatEffectOptions(battle(mon('Snorlax'), mon('Electrike', { moves }))));
  for (const move of moves.slice(0, 3)) assert.ok(failed.includes('knownFailure:' + move), move);
  assert.ok(!failed.includes('knownFailure:Howl'));
});

test('Miracle Eye lets Psychic moves hit a Dark type until it switches out', () => {
  const b = battle(mon('Natu', { moves: ['Miracle Eye', 'Psychic'] }), mon('Poochyena', { moves: ['Tackle'] }));
  assert.equal(damage(b, 'player', 'Psychic').max, 0);
  assert.deepEqual(statusAction(b, 'player', 'Miracle Eye'), ['Poochyena is identified: Psychic moves hit it, evasion ignored']);
  const hit = damage(b, 'player', 'Psychic');
  assert.ok(hit.max > 0, JSON.stringify(hit));
  assert.match(hit.note ?? '', /Miracle Eye/);
  const r = resolveTurn(b, { player: act('Psychic'), foe: act('Tackle', 'miss'), first: 'player', remaining: {} });
  assert.ok(hpOf(r.battle, r.battle.foes[0]) < hpOf(b, b.foes[0]), texts(r));
});

test('Electrify makes the target\'s move Electric this turn; it fails once the target moved', () => {
  // An Electric Tackle can't touch a Ground type.
  const b = battle(mon('Sandshrew', { moves: ['Electrify'] }), mon('Geodude', { moves: ['Tackle'] }));
  const r = resolveTurn(b, { player: act('Electrify'), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.match(texts(r), /Geodude's move this turn becomes Electric type/);
  assert.equal(hpOf(r.battle, r.battle.team[0]), hpOf(b, b.team[0]), texts(r));
  assert.equal(r.battle.foes[0].electrified, undefined, 'the effect ends with the turn');
  const late = resolveTurn(b, { player: act('Electrify'), foe: act('Tackle'), first: 'foe', remaining: {} });
  assert.match(texts(late), /Electrify failed: Geodude already moved this turn/);
});

test('Powder makes a Fire move explode for a quarter of the user\'s max HP', () => {
  const b = battle(mon('Vivillon', { moves: ['Powder'] }), mon('Torchic', { moves: ['Ember'] }));
  const max = pokemon(b.foes[0], 'rnb').maxHP();
  const r = resolveTurn(b, { player: act('Powder'), foe: act('Ember'), first: 'player', remaining: {} });
  assert.match(texts(r), /Torchic uses Ember · it explodes in the powder and fails/);
  assert.equal(hpOf(r.battle, r.battle.foes[0]), max - Math.floor(max / 4));
  assert.equal(hpOf(r.battle, r.battle.team[0]), hpOf(b, b.team[0]));
  const grass = battle(mon('Vivillon', { moves: ['Powder'] }), mon('Treecko', { moves: ['Pound'] }));
  assert.deepEqual(statusAction(grass, 'player', 'Powder'), ['Powder failed: Treecko is immune to powder']);
});
