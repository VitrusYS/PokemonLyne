// Form-changing abilities (rnb-missing C): Ice Face, Shields Down, Power Construct, Hunger Switch
// (pokeemerald-expansion 1.6.0 form change tables; Gen 8 where the two differ).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, pokemon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { startOfBattle } from '../src/rnbFields';
import { rosterMon } from '../src/catalog';
import { trainerRoster } from '../src/trainers';

const act = (move: string, extra: Partial<TurnAction> = {}): TurnAction => ({ move, outcome: 'max', critical: false, manualDamage: 0, note: '', ...extra } as TurnAction);
const mon = (species: string, level: number, moves: string[], extra: Record<string, unknown> = {}) =>
  makeMon(species, 'rnb', { level, moves, pp: moves.map(() => 10), ...extra });
const battle = (team: Mon[], foes: Mon[], field: Partial<Battle> = {}): Battle => ({
  mode: 'rnb', turn: 1, team, foes, box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: false,
  trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...field,
} as unknown as Battle);
const turn = (b: Battle, p: TurnAction, f: TurnAction) => {
  const r = resolveTurn(b, { player: p, foe: f, first: 'auto', remaining: {} });
  assert.equal(r.error, undefined, r.error);
  return r;
};
const texts = (r: { events: { text: string }[] }) => r.events.map((e) => e.text).join('\n');

test('Ice Face: a physical hit breaks it with no damage (Noice Face); a special hit goes through', () => {
  const eiscue = () => mon('Eiscue', 50, ['Splash'], { ability: 'Ice Face' });
  const r1 = turn(battle([mon('Machamp', 50, ['Close Combat'])], [eiscue()]), act('Close Combat'), act('Splash'));
  assert.equal(r1.battle.foes[0].hp, 100);
  assert.equal(r1.battle.foes[0].species, 'Eiscue-Noice');
  assert.match(texts(r1), /Ice Face takes the hit and breaks: no damage\./);
  const r2 = turn(r1.battle, act('Close Combat'), act('Splash'));
  assert.ok(r2.battle.foes[0].hp < 100);
  const special = turn(battle([mon('Machamp', 50, ['Focus Blast'])], [eiscue()]), act('Focus Blast'), act('Splash'));
  assert.ok(special.battle.foes[0].hp < 100);
  assert.equal(special.battle.foes[0].species, 'Eiscue');
  const mold = turn(battle([mon('Excadrill', 50, ['Iron Head'], { ability: 'Mold Breaker' })], [eiscue()]), act('Iron Head'), act('Splash'));
  assert.ok(mold.battle.foes[0].hp < 100);
});

test('Ice Face: Noice Face has its own stats and comes back when hail begins or when it enters in hail', () => {
  const noice = mon('Eiscue', 50, ['Splash'], { ability: 'Ice Face', species: 'Eiscue-Noice' });
  assert.ok(pokemon(noice, 'rnb').stats.spe > pokemon(mon('Eiscue', 50, []), 'rnb').stats.spe);
  const hail = turn(battle([mon('Abomasnow', 50, ['Hail'])], [noice]), act('Hail'), act('Splash'));
  assert.equal(hail.battle.foes[0].species, 'Eiscue');
  assert.match(texts(hail), /Ice Face is restored by the hail/);
  // Switching in while it hails.
  const lead = mon('Snorlax', 50, ['Splash']);
  const back = mon('Eiscue', 50, ['Splash'], { ability: 'Ice Face', species: 'Eiscue-Noice' });
  const sw = turn(battle([mon('Zigzagoon', 50, ['Growl'])], [lead, back], { weather: 'Hail' }), act('Growl'), act('', { outcome: 'switch', switchIndex: 1 } as Partial<TurnAction>));
  assert.equal(sw.battle.foes[1].species, 'Eiscue');
});

test('Shields Down: Minior starts in Meteor Form (no status), breaks to Core Form at half HP at the end of the turn', () => {
  const dean = trainerRoster('Swimmer♂ Dean')!.find((m) => m.species === 'Minior')!;
  assert.equal(rosterMon(dean).species, 'Minior-Meteor');
  const minior = mon('Minior-Meteor', 50, ['Splash'], { ability: 'Shields Down' });
  const toxic = turn(battle([mon('Zigzagoon', 52, ['Toxic'])], [minior]), act('Toxic'), act('Splash'));
  assert.equal(toxic.battle.foes[0].status ?? '', '');
  const low = mon('Minior-Meteor', 50, ['Splash'], { ability: 'Shields Down', hp: 60 });
  const hit = turn(battle([mon('Zigzagoon', 52, ['Water Gun'])], [low]), act('Water Gun'), act('Splash'));
  assert.ok(hit.battle.foes[0].hp <= 50, `${hit.battle.foes[0].hp}`);
  assert.equal(hit.battle.foes[0].species, 'Minior');
  assert.match(texts(hit), /Shields Down: its shell breaks · Core Form/);
  // A Core Form Minior that is above half HP when it comes in turns into its Meteor Form.
  const core = mon('Minior', 50, ['Splash'], { ability: 'Shields Down' });
  const sw = turn(battle([mon('Zigzagoon', 52, ['Growl'])], [mon('Snorlax', 50, ['Splash']), core]), act('Growl'), act('', { outcome: 'switch', switchIndex: 1 } as Partial<TurnAction>));
  assert.equal(sw.battle.foes[1].species, 'Minior-Meteor');
  // Its leads too.
  const start = startOfBattle(battle([mon('Zigzagoon', 52, ['Growl'])], [mon('Minior', 50, ['Splash'], { ability: 'Shields Down' })]));
  assert.equal(start.battle.foes[0].species, 'Minior-Meteor');
});

test('Power Construct: Zygarde becomes Complete at half HP or below at the end of the turn, gaining the extra max HP', () => {
  const zyg = mon('Zygarde', 100, ['Coil'], { ability: 'Power Construct', hp: 40 });
  const before = pokemon(zyg, 'rnb');
  const r = turn(battle([mon('Zigzagoon', 50, ['Growl'])], [zyg]), act('Growl'), act('Coil'));
  const after = pokemon(r.battle.foes[0], 'rnb');
  assert.equal(r.battle.foes[0].species, 'Zygarde-Complete');
  assert.equal(after.maxHP() - after.originalCurHP, before.maxHP() - before.originalCurHP);
  assert.match(texts(r), /Power Construct: Complete Forme/);
  const healthy = turn(battle([mon('Zigzagoon', 50, ['Growl'])], [mon('Zygarde', 100, ['Coil'], { ability: 'Power Construct' })]), act('Growl'), act('Coil'));
  assert.equal(healthy.battle.foes[0].species, 'Zygarde');
});

test('Hunger Switch: Morpeko switches mode at the end of every turn and is Full Belly again after switching out', () => {
  const jackson = trainerRoster('Ranger Jackson')!.find((m) => m.species === 'Morpeko')!;
  const b = battle([mon('Zigzagoon', 50, ['Growl'])], [rosterMon(jackson), mon('Snorlax', 50, ['Splash'])]);
  const r1 = turn(b, act('Growl'), act('Super Fang'));
  assert.equal(r1.battle.foes[0].species, 'Morpeko-Hangry');
  assert.match(texts(r1), /Hangry Mode \(Aura Wheel is Dark\)/);
  const r2 = turn(r1.battle, act('Growl'), act('Super Fang'));
  assert.equal(r2.battle.foes[0].species, 'Morpeko');
  const r3 = turn(r1.battle, act('Growl'), act('', { outcome: 'switch', switchIndex: 1 } as Partial<TurnAction>));
  assert.equal(r3.battle.foes[0].species, 'Morpeko');
});

test('Forecast: Castform takes the weather\'s type (status and hail immunity follow) and goes back when it ends', () => {
  const castform = () => mon('Castform', 50, ['Splash'], { ability: 'Forecast' });
  const lead = startOfBattle(battle([mon('Zigzagoon', 50, ['Growl'])], [castform()], { weather: 'Rain' }));
  assert.equal(lead.battle.foes[0].species, 'Castform-Rainy');
  const sun = turn(battle([mon('Ninetales', 50, ['Sunny Day', 'Will-O-Wisp'])], [castform()]), act('Sunny Day'), act('Splash'));
  assert.equal(sun.battle.foes[0].species, 'Castform-Sunny');
  assert.match(texts(sun), /Forecast: it becomes Fire type/);
  const wisp = turn(sun.battle, act('Will-O-Wisp'), act('Splash'));
  assert.equal(wisp.battle.foes[0].status ?? '', '');
  const hail = turn(battle([mon('Zigzagoon', 50, ['Growl'])], [castform()], { weather: 'Hail', effectTurns: { weather: 3 } } as Partial<Battle>), act('Growl'), act('Splash'));
  assert.equal(hail.battle.foes[0].species, 'Castform-Snowy');
  assert.equal(hail.battle.foes[0].hp, 100);
  const ends = turn(battle([mon('Zigzagoon', 50, ['Growl'])], [castform()], { weather: 'Rain', effectTurns: { weather: 1 } } as Partial<Battle>), act('Growl'), act('Splash'));
  assert.equal(ends.battle.foes[0].species, 'Castform');
});

test('Ice Face vs a multi-hit physical move: the first hit breaks it, the later hits land on Noice Face\'s lower Defense', () => {
  const b = () => battle([mon('Cloyster', 50, ['Icicle Spear'], { ability: 'Skill Link' })], [mon('Eiscue', 60, ['Splash'], { ability: 'Ice Face' })]);
  const r = turn(b(), act('Icicle Spear'), act('Splash'));
  assert.match(texts(r), /Ice Face takes the first hit and breaks/);
  assert.doesNotMatch(r.warnings.join('\n'), /Ice Face defenses/);
  // The 4 later hits equal 4 hits against Noice Face (the same move planned on Noice Face from the start), not Ice Face.
  const noice = turn(battle([mon('Cloyster', 50, ['Icicle Spear'], { ability: 'Skill Link' })], [mon('Eiscue', 60, ['Splash'], { ability: 'Ice Face', species: 'Eiscue-Noice' })]), act('Icicle Spear'), act('Splash'));
  const lost = (x: typeof r) => 100 - x.battle.foes[0].hp;
  assert.ok(Math.abs(lost(r) - lost(noice) * 4 / 5) < 1.5, `${lost(r)} vs ${lost(noice)}`);
});

test('damage shown before the turn: an unbroken Disguise / Ice Face takes the first hit; Mold Breaker and a busted Mimikyu see normal damage', async () => {
  const { damage } = await import('../src/engine');
  const { shieldedRow } = await import('../src/formChanges');
  const row = (user: Mon, target: Mon, move: string) => {
    const b = battle([user], [target]);
    return shieldedRow(damage(b, 'player', move) as any, target, user, move);
  };
  const mimikyu = () => mon('Mimikyu', 50, ['Splash'], { ability: 'Disguise' });
  const one = row(mon('Machamp', 50, ['Crunch']), mimikyu(), 'Crunch');
  assert.equal(one.max, 0);
  assert.match(one.note!, /Disguise takes the hit \(no damage in Run & Bun\)/);
  const multi = row(mon('Cloyster', 50, ['Icicle Spear'], { ability: 'Skill Link' }), mimikyu(), 'Icicle Spear');
  const plain = damage(battle([mon('Cloyster', 50, ['Icicle Spear'], { ability: 'Skill Link' })], [mimikyu()]), 'player', 'Icicle Spear') as any;
  assert.equal(multi.max, Math.floor(plain.max * 4 / 5)); // 4 of 5 hits land
  assert.ok(row(mon('Machamp', 50, ['Crunch'], { ability: 'Mold Breaker' }), mimikyu(), 'Crunch').max > 0);
  assert.ok(row(mon('Machamp', 50, ['Crunch']), mon('Mimikyu-Busted', 50, ['Splash'], { ability: 'Disguise' }), 'Crunch').max > 0);
  const eiscue = () => mon('Eiscue', 50, ['Splash'], { ability: 'Ice Face' });
  assert.equal(row(mon('Machamp', 50, ['Close Combat']), eiscue(), 'Close Combat').max, 0);
  assert.ok(row(mon('Alakazam', 50, ['Psychic']), eiscue(), 'Psychic').max > 0); // special: Ice Face doesn't take it
});
