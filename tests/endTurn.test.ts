import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, pokemon, type Battle, type Mon } from '../src/engine';
import { resolveEndTurn } from '../src/endTurn';

const battle = (player: Mon, foe: Mon, extra: Partial<Battle> = {}): Battle =>
  ({
    mode: 'rnb',
    turn: 1,
    team: [player],
    foes: [foe],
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
const hpOf = (m: Mon) => pokemon(m, 'rnb').originalCurHP as number;
const maxOf = (m: Mon) => pokemon(m, 'rnb').maxHP() as number;
const mon = (species: string, opts: any = {}) => makeMon(species, 'rnb', { level: 30, ...opts });

test('Leftovers heals a sixteenth, never past full', () => {
  const p = mon('Snorlax', { item: 'Leftovers', ability: 'Thick Fat' });
  p.hp = 50;
  const full = mon('Snorlax', { item: 'Leftovers', ability: 'Thick Fat' });
  const r = resolveEndTurn(battle(p, full));
  const max = maxOf(p);
  assert.equal(hpOf(r.battle.team[0]) - hpOf(p), Math.floor(max / 16));
  assert.equal(r.battle.foes[0].hp, 100);
  assert.equal(r.events.length, 1);
});

test('Klutz and a suppressed item stop Leftovers', () => {
  const p = mon('Lopunny', { item: 'Leftovers', ability: 'Klutz' });
  p.hp = 50;
  const f = mon('Snorlax', { item: 'Leftovers' });
  f.hp = 50;
  f.itemSuppressed = true;
  const r = resolveEndTurn(battle(p, f));
  assert.deepEqual(r.events, []);
});

test('Leech Seed drains the seeded side and heals the other; Liquid Ooze hurts instead', () => {
  const seeded = mon('Tentacruel', { ability: 'Clear Body' });
  const seeder = mon('Breloom');
  seeder.hp = 50;
  const r = resolveEndTurn(battle(seeder, seeded, { foeSide: { isSeeded: true } }));
  const drained = Math.floor(maxOf(seeded) / 8);
  assert.equal(hpOf(seeded) - hpOf(r.battle.foes[0]), drained);
  assert.equal(hpOf(r.battle.team[0]) - hpOf(seeder), drained);

  const ooze = mon('Tentacruel', { ability: 'Liquid Ooze' });
  const r2 = resolveEndTurn(battle(seeder, ooze, { foeSide: { isSeeded: true } }));
  assert.equal(hpOf(seeder) - hpOf(r2.battle.team[0]), drained);
  assert.ok(r2.events.some((e) => /Liquid Ooze/.test(e.text)));
});

test('Toxic damage grows with the counter, and the counter ticks up', () => {
  const p = mon('Snorlax', { status: 'tox' });
  p.toxicCounter = 2;
  const r = resolveEndTurn(battle(p, mon('Pikachu')));
  assert.equal(hpOf(p) - hpOf(r.battle.team[0]), Math.floor(maxOf(p) / 16) * 3);
  assert.equal(r.battle.team[0].toxicCounter, 3);
});

test('an unknown Toxic counter is a range with a warning', () => {
  const p = mon('Snorlax', { status: 'tox' });
  const low = resolveEndTurn(battle(p, mon('Pikachu')), 'min');
  const high = resolveEndTurn(battle(p, mon('Pikachu')), 'max');
  assert.ok(hpOf(low.battle.team[0]) > hpOf(high.battle.team[0]));
  assert.ok(high.warnings.some((w) => /Toxic counter unknown/.test(w)));
});

test('Poison Heal heals instead of taking poison damage; Magic Guard takes none', () => {
  const heal = mon('Breloom', { ability: 'Poison Heal', status: 'tox' });
  heal.hp = 50;
  heal.toxicCounter = 4;
  const r = resolveEndTurn(battle(heal, mon('Pikachu')));
  assert.equal(hpOf(r.battle.team[0]) - hpOf(heal), Math.floor(maxOf(heal) / 8));

  const guard = mon('Clefable', { ability: 'Magic Guard', status: 'brn' });
  const r2 = resolveEndTurn(battle(guard, mon('Pikachu'), { weather: 'Sand' }));
  assert.equal(r2.battle.team[0].hp, 100);
});

test('sandstorm hurts everyone not immune, except on the turn it ends', () => {
  const p = mon('Pikachu'),
    f = mon('Golem');
  const r = resolveEndTurn(battle(p, f, { weather: 'Sand' }));
  assert.equal(hpOf(p) - hpOf(r.battle.team[0]), Math.floor(maxOf(p) / 16));
  assert.equal(r.battle.foes[0].hp, 100);
  const ending = resolveEndTurn(battle(p, f, { weather: 'Sand', effectTurns: { weather: 1 } }));
  assert.equal(ending.battle.team[0].hp, 100);
});

test('Cloud Nine on either side stops weather damage and weather healing', () => {
  const dish = mon('Ludicolo', { ability: 'Rain Dish' });
  dish.hp = 50;
  const r = resolveEndTurn(battle(dish, mon('Golduck', { ability: 'Cloud Nine' }), { weather: 'Rain' }));
  assert.equal(r.battle.team[0].hp, 50);
  const r2 = resolveEndTurn(battle(dish, mon('Pikachu'), { weather: 'Rain' }));
  assert.equal(hpOf(r2.battle.team[0]) - hpOf(dish), Math.floor(maxOf(dish) / 16));
});

test('residual damage can knock out, and a fainted Pokémon takes nothing more', () => {
  const p = mon('Pikachu', { status: 'brn' });
  p.hp = 1;
  const r = resolveEndTurn(battle(p, mon('Snorlax'), { weather: 'Sand' }));
  assert.equal(r.battle.team[0].hp, 0);
  assert.equal(r.events.filter((e) => /fainted/.test(e.text)).length, 1);
  assert.equal(r.events.filter((e) => e.text.startsWith('Pikachu')).length, 1);
});

test('trap, Encore, Disable and Taunt timers count down and clear their move on expiry', () => {
  const p = mon('Pikachu', { moves: ['Thunderbolt', 'Quick Attack'] });
  p.trappingTurnsRemaining = 1;
  p.trappingMove = 'Wrap';
  p.encoreTurnsRemaining = 1;
  p.encoreMove = 'Quick Attack';
  p.disableTurnsRemaining = 2;
  p.disabledMove = 'Thunderbolt';
  p.tauntTurnsRemaining = 1;
  const r = resolveEndTurn(battle(p, mon('Snorlax')));
  const m = r.battle.team[0];
  assert.equal(m.trappingTurnsRemaining, 0);
  assert.equal(m.trappingMove, undefined);
  assert.equal(m.encoreMove, undefined);
  assert.equal(m.disableTurnsRemaining, 1);
  assert.equal(m.disabledMove, 'Thunderbolt');
  assert.equal(m.tauntTurnsRemaining, 0);
  assert.equal(r.events.filter((e) => e.phase === 'timer').length, 3);
  // A trap on its last turn frees without damage.
  assert.equal(m.hp, 100);
});

test('the input battle is never changed', () => {
  const p = mon('Snorlax', { item: 'Leftovers', status: 'brn' });
  p.hp = 50;
  const b = battle(p, mon('Pikachu'), { weather: 'Sand' });
  const before = JSON.stringify(b);
  resolveEndTurn(b);
  assert.equal(JSON.stringify(b), before);
});

test('Flame Orb and Toxic Orb give their status at the end of the turn, not to an immune holder', () => {
  const r = resolveEndTurn(battle(mon('Zigzagoon', { item: 'Flame Orb', ability: 'Guts' }), mon('Poochyena')));
  assert.equal(r.battle.team[0].status, 'brn');
  assert.equal(hpOf(r.battle.team[0]), maxOf(r.battle.team[0]), 'no burn damage the turn the orb activates');
  assert.ok(r.events.some((e) => e.text === 'Zigzagoon: burned · Flame Orb.'));

  const toxic = resolveEndTurn(battle(mon('Shroomish', { item: 'Toxic Orb', ability: 'Poison Heal' }), mon('Poochyena')));
  assert.equal(toxic.battle.team[0].status, 'tox');
  assert.equal(toxic.battle.team[0].toxicCounter, 0);

  const fire = resolveEndTurn(battle(mon('Torchic', { item: 'Flame Orb' }), mon('Poochyena')));
  assert.ok(!fire.battle.team[0].status);
  const already = resolveEndTurn(battle(mon('Zigzagoon', { item: 'Flame Orb', status: 'par' }), mon('Poochyena')));
  assert.equal(already.battle.team[0].status, 'par');
});

test('Speed Boost raises Speed after a turn on the field, not on the turn it came in', () => {
  const acted = resolveEndTurn(battle(mon('Ninjask', { ability: 'Speed Boost', firstTurn: false }), mon('Poochyena')));
  assert.equal(acted.battle.team[0].boosts.spe, 1);
  assert.ok(acted.events.some((e) => e.text === "Ninjask · Speed Boost: Speed +1 (now +1)."));
  const fresh = battle(mon('Ninjask', { ability: 'Speed Boost' }), mon('Poochyena'));
  fresh.team[0].firstTurn = true;
  assert.equal(resolveEndTurn(fresh).battle.team[0].boosts.spe, 0);
  const capped = battle(mon('Ninjask', { ability: 'Speed Boost' }), mon('Poochyena'));
  capped.team[0].firstTurn = false;
  capped.team[0].boosts.spe = 6;
  assert.equal(resolveEndTurn(capped).battle.team[0].boosts.spe, 6);
});

test('Hydration cures status in rain; Shed Skin is only a chance', () => {
  const rain = resolveEndTurn(battle(mon('Lotad', { ability: 'Hydration', status: 'par' }), mon('Poochyena'), { weather: 'Rain' }));
  assert.equal(rain.battle.team[0].status, '');
  assert.ok(rain.events.some((e) => e.text === 'Lotad · Hydration cures its paralysis.'));
  const shed = resolveEndTurn(battle(mon('Silcoon', { ability: 'Shed Skin', status: 'par' }), mon('Poochyena')));
  assert.equal(shed.battle.team[0].status, 'par');
  assert.ok(shed.events.some((e) => e.phase === 'note' && e.text.includes('Shed Skin')));
});
