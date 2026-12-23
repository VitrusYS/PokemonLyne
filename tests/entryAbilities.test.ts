// Leftover list C, "On switch-in": Illusion, Imposter, Trace, Screen Cleaner, Neutralizing Gas
// (pokeemerald-expansion 1.6.0), and switch-in abilities of a replacement sent in after a faint.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { sendIn } from '../src/lyne';
import { startOfBattle } from '../src/rnbFields';

const act = (move: string, extra: Partial<TurnAction> = {}): TurnAction => ({ move, outcome: 'max', critical: false, manualDamage: 0, note: '', ...extra } as TurnAction);
const switchTo = (index: number): TurnAction => ({ ...act(''), outcome: 'switch', switchIndex: index });
const mon = (species: string, level: number, moves: string[], extra: Record<string, unknown> = {}) =>
  makeMon(species, 'rnb', { level, moves, pp: moves.map(() => 10), ...extra });
const battle = (team: Mon[], foes: Mon[], field: Partial<Battle> = {}): Battle => ({
  mode: 'rnb', turn: 1, team, foes, box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: false,
  trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...field,
} as unknown as Battle);
const turn = (b: Battle, p: TurnAction, f: TurnAction) => {
  const r = resolveTurn(b, { player: p, foe: f, first: 'player', remaining: {} });
  assert.equal(r.error, undefined, r.error);
  return r;
};
const texts = (r: { events: { text: string }[] }) => r.events.map((e) => e.text).join('\n');

test('a replacement after a faint uses its switch-in ability (Intimidate, Drizzle)', () => {
  const b = battle([mon('Machamp', 80, ['Close Combat'])],
    [mon('Magikarp', 5, ['Splash']), mon('Gyarados', 30, ['Bite'], { ability: 'Intimidate' }), mon('Politoed', 30, ['Bubble'], { ability: 'Drizzle' })]);
  const r = turn(b, act('Close Combat'), act('Splash'));
  assert.equal(r.battle.emptyFoe, true);
  assert.equal(sendIn(r.battle, 'foe', 1).team[0].boosts.atk, -1);
  assert.equal(sendIn(r.battle, 'foe', 2).weather, 'Rain');
});

test('Trace copies the opposing ability, and a copied Intimidate activates', () => {
  const b = battle([mon('Snorlax', 50, ['Rest']), mon('Gardevoir', 50, ['Psychic'], { ability: 'Trace' })],
    [mon('Gyarados', 50, ['Splash'], { ability: 'Intimidate' })]);
  const r = turn(b, switchTo(1), act('Splash'));
  assert.equal(r.battle.team[1].ability, 'Intimidate');
  assert.equal(r.battle.foes[0].boosts.atk, -1);
  assert.match(texts(r), /Trace copies Gyarados's Intimidate/);
});

test('Imposter transforms into the Pokémon opposite on switch-in', () => {
  const b = battle([mon('Snorlax', 50, ['Rest']), mon('Ditto', 50, ['Transform'], { ability: 'Imposter' })],
    [mon('Garchomp', 50, ['Earthquake', 'Dragon Claw'])]);
  const r = turn(b, switchTo(1), act('Dragon Claw'));
  assert.equal(r.battle.team[1].transformed?.species, 'Garchomp');
  assert.deepEqual(r.battle.team[1].moves, ['Earthquake', 'Dragon Claw']);
});

test('Screen Cleaner removes Reflect, Light Screen and Aurora Veil on both sides', () => {
  const b = battle([mon('Snorlax', 50, ['Rest']), mon('Mr. Mime-Galar', 50, ['Psychic'], { ability: 'Screen Cleaner' })],
    [mon('Garchomp', 50, ['Splash'])], { foeSide: { isReflect: true, isLightScreen: true } as Battle['foeSide'], playerSide: { isAuroraVeil: true } as Battle['playerSide'] });
  const r = turn(b, switchTo(1), act('Splash'));
  assert.ok(!r.battle.foeSide.isReflect && !r.battle.foeSide.isLightScreen && !r.battle.playerSide.isAuroraVeil);
  assert.match(texts(r), /Screen Cleaner removes/);
});

test('Illusion: a lead Zoroark looks like the last Pokémon in its party until a damaging hit', () => {
  const b = battle([mon('Machamp', 50, ['Karate Chop'])],
    [mon('Zoroark', 50, ['Night Daze'], { ability: 'Illusion' }), mon('Gengar', 50, ['Shadow Ball']), mon('Crobat', 50, ['Air Slash'])]);
  const start = startOfBattle(b);
  assert.equal(start.battle.foes[0].illusion, 'Crobat');
  assert.match(start.events.join('\n'), /Zoroark's Illusion: it looks like Crobat/);
  const r = turn(start.battle, act('Karate Chop', { outcome: 'min' }), act('Night Daze'));
  assert.equal(r.battle.foes[0].illusion, undefined);
  assert.match(texts(r), /Illusion breaks/);
});

test('Neutralizing Gas stops the other abilities while it is out, and they come back when it faints', () => {
  const b = battle([mon('Machamp', 80, ['Close Combat'], { ability: 'Guts' })],
    [mon('Weezing', 20, ['Splash'], { ability: 'Neutralizing Gas' }), mon('Snorlax', 50, ['Rest'])]);
  const start = startOfBattle(b);
  assert.equal(start.battle.team[0].ability, '(No Ability)');
  assert.equal(start.battle.team[0].gasAbility, 'Guts');
  const r = turn(start.battle, act('Close Combat'), act('Splash'));
  assert.equal(r.battle.foes[0].hp, 0);
  assert.equal(r.battle.team[0].ability, 'Guts');
  assert.match(texts(r), /The Neutralizing Gas is gone/);
});

test('Neutralizing Gas: a Pokémon that switches in while it is out gets no switch-in ability', () => {
  const b = battle([mon('Snorlax', 50, ['Rest']), mon('Gyarados', 50, ['Bite'], { ability: 'Intimidate' })],
    [mon('Weezing', 50, ['Splash'], { ability: 'Neutralizing Gas' })]);
  const r = turn(startOfBattle(b).battle, switchTo(1), act('Splash'));
  assert.equal(r.battle.foes[0].boosts.atk ?? 0, 0);
  assert.equal(r.battle.team[1].gasAbility, 'Intimidate');
});

test('Neutralizing Gas leaving: the returning weather (and Intimidate/Download) abilities activate again (expansion NeutralizingGasExits)', () => {
  const rain = battle([mon('Pelipper', 50, ['Hurricane'], { ability: 'Drizzle' })],
    [mon('Weezing', 5, ['Splash'], { ability: 'Neutralizing Gas' }), mon('Snorlax', 50, ['Rest'])]);
  const start = startOfBattle(rain).battle;
  assert.equal(start.weather, '');
  const r = turn(start, act('Hurricane'), act('Splash'));
  assert.equal(r.battle.foes[0].hp, 0);
  assert.equal(r.battle.weather, 'Rain');
  assert.match(texts(r), /Pelipper · Drizzle/);
});

test('Doubles: when the Neutralizing Gas faints, a returning Intimidate lowers the foe still out', async () => {
  const { withDefaultLeads } = await import('../src/doubles');
  const b = withDefaultLeads(battle(
    [mon('Machamp', 80, ['Close Combat']), mon('Gyarados', 50, ['Splash'], { ability: 'Intimidate' })],
    [mon('Weezing', 5, ['Splash'], { ability: 'Neutralizing Gas' }), mon('Snorlax', 50, ['Rest'])],
    { doubles: true } as Partial<Battle>,
  ));
  const s = startOfBattle(b).battle;
  assert.equal(s.foes[1].boosts.atk ?? 0, 0);
  const skip = { move: '', outcome: 'skip', critical: false, manualDamage: 0, note: '' } as TurnAction;
  const r = resolveTurn(s, { player: act('Close Combat', { target: { side: 'foe', slot: 0 } } as Partial<TurnAction>), player2: skip, foe: act('Splash'), foe2: skip, first: 'auto', remaining: {} } as never);
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.battle.foes[0].hp, 0);
  assert.equal(r.battle.foes[1].boosts.atk, -1);
  assert.match(texts(r), /Gyarados's Intimidate: Snorlax's Attack -1/);
});

test('Doubles: when the Neutralizing Gas faints, a returning Trace copies the foe still out and Screen Cleaner removes screens', async () => {
  const { withDefaultLeads } = await import('../src/doubles');
  const skip = { move: '', outcome: 'skip', critical: false, manualDamage: 0, note: '' } as TurnAction;
  const run = (ability: string, foeSide = {}) => {
    const b = withDefaultLeads(battle(
      [mon('Machamp', 80, ['Close Combat']), mon('Gardevoir', 50, ['Splash'], { ability })],
      [mon('Weezing', 5, ['Splash'], { ability: 'Neutralizing Gas' }), mon('Snorlax', 50, ['Rest'], { ability: 'Thick Fat' })],
      { doubles: true, foeSide } as Partial<Battle>,
    ));
    const s = startOfBattle(b).battle;
    const r = resolveTurn(s, { player: act('Close Combat', { target: { side: 'foe', slot: 0 } } as Partial<TurnAction>), player2: skip, foe: act('Splash'), foe2: skip, first: 'auto', remaining: {} } as never);
    assert.equal(r.error, undefined, r.error);
    return r;
  };
  const traced = run('Trace');
  assert.equal(traced.battle.team[1].ability, 'Thick Fat');
  assert.match(texts(traced), /Gardevoir's Trace copies Snorlax's Thick Fat/);
  const cleaned = run('Screen Cleaner', { isReflect: true });
  assert.equal(cleaned.battle.foeSide.isReflect, false);
  assert.match(texts(cleaned), /Screen Cleaner removes the opponent's Reflect/);
});
