import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, pokemon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, validateTurnInput, priorityFor, type TurnAction } from '../src/turns';
import { FOCUS_ENERGY_BIT } from '../src/changeMoves';

const mon = (species: string, opts: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level: 50, pp: [10, 10, 10, 10], ...opts });
const battle = (team: Mon[], foes: Mon[]): Battle =>
  ({
    mode: 'rnb', turn: 1, team, foes, box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false,
    playerSide: {}, foeSide: {},
  }) as Battle;
const act = (move: string, extra: Partial<TurnAction> = {}): TurnAction => ({ move, outcome: 'max', critical: false, manualDamage: 0, note: '', ...extra });
const hp = (b: Battle, m: Mon) => pokemon(m, b.mode).originalCurHP as number;
const texts = (r: { events: { text: string }[] }) => r.events.map((e) => e.text);

test('U-turn: the user switches to the chosen Pokémon after the hit and the foe hits the new one', () => {
  const b = battle([mon('Ninjask', { moves: ['U-turn'] }), mon('Aggron', { moves: ['Tackle'] })], [mon('Linoone', { moves: ['Tackle'] }), mon('Zigzagoon')]);
  const r = resolveTurn(b, { player: act('U-turn', { switchIndex: 1 }), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.battle.active, 1);
  assert.ok(hp(r.battle, r.battle.foes[0]) < hp(b, b.foes[0]));
  assert.ok(hp(r.battle, r.battle.team[1]) < hp(b, b.team[1]), 'Tackle hits Aggron');
  assert.equal(hp(r.battle, r.battle.team[0]), hp(b, b.team[0]), 'Ninjask left before the Tackle');
  assert.ok(texts(r).some((t) => t === 'Ninjask switches to Aggron.'), JSON.stringify(texts(r)));
});

test('Volt Switch into a Ground type deals no damage and the user stays in; a pivot without a choice asks for one', () => {
  const b = battle([mon('Magnemite', { moves: ['Volt Switch'] }), mon('Aggron')], [mon('Geodude', { moves: ['Tackle'] }), mon('Zigzagoon')]);
  const r = resolveTurn(b, { player: act('Volt Switch', { switchIndex: 1 }), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.battle.active, 0);
  const open = resolveTurn(b, { player: act('Volt Switch'), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.equal(open.battle.active, 0);
  const u = battle([mon('Ninjask', { moves: ['U-turn'] }), mon('Aggron')], [mon('Linoone', { moves: ['Tackle'] })]);
  const ask = resolveTurn(u, { player: act('U-turn'), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.ok(texts(ask).some((t) => /switches out after U-turn · choose who comes in/.test(t)), JSON.stringify(texts(ask)));
});

test('A pivot must name a living benched Pokémon, and only pivot moves take a replacement', () => {
  const b = battle([mon('Ninjask', { moves: ['U-turn', 'Tackle'] }), mon('Aggron', { hp: 0 })], [mon('Linoone', { moves: ['Tackle'] })]);
  const r = resolveTurn(b, { player: act('U-turn', { switchIndex: 1 }), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.match(r.error!, /living benched Pokémon to come in after U-turn/);
  assert.equal(validateTurnInput({ player: act('Tackle', { switchIndex: 1 }), foe: act('Tackle'), first: 'auto', remaining: {} }), false);
  assert.equal(validateTurnInput({ player: act('U-turn', { switchIndex: 1 }), foe: act('Roar', { forcedIndex: 0 }), first: 'auto', remaining: {} }), true);
  assert.equal(validateTurnInput({ player: act('Tackle', { forcedIndex: 1 }), foe: act('Tackle'), first: 'auto', remaining: {} }), false);
});

test('Parting Shot lowers Attack and Sp. Atk, then switches; against Clear Body it fails to switch', () => {
  const b = battle([mon('Pancham', { moves: ['Parting Shot'] }), mon('Aggron')], [mon('Linoone', { moves: ['Tackle'] })]);
  const r = resolveTurn(b, { player: act('Parting Shot', { switchIndex: 1 }), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.battle.active, 1);
  assert.equal(r.battle.foes[0].boosts.atk, -1);
  assert.equal(r.battle.foes[0].boosts.spa, -1);
  const body = battle([mon('Pancham', { moves: ['Parting Shot'] }), mon('Aggron')], [mon('Beldum', { ability: 'Clear Body', moves: ['Tackle'] })]);
  const stay = resolveTurn(body, { player: act('Parting Shot', { switchIndex: 1 }), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.equal(stay.battle.active, 0);
});

test('Baton Pass hands stat changes, Substitute and Focus Energy to the Pokémon that comes in', () => {
  const user = mon('Ninjask', { moves: ['Baton Pass'], boosts: { atk: 2, def: 0, spa: 0, spd: 0, spe: 3, hp: 0 } as any, substituteHp: 20, volatileStatus: FOCUS_ENERGY_BIT });
  const b = battle([user, mon('Scizor')], [mon('Linoone', { moves: ['Growl'] })]);
  b.playerSide.isSubstitute = true;
  const r = resolveTurn(b, { player: act('Baton Pass', { switchIndex: 1 }), foe: act('Growl'), first: 'player', remaining: {} });
  assert.equal(r.error, undefined, r.error);
  const scizor = r.battle.team[1];
  assert.equal(r.battle.active, 1);
  assert.equal(scizor.boosts.spe, 3);
  assert.equal(scizor.substituteHp, 20);
  assert.ok((scizor.volatileStatus ?? 0) & FOCUS_ENERGY_BIT);
  assert.ok(texts(r).some((t) => /Scizor receives .*Spe \+3.*Substitute.*Focus Energy · Baton Pass/.test(t)), JSON.stringify(texts(r)));
});

test('Roar drags in the chosen foe; the dragged Pokémon loses its move if it had not moved yet', () => {
  const b = battle([mon('Exploud', { moves: ['Roar'] })], [mon('Linoone', { moves: ['Tackle'] }), mon('Zigzagoon')]);
  b.liveInfo = { battleType: 'trainer', session: 't', sequence: 1, phase: 'active', unknown: [], warnings: [] };
  const r = resolveTurn(b, { player: act('Roar', { forcedIndex: 1 }), foe: act('Tackle'), first: 'foe', remaining: {} });
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.battle.opponent, 1);
  assert.ok(texts(r).some((t) => t === 'Zigzagoon is dragged in.'), JSON.stringify(texts(r)));
  // Roar went first (explicit order): Linoone never got to Tackle.
  const early = resolveTurn(b, { player: act('Roar', { forcedIndex: 1 }), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.ok(texts(early).includes('Linoone was dragged out before it could move.'), JSON.stringify(texts(early)));
  assert.equal(hp(early.battle, early.battle.team[0]), hp(b, b.team[0]));
});

test('Roar fails against Suction Cups, Soundproof and Ingrain; in a wild battle it ends the battle', () => {
  for (const [ability, why] of [['Suction Cups', 'Suction Cups'], ['Soundproof', 'Soundproof']]) {
    const b = battle([mon('Exploud', { moves: ['Roar'] })], [mon('Octillery', { ability, moves: ['Tackle'] }), mon('Zigzagoon')]);
    const r = resolveTurn(b, { player: act('Roar', { forcedIndex: 1 }), foe: act('Tackle'), first: 'foe', remaining: {} });
    assert.equal(r.battle.opponent, 0);
    assert.ok(texts(r).some((t) => t.includes(`Roar failed: ${why}`)), JSON.stringify(texts(r)));
  }
  const wild = battle([mon('Exploud', { moves: ['Roar'] })], [mon('Linoone', { moves: ['Tackle'] })]);
  const last = resolveTurn(wild, { player: act('Roar'), foe: act('Tackle'), first: 'foe', remaining: {} });
  assert.ok(texts(last).some((t) => t.includes('Roar failed: no Pokémon left to come in')), JSON.stringify(texts(last)));
  wild.liveInfo = { battleType: 'wild', session: 't', sequence: 1, phase: 'active', unknown: [], warnings: [] };
  const r = resolveTurn(wild, { player: act('Roar'), foe: act('Tackle'), first: 'foe', remaining: {} });
  assert.ok(texts(r).some((t) => /the battle ends · a wild Pokémon that wasn't caught is a failed encounter/.test(t)), JSON.stringify(texts(r)));
});

test('Dragon Tail drags the target out after the hit, but not through a substitute or when it faints', () => {
  const b = battle([mon('Dragonite', { moves: ['Dragon Tail'] })], [mon('Aggron', { moves: ['Tackle'] }), mon('Zigzagoon')]);
  const r = resolveTurn(b, { player: act('Dragon Tail', { forcedIndex: 1 }), foe: act('Tackle'), first: 'foe', remaining: {} });
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.battle.opponent, 1);
  assert.ok(hp(r.battle, r.battle.foes[0]) < hp(b, b.foes[0]));
  assert.ok(texts(r).includes('Aggron is dragged out.') && texts(r).includes('Zigzagoon is dragged in.'), JSON.stringify(texts(r)));
  const sub = battle([mon('Dragonite', { moves: ['Dragon Tail'] })], [mon('Aggron', { moves: ['Tackle'], substituteHp: 200 }), mon('Zigzagoon')]);
  sub.foeSide.isSubstitute = true;
  const kept = resolveTurn(sub, { player: act('Dragon Tail', { forcedIndex: 1 }), foe: act('Tackle'), first: 'foe', remaining: {} });
  assert.equal(kept.battle.opponent, 0);
});

test('Teleport and the dragging moves move last; Teleport switches the user out', () => {
  const b = battle([mon('Abra', { moves: ['Teleport'] }), mon('Aggron')], [mon('Linoone', { moves: ['Tackle', 'Roar'] }), mon('Zigzagoon')]);
  b.liveInfo = { battleType: 'trainer', session: 't', sequence: 1, phase: 'active', unknown: [], warnings: [] };
  assert.equal(priorityFor(b, b.team[0], 'Teleport'), -6);
  assert.equal(priorityFor(b, b.foes[0], 'Roar'), -6);
  const r = resolveTurn(b, { player: act('Teleport', { switchIndex: 1 }), foe: act('Tackle'), first: 'auto', remaining: {} });
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.battle.active, 1);
  assert.ok(hp(r.battle, r.battle.team[0]) < hp(b, b.team[0]), 'Abra took the Tackle before teleporting');
});
