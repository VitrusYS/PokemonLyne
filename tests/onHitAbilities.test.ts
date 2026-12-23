// Leftover list C, "When hit / when fainting" (pokeemerald-expansion 1.6.0, ABILITYEFFECT_MOVE_END,
// MOVEEND_MAGICIAN, MOVEEND_PICKPOCKET, Steadfast in the flinch script).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';

const act = (move: string, extra: Partial<TurnAction> = {}): TurnAction => ({ move, outcome: 'max', critical: false, manualDamage: 0, note: '', ...extra } as TurnAction);
const mon = (species: string, level: number, moves: string[], extra: Record<string, unknown> = {}) =>
  makeMon(species, 'rnb', { level, moves, pp: moves.map(() => 10), ...extra });
const battle = (player: Mon, foe: Mon, field: Partial<Battle> = {}): Battle => ({
  mode: 'rnb', turn: 1, team: [player, mon('Zigzagoon', 20, ['Tackle'])], foes: [foe, mon('Wurmple', 20, ['Tackle'])],
  box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...field,
} as unknown as Battle);
const turn = (b: Battle, p: TurnAction, f: TurnAction, first: 'player' | 'foe' | 'auto' = 'player') => {
  const r = resolveTurn(b, { player: p, foe: f, first, remaining: {} });
  assert.equal(r.error, undefined, r.error);
  return r;
};
const texts = (r: { events: { text: string }[] }) => r.events.map((e) => e.text).join('\n');

test('Aftermath: a contact KO costs the attacker 1/4 of its max HP', () => {
  const b = battle(mon('Machamp', 80, ['Close Combat']), mon('Skuntank', 20, ['Splash'], { ability: 'Aftermath' }));
  const r = turn(b, act('Close Combat'), act('Splash'));
  assert.equal(r.battle.foes[0].hp, 0);
  assert.ok(Math.abs(r.battle.team[0].hp - 75) < 1, `hp ${r.battle.team[0].hp}`);
  assert.match(texts(r), /Aftermath: −/);
});

test('Aftermath: not for a move without contact, and Damp stops it', () => {
  const noContact = turn(battle(mon('Machamp', 80, ['Earthquake']), mon('Skuntank', 20, ['Splash'], { ability: 'Aftermath' })), act('Earthquake'), act('Splash'));
  assert.equal(noContact.battle.team[0].hp, 100);
  const damp = turn(battle(mon('Quagsire', 80, ['Body Slam'], { ability: 'Damp' }), mon('Skuntank', 20, ['Splash'], { ability: 'Aftermath' })), act('Body Slam'), act('Splash'));
  assert.equal(damp.battle.team[0].hp, 100);
  assert.match(texts(damp), /stopped by Quagsire's Damp/);
});

test('Innards Out: the attacker loses as much HP as the holder had left', () => {
  const b = battle(mon('Snorlax', 80, ['Body Slam']), mon('Pyukumuku', 30, ['Splash'], { ability: 'Innards Out' }));
  const r = turn(b, act('Body Slam'), act('Splash'));
  assert.equal(r.battle.foes[0].hp, 0);
  assert.ok(r.battle.team[0].hp < 100);
  assert.match(texts(r), /Innards Out: −/);
});

test('Cotton Down: the attacker loses 1 Speed, also when the holder survives', () => {
  const b = battle(mon('Zigzagoon', 20, ['Tackle']), mon('Eldegoss', 50, ['Splash'], { ability: 'Cotton Down' }));
  const r = turn(b, act('Tackle'), act('Splash'));
  assert.equal(r.battle.team[0].boosts.spe, -1);
});

test('Color Change: the holder takes the type of the move that hit it', () => {
  const b = battle(mon('Pikachu', 30, ['Thunder Shock']), mon('Kecleon', 50, ['Splash'], { ability: 'Color Change' }));
  const r = turn(b, act('Thunder Shock'), act('Splash'));
  assert.deepEqual(r.battle.foes[0].currentTypes, ['Electric']);
});

test('Sand Spit: a hit starts a sandstorm (permanent in Run & Bun)', () => {
  const b = battle(mon('Zigzagoon', 20, ['Tackle']), mon('Sandaconda', 50, ['Splash'], { ability: 'Sand Spit' }));
  const r = turn(b, act('Tackle'), act('Splash'));
  assert.equal(r.battle.weather, 'Sand');
  assert.equal(r.battle.effectTurns?.weather, undefined);
  assert.match(texts(r), /Sand Spit: Sand for good/);
});

test('Perish Body: a contact hit gives both a perish count', () => {
  // Cursola is a Ghost: a Dark contact move.
  const b = battle(mon('Zigzagoon', 20, ['Bite']), mon('Cursola', 50, ['Splash'], { ability: 'Perish Body' }));
  const r = turn(b, act('Bite'), act('Splash'));
  // Set to 3, counted down at the end of the turn.
  assert.equal(r.battle.team[0].perishCount, 2);
  assert.equal(r.battle.foes[0].perishCount, 2);
});

test('Mummy passes on its ability; Wandering Spirit swaps', () => {
  const mummy = turn(battle(mon('Zigzagoon', 20, ['Bite'], { ability: 'Pickup' }), mon('Cofagrigus', 50, ['Splash'], { ability: 'Mummy' })), act('Bite'), act('Splash'));
  assert.equal(mummy.battle.team[0].ability, 'Mummy');
  const spirit = turn(battle(mon('Zigzagoon', 20, ['Bite'], { ability: 'Pickup' }), mon('Runerigus', 50, ['Splash'], { ability: 'Wandering Spirit' })), act('Bite'), act('Splash'));
  assert.equal(spirit.battle.team[0].ability, 'Wandering Spirit');
  assert.equal(spirit.battle.foes[0].ability, 'Pickup');
});

test('Berserk: +1 Sp. Atk when a hit takes it below half HP', () => {
  const holder = mon('Drampa', 50, ['Splash'], { ability: 'Berserk' });
  holder.hp = 51;
  const r = turn(battle(mon('Zigzagoon', 20, ['Tackle']), holder), act('Tackle', { outcome: 'min' }), act('Splash'));
  assert.ok(r.battle.foes[0].hp > 0 && r.battle.foes[0].hp < 50, `hp ${r.battle.foes[0].hp}\n${texts(r)}`);
  assert.equal(r.battle.foes[0].boosts.spa, 1);
});

test('Pickpocket takes the attacker\'s item on contact; Magician takes the target\'s', () => {
  const pick = turn(battle(mon('Zigzagoon', 20, ['Tackle'], { item: 'Leftovers' }), mon('Weavile', 50, ['Splash'], { ability: 'Pickpocket', item: '' })), act('Tackle'), act('Splash'));
  assert.equal(pick.battle.foes[0].item, 'Leftovers');
  assert.equal(pick.battle.team[0].item, '');
  const magic = turn(battle(mon('Delphox', 50, ['Flamethrower'], { ability: 'Magician', item: '' }), mon('Snorlax', 50, ['Splash'], { item: 'Leftovers' })), act('Flamethrower'), act('Splash'));
  assert.equal(magic.battle.team[0].item, 'Leftovers');
  assert.equal(magic.battle.foes[0].item, '');
});

test('Steadfast: +1 Speed when it flinches', () => {
  const b = battle(mon('Lucario', 30, ['Aura Sphere'], { ability: 'Steadfast' }), mon('Ambipom', 50, ['Fake Out']));
  const r = turn(b, act('Aura Sphere'), act('Fake Out'), 'foe');
  assert.match(texts(r), /flinched/);
  assert.equal(r.battle.team[0].boosts.spe, 1);
});

test('Emergency Exit: switches out when a hit takes it from above half to below half HP', () => {
  const holder = mon('Golisopod', 50, ['Splash'], { ability: 'Emergency Exit' });
  holder.hp = 51;
  const b = battle(mon('Zigzagoon', 20, ['Tackle']), holder);
  // No replacement chosen: the turn notes it and asks who comes in.
  const asked = turn(b, act('Tackle', { outcome: 'min' }), act('Splash'));
  assert.match(texts(asked), /Golisopod's Emergency Exit switches it out .*choose who comes in/);
  // With the replacement chosen, it comes in and the holder doesn't move.
  const r = turn(b, act('Tackle', { outcome: 'min', ejectIndex: 1 }), act('Splash'));
  assert.equal(r.battle.opponent, 1);
  assert.match(texts(r), /left through Emergency Exit before it could move|Emergency Exit switches it out/);
});

test('Wimp Out: not when it was at half HP or less already, nor when it is trapped', () => {
  const low = mon('Wimpod', 50, ['Splash'], { ability: 'Wimp Out' });
  low.hp = 45;
  const r1 = turn(battle(mon('Zigzagoon', 20, ['Tackle']), low), act('Tackle', { outcome: 'min', ejectIndex: 1 }), act('Splash'));
  assert.equal(r1.battle.opponent, 0);
  const trapped = mon('Wimpod', 50, ['Splash'], { ability: 'Wimp Out' });
  trapped.hp = 52;
  const r2 = turn(battle(mon('Dugtrio', 20, ['Scratch'], { ability: 'Arena Trap' }), trapped), act('Scratch', { outcome: 'max', ejectIndex: 1 }), act('Splash'));
  assert.ok(r2.battle.foes[0].hp < 50);
  assert.equal(r2.battle.opponent, 0);
});

test('Innards Out after a multi-hit move: the attacker loses the HP the first hit took', () => {
  // Pyukumuku at 40%: the first Bullet Seed hit takes some, a later one knocks it out.
  const b = battle(mon('Breloom', 30, ['Bullet Seed']), mon('Pyukumuku', 40, ['Splash'], { ability: 'Innards Out', hp: 40 }));
  const r = turn(b, act('Bullet Seed', { assume: { hits: 5 } } as Partial<TurnAction>), act('Splash'));
  assert.equal(r.battle.foes[0].hp, 0);
  const t = texts(r);
  assert.doesNotMatch(t, /not simulated/);
  const lost = Number(/Innards Out: −(\d+)/.exec(t)?.[1]);
  const total = Number(/to Pyukumuku/.test(t) && /: (\d+) HP \(/.exec(t)?.[1]);
  assert.ok(lost > 0 && lost < total, `first hit ${lost} of ${total}`);
});

test('Dancer copies a damaging dance right away: it hits back with the planned roll and spends no PP', () => {
  const b = battle(mon('Volcarona', 50, ['Fiery Dance']), mon('Oricorio', 50, ['Air Slash'], { ability: 'Dancer' }));
  const r = turn(b, act('Fiery Dance'), act('Air Slash'));
  const t = texts(r);
  assert.match(t, /Oricorio's Dancer copies Fiery Dance\.\nOricorio uses Fiery Dance/);
  assert.doesNotMatch(t, /isn't simulated/);
  assert.ok(r.battle.team[0].hp < 100);
  assert.deepEqual(r.battle.foes[0].pp, [9]);
  assert.equal(r.battle.foes[0].previousMove, 'Air Slash');
});

test('A move that can\'t affect its target, or that an ability takes, is said plainly instead of a 0 HP hit', () => {
  const immune = turn(battle(mon('Pikachu', 30, ['Thunderbolt']), mon('Marshtomp', 30, ['Splash'])), act('Thunderbolt'), act('Splash'));
  assert.match(texts(immune), /Pikachu uses Thunderbolt · it doesn't affect Marshtomp\./);
  assert.doesNotMatch(texts(immune), /0 HP \(0\.0%\)/);
  const absorbed = turn(battle(mon('Pikachu', 30, ['Thunderbolt']), mon('Lanturn', 30, ['Splash'], { ability: 'Volt Absorb' })), act('Thunderbolt'), act('Splash'));
  assert.match(texts(absorbed), /Pikachu uses Thunderbolt\.\nLanturn's Volt Absorb takes Thunderbolt/);
});
