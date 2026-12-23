// Chance rule: a move's added effect and its flinch chance are never assumed; the player can pick them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { addedEffectOdds, flinchOdds } from '../src/effectOdds';

const act = (move: string, extra: Partial<TurnAction> = {}): TurnAction => ({ move, outcome: 'max', critical: false, manualDamage: 0, note: '', ...extra } as TurnAction);
const mon = (species: string, level: number, moves: string[], extra: Record<string, unknown> = {}) =>
  makeMon(species, 'rnb', { level, moves, pp: moves.map(() => 10), ...extra });
const battle = (team: Mon[], foes: Mon[]): Battle => ({
  mode: 'rnb', turn: 1, team, foes, box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: false,
  trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
} as unknown as Battle);
const turn = (b: Battle, p: TurnAction, f: TurnAction) => {
  const r = resolveTurn(b, { player: p, foe: f, first: 'auto', remaining: {} });
  assert.equal(r.error, undefined, r.error);
  return r;
};
const texts = (r: { events: { text: string }[] }) => r.events.map((e) => e.text).join('\n');

test('odds: Scald 30% burn, Crunch 20% Defense drop, Rock Slide 30% flinch; Serene Grace doubles; Shield Dust, Inner Focus and Sheer Force remove them', () => {
  const b = battle([], []);
  const foe = (extra = {}) => mon('Snorlax', 50, ['Splash'], extra);
  assert.deepEqual(addedEffectOdds(b, mon('Milotic', 50, ['Scald']), foe(), 'Scald'), { chance: 0.3, what: 'Snorlax gets burned' });
  assert.equal(addedEffectOdds(b, mon('Milotic', 50, ['Scald']), foe({ status: 'par' }), 'Scald'), undefined);
  assert.equal(addedEffectOdds(b, mon('Milotic', 50, ['Scald']), foe({ ability: 'Shield Dust' }), 'Scald'), undefined);
  assert.equal(addedEffectOdds(b, mon('Milotic', 50, ['Scald'], { ability: 'Sheer Force' }), foe(), 'Scald'), undefined);
  assert.equal(addedEffectOdds(b, mon('Togekiss', 50, ['Air Slash'], { ability: 'Serene Grace' }), foe(), 'Air Slash'), undefined); // flinch only
  assert.deepEqual(flinchOdds(b, mon('Togekiss', 50, ['Air Slash'], { ability: 'Serene Grace' }), foe(), 'Air Slash'), { chance: 0.6, what: 'Snorlax flinches' });
  assert.match(addedEffectOdds(b, mon('Mightyena', 50, ['Crunch']), foe(), 'Crunch')!.what, /Snorlax's DEF -1/);
  assert.equal(flinchOdds(b, mon('Golem', 50, ['Rock Slide']), foe({ ability: 'Inner Focus' }), 'Rock Slide'), undefined);
  assert.deepEqual(flinchOdds(b, mon('Golem', 50, ['Earthquake'], { item: "King's Rock" }), foe(), 'Earthquake'), { chance: 0.1, what: "Snorlax flinches (King's Rock)" });
});

test('planned turn: the burn and the flinch happen only when picked', () => {
  const b = () => battle([mon('Milotic', 50, ['Scald'])], [mon('Snorlax', 50, ['Body Slam'])]);
  const plain = turn(b(), act('Scald'), act('Body Slam'));
  assert.match(texts(plain), /30% chance Snorlax gets burned · not assumed/);
  assert.equal(plain.battle.foes[0].status, '');
  const burned = turn(b(), act('Scald', { assume: { effect: true } }), act('Body Slam'));
  assert.match(texts(burned), /Snorlax gets burned: chosen \(30% chance\)/);
  assert.equal(burned.battle.foes[0].status, 'brn');
  const slide = () => battle([mon('Aerodactyl', 50, ['Rock Slide'])], [mon('Snorlax', 50, ['Body Slam'])]);
  const flinched = turn(slide(), act('Rock Slide', { assume: { flinch: true } }), act('Body Slam'));
  assert.match(texts(flinched), /Snorlax flinches \(chosen; 30% chance\)/);
  assert.equal(flinched.battle.team[0].hp, 100);
  assert.ok(turn(slide(), act('Rock Slide'), act('Body Slam')).battle.team[0].hp < 100);
});

test('contact abilities: Static / Effect Spore / Poison Touch chances can be picked; only the picked one happens', () => {
  const b = () => battle([mon('Machamp', 50, ['Close Combat'])], [mon('Breloom', 50, ['Splash'], { ability: 'Effect Spore' })]);
  const plain = turn(b(), act('Close Combat'), act('Splash'));
  assert.match(texts(plain), /11% chance Machamp falls asleep \(Effect Spore\) · not assumed/);
  assert.equal(plain.battle.team[0].status, '');
  const slept = turn(b(), act('Close Combat', { assume: { contact: 'attacker:slp' } }), act('Splash'));
  assert.match(texts(slept), /Effect Spore \(chosen; 11% chance\) · Machamp: asleep/);
  assert.equal(slept.battle.team[0].status, 'slp');
  assert.doesNotMatch(texts(slept), /11% chance Machamp falls asleep/);
  const touch = turn(battle([mon('Toxicroak', 50, ['Drain Punch'], { ability: 'Poison Touch' })], [mon('Snorlax', 50, ['Splash'], { ability: 'Thick Fat' })]),
    act('Drain Punch', { assume: { contact: 'defender:psn' } }), act('Splash'));
  assert.equal(touch.battle.foes[0].status, 'psn');
  // A pick that doesn't apply (no contact) changes nothing.
  const special = turn(battle([mon('Machamp', 50, ['Focus Blast'])], [mon('Pikachu', 50, ['Splash'], { ability: 'Static' })]), act('Focus Blast', { assume: { contact: 'attacker:par' } }), act('Splash'));
  assert.equal(special.battle.team[0].status, '');
});

test('Shed Skin, Harvest and Cursed Body: notes by default, picked outcomes happen', () => {
  const shed = () => battle([mon('Scraggy', 50, ['Splash'], { ability: 'Shed Skin', status: 'brn' })], [mon('Snorlax', 50, ['Splash'])]);
  assert.equal(turn(shed(), act('Splash'), act('Splash')).battle.team[0].status, 'brn');
  const cured = turn(shed(), act('Splash', { assume: { shedSkin: true } }), act('Splash'));
  assert.equal(cured.battle.team[0].status, '');
  assert.match(texts(cured), /Shed Skin cures its burn \(chosen; 1 in 3 chance\)/);
  const harvest = () => battle([mon('Snorlax', 50, ['Splash'])], [mon('Exeggutor', 50, ['Splash'], { ability: 'Harvest', item: '', previousItem: 'Sitrus Berry' })]);
  assert.equal(turn(harvest(), act('Splash'), act('Splash')).battle.foes[0].item, '');
  assert.equal(turn(harvest(), act('Splash'), act('Splash', { assume: { harvest: true } })).battle.foes[0].item, 'Sitrus Berry');
  const cursed = () => battle([mon('Machamp', 50, ['Close Combat', 'Bulk Up'])], [mon('Froslass', 50, ['Splash'], { ability: 'Cursed Body' })]);
  const body = turn(cursed(), act('Bulk Up'), act('Splash'));
  assert.equal(body.battle.team[0].disabledMove, undefined);
  const hit = turn(battle([mon('Machamp', 50, ['Ice Punch'])], [mon('Froslass', 50, ['Splash'], { ability: 'Cursed Body' })]), act('Ice Punch', { assume: { cursedBody: true } }), act('Splash'));
  assert.equal(hit.battle.team[0].disabledMove, 'Ice Punch');
  assert.match(texts(hit), /Cursed Body disables Machamp's Ice Punch for 4 turns \(chosen; 1 in 3 chance\)/);
});

test('Tri Attack: the burn, paralysis or freeze happens only when picked', () => {
  const b = () => battle([mon('Porygon2', 50, ['Tri Attack'])], [mon('Snorlax', 50, ['Splash'], { ability: 'Thick Fat' })]);
  assert.equal(turn(b(), act('Tri Attack'), act('Splash')).battle.foes[0].status, '');
  const par = turn(b(), act('Tri Attack', { assume: { triAttack: 'par' } }), act('Splash'));
  assert.equal(par.battle.foes[0].status, 'par');
  assert.match(texts(par), /Tri Attack \(chosen; 7% chance\)/);
});

test('Moody: a note by default; the picked +2 / −1 pair happens (accuracy and evasion count in R&B)', () => {
  const b = () => battle([mon('Snorlax', 50, ['Splash'], { ability: 'Thick Fat' })], [mon('Octillery', 50, ['Splash'], { ability: 'Moody' })]);
  const plain = turn(b(), act('Splash'), act('Splash'));
  assert.match(texts(plain), /Moody: one random stat \+2 and a different one −1/);
  assert.deepEqual(plain.battle.foes[0].boosts, { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 });
  const picked = turn(b(), act('Splash'), act('Splash', { assume: { moody: 'evasion:def' } }));
  assert.equal(picked.battle.foes[0].evasion, 2);
  assert.equal(picked.battle.foes[0].boosts.def, -1);
  assert.match(texts(picked), /Moody \(chosen\)/);
});

test('Metronome: a random move is never assumed; the move the player names is planned', () => {
  const b = () => battle([mon('Clefairy', 50, ['Metronome'])], [mon('Snorlax', 50, ['Splash'], { ability: 'Thick Fat' })]);
  const plain = turn(b(), act('Metronome'), act('Splash'));
  assert.match(texts(plain), /it calls a random move · not assumed/);
  const named = turn(b(), act('Metronome', { assume: { metronome: 'Flamethrower' } }), act('Splash'));
  assert.match(texts(named), /calls Flamethrower/);
  assert.ok(named.battle.foes[0].hp < 100);
  const typing = turn(b(), act('Metronome', { assume: { metronome: 'Flameth' } }), act('Splash'));
  assert.match(texts(typing), /random move · not assumed/);
});
