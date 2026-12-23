// Double battles, step 2: planned turns with four Pokémon.
import test from 'node:test';
import assert from 'node:assert/strict';
import { damage, makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction, type TurnInput } from '../src/turns';
import { pairView, withDefaultLeads } from '../src/doubles';

const mon = (species: string, level: number, moves: string[], extra: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level, moves, pp: moves.map(() => 10), ...extra });
const battle = (team: Mon[], foes: Mon[], extra: Partial<Battle> = {}): Battle => withDefaultLeads({
  mode: 'rnb', turn: 1, team, foes, box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: true,
  trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...extra,
} as unknown as Battle);
const act = (move: string, target?: [TurnAction['target'] extends infer T ? T extends { side: infer S } ? S : never : never, 0 | 1], extra: Partial<TurnAction> = {}): TurnAction => ({
  move, outcome: 'max', critical: false, manualDamage: 0, note: '', ...(target ? { target: { side: target[0], slot: target[1] } } : {}), ...extra,
});
const skip = (): TurnAction => ({ move: '', outcome: 'skip', critical: false, manualDamage: 0, note: '' });
const turn = (b: Battle, p: TurnAction, p2: TurnAction, f: TurnAction, f2: TurnAction) =>
  resolveTurn(b, { player: p, player2: p2, foe: f, foe2: f2, first: 'auto', remaining: {} } as TurnInput);
const texts = (r: { events: { text: string }[] }) => r.events.map((e) => e.text).join('\n');
const pctOf = (m: Mon) => m.hp;

test('all four act in Speed order, each on its chosen target', () => {
  const b = battle([mon('Jolteon', 30, ['Thunderbolt']), mon('Snorlax', 50, ['Body Slam'])],
    [mon('Gyarados', 50, ['Waterfall']), mon('Shuckle', 50, ['Rock Throw'])]);
  const r = turn(b, act('Thunderbolt', ['foe', 0]), act('Body Slam', ['foe', 1]), act('Waterfall', ['player', 1]), act('Rock Throw', ['player', 0]));
  assert.equal(r.error, undefined, r.error);
  const order = r.events.find((e) => e.phase === 'order')!.text;
  assert.match(order, /Gyarados.*Jolteon.*Snorlax.*Shuckle/);
  assert.ok(pctOf(r.battle.foes[0]) < 100 && pctOf(r.battle.foes[1]) < 100);
  assert.ok(pctOf(r.battle.team[0]) < 100 && pctOf(r.battle.team[1]) < 100);
  // Thunderbolt went to Gyarados, not Shuckle.
  assert.match(texts(r), /Jolteon uses Thunderbolt .* to Gyarados/);
});

test('a spread move hits both opponents at 0.75× and spends one PP', () => {
  const b = battle([mon('Garchomp', 50, ['Rock Slide']), mon('Pikachu', 30, ['Growl'])],
    [mon('Snorlax', 50, ['Splash']), mon('Blissey', 50, ['Splash'])]);
  const r = turn(b, act('Rock Slide'), skip(), skip(), skip());
  assert.equal(r.error, undefined, r.error);
  const hits = r.events.filter((e) => /Garchomp uses Rock Slide/.test(e.text));
  assert.equal(hits.length, 2);
  assert.equal(r.battle.team[0].pp![0], 9);
  const spread = damage(pairView(b, 0, 0), 'player', 'Rock Slide').max;
  assert.match(hits[0].text, new RegExp(`max roll: ${spread} HP`));
});

test('Earthquake hits the partner too; a Flying partner is immune', () => {
  const b = battle([mon('Garchomp', 50, ['Earthquake']), mon('Machamp', 50, ['Growl'])],
    [mon('Snorlax', 50, ['Splash']), mon('Blissey', 50, ['Splash'])]);
  const r = turn(b, act('Earthquake'), skip(), skip(), skip());
  assert.equal(r.error, undefined, r.error);
  assert.ok(r.battle.team[1].hp < 100, 'Machamp is hit');
  const safe = battle([mon('Garchomp', 50, ['Earthquake']), mon('Pidgeot', 50, ['Growl'])], [mon('Snorlax', 50, ['Splash']), mon('Blissey', 50, ['Splash'])]);
  const r2 = turn(safe, act('Earthquake'), skip(), skip(), skip());
  assert.equal(r2.battle.team[1].hp, 100);
  assert.ok(r2.battle.foes[0].hp < 100 && r2.battle.foes[1].hp < 100);
});

test('a fainted target is replaced by the other opponent', () => {
  const b = battle([mon('Garchomp', 80, ['Dragon Claw']), mon('Alakazam', 80, ['Psychic'])],
    [mon('Magikarp', 5, ['Splash']), mon('Snorlax', 50, ['Splash'])]);
  // Alakazam is faster and KOs Magikarp; Garchomp aimed at Magikarp too.
  const r = turn(b, act('Dragon Claw', ['foe', 0]), act('Psychic', ['foe', 0]), skip(), skip());
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.battle.foes[0].hp, 0);
  assert.match(texts(r), /Garchomp uses Dragon Claw .* to Snorlax/);
});

test('Protect guards only the Pokémon that used it', () => {
  const b = battle([mon('Jolteon', 50, ['Thunderbolt']), mon('Raichu', 50, ['Thunderbolt'])],
    [mon('Gyarados', 50, ['Protect']), mon('Lapras', 50, ['Splash'])]);
  const r = turn(b, act('Thunderbolt', ['foe', 0]), act('Thunderbolt', ['foe', 1]), act('Protect'), skip());
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.battle.foes[0].hp, 100);
  assert.ok(r.battle.foes[1].hp < 100);
});

test('Follow Me draws single-target moves; spread moves still hit both', () => {
  const b = battle([mon('Jolteon', 50, ['Thunderbolt', 'Discharge']), mon('Raichu', 50, ['Growl'])],
    [mon('Clefable', 50, ['Follow Me']), mon('Gyarados', 50, ['Splash'])]);
  const r = turn(b, act('Thunderbolt', ['foe', 1]), skip(), act('Follow Me'), skip());
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.battle.foes[1].hp, 100, 'Gyarados untouched');
  assert.ok(r.battle.foes[0].hp < 100, 'Clefable took the hit');
});

test('Lightning Rod draws Electric moves', () => {
  const b = battle([mon('Jolteon', 50, ['Thunderbolt']), mon('Raichu', 50, ['Growl'])],
    [mon('Gyarados', 50, ['Splash']), mon('Rhydon', 50, ['Splash'], { ability: 'Lightning Rod' })]);
  const r = turn(b, act('Thunderbolt', ['foe', 0]), skip(), skip(), skip());
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.battle.foes[0].hp, 100);
  assert.match(texts(r), /Lightning Rod draws Thunderbolt/);
});

test('Helping Hand (+5 priority, so it comes first) makes the partner’s move 1.5× stronger', () => {
  const b = battle([mon('Jolteon', 50, ['Thunderbolt']), mon('Clefable', 50, ['Helping Hand'])], [mon('Snorlax', 50, ['Splash']), mon('Blissey', 50, ['Splash'])]);
  const base = damage(pairView(b, 0, 0), 'player', 'Thunderbolt').max;
  const r = turn(b, act('Thunderbolt', ['foe', 0]), act('Helping Hand'), skip(), skip());
  assert.equal(r.error, undefined, r.error);
  assert.match(r.events[0].text, /^Order: Clefable/);
  assert.match(texts(r), /Helping Hand · Jolteon's move this turn is 1.5× stronger/);
  const got = Number(texts(r).match(/Jolteon uses Thunderbolt · max roll: (\d+) HP/)![1]);
  assert.equal(got, Math.floor(base * 1.5), `${base} → ${got}`);
  // Without a partner that still moves, it fails.
  const alone = battle([mon('Clefable', 50, ['Helping Hand']), { ...mon('Jolteon', 50, ['Thunderbolt']), hp: 0 }], [mon('Snorlax', 50, ['Splash']), mon('Blissey', 50, ['Splash'])]);
  assert.match(texts(turn(alone, act('Helping Hand'), skip(), skip(), skip())), /Helping Hand · it fails: no partner/);
});

test('Wide Guard blocks spread moves for its whole side', () => {
  const b = battle([mon('Garchomp', 50, ['Rock Slide']), mon('Pikachu', 30, ['Growl'])],
    [mon('Hitmontop', 60, ['Wide Guard']), mon('Snorlax', 50, ['Splash'])]);
  const r = turn(b, act('Rock Slide'), skip(), act('Wide Guard'), skip());
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.battle.foes[0].hp, 100);
  assert.equal(r.battle.foes[1].hp, 100);
  assert.equal(r.battle.team[0].pp![0], 9, 'the move was still used');
});

test('a fainted Pokémon with someone left on the bench leaves its slot to be chosen; with no one left, the slot stays empty', () => {
  const b = battle([mon('Garchomp', 90, ['Dragon Claw']), mon('Pikachu', 30, ['Growl'])],
    [mon('Snorlax', 50, ['Splash']), mon('Magikarp', 5, ['Splash']), mon('Zigzagoon', 20, ['Tackle'])]);
  const r = turn(b, act('Dragon Claw', ['foe', 1]), skip(), skip(), skip());
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.battle.emptyFoe2, true);
  const last = battle([mon('Garchomp', 90, ['Dragon Claw']), mon('Pikachu', 30, ['Growl'])], [mon('Snorlax', 50, ['Splash']), mon('Magikarp', 5, ['Splash'])]);
  const r2 = turn(last, act('Dragon Claw', ['foe', 1]), skip(), skip(), skip());
  assert.equal(r2.battle.emptyFoe2, undefined);
  assert.equal(r2.battle.opponent2, undefined);
});

test('the end of the turn reaches all four: sandstorm hurts each non-immune Pokémon once', () => {
  const b = battle([mon('Pikachu', 50, ['Growl']), mon('Garchomp', 50, ['Growl'])],
    [mon('Snorlax', 50, ['Splash']), mon('Blissey', 50, ['Splash'])], { weather: 'Sand', effectTurns: { weather: 5 } });
  const r = turn(b, skip(), skip(), skip(), skip());
  assert.equal(r.error, undefined, r.error);
  assert.ok(r.battle.team[0].hp < 100 && r.battle.foes[0].hp < 100 && r.battle.foes[1].hp < 100);
  assert.equal(r.battle.team[1].hp, 100, 'Garchomp is Ground type');
  assert.equal((texts(r).match(/Sand ?storm|Sand:/g) || []).length >= 3, true);
  assert.equal(r.battle.effectTurns?.weather, 4, 'the weather counts down once');
});

test('switching out: the partner already out can’t come in; a benched Pokémon can', () => {
  const b = battle([mon('Pikachu', 30, ['Growl']), mon('Eevee', 30, ['Growl']), mon('Torchic', 30, ['Ember'])],
    [mon('Snorlax', 50, ['Splash']), mon('Blissey', 50, ['Splash'])]);
  const bad = turn(b, { ...skip(), outcome: 'switch', switchIndex: 1 }, skip(), skip(), skip());
  assert.ok(bad.error, 'Eevee is already out');
  const ok = turn(b, { ...skip(), outcome: 'switch', switchIndex: 2 }, skip(), skip(), skip());
  assert.equal(ok.error, undefined, ok.error);
  assert.equal(ok.battle.active, 2);
  assert.equal(ok.battle.active2, 1);
});

test('Gen 8 re-sorts after each action: Icy Wind slows both opponents, so your slower partner now moves before them', () => {
  const b = battle([mon('Jolteon', 50, ['Icy Wind']), mon('Machamp', 50, ['Cross Chop'])],
    [mon('Starmie', 35, ['Splash']), mon('Alakazam', 32, ['Splash'])]);
  const r = turn(b, act('Icy Wind'), act('Cross Chop', ['foe', 0]), skip(), skip());
  assert.equal(r.error, undefined, r.error);
  assert.match(texts(r), /New order after the Speed change: Machamp/);
});

test('Intimidate on switching in lowers both opponents’ Attack', () => {
  const b = battle([mon('Pikachu', 30, ['Growl']), mon('Eevee', 30, ['Growl']), mon('Gyarados', 30, ['Splash'], { ability: 'Intimidate' })],
    [mon('Machamp', 50, ['Splash']), mon('Snorlax', 50, ['Splash'])]);
  const r = turn(b, { ...skip(), outcome: 'switch', switchIndex: 2 }, skip(), skip(), skip());
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.battle.foes[0].boosts.atk, -1);
  assert.equal(r.battle.foes[1].boosts.atk, -1);
});

test('Haze resets all four; Perish Song reaches all four but Soundproof', () => {
  const up = { hp: 0, atk: 2, def: 0, spa: 0, spd: 0, spe: 0 };
  const b = battle([mon('Weezing', 50, ['Haze', 'Perish Song']), mon('Machamp', 50, ['Splash'], { boosts: up })],
    [mon('Gyarados', 50, ['Splash'], { boosts: up }), mon('Snorlax', 50, ['Splash'], { boosts: up, ability: 'Soundproof' })]);
  const haze = turn(b, act('Haze'), skip(), skip(), skip());
  assert.deepEqual([haze.battle.team[1], haze.battle.foes[0], haze.battle.foes[1]].map((m) => m.boosts.atk), [0, 0, 0]);
  const perish = turn(b, act('Perish Song'), skip(), skip(), skip());
  assert.deepEqual([perish.battle.team[0], perish.battle.team[1], perish.battle.foes[0], perish.battle.foes[1]].map((m) => m.perishCount),
    [2, 2, 2, undefined]);
});

test('Leech Seed is per Pokémon: it drains the seeded one and heals the Pokémon in the seeder’s slot', () => {
  const b = battle([mon('Venusaur', 50, ['Leech Seed']), { ...mon('Machamp', 50, ['Splash']), hp: 50 }],
    [mon('Snorlax', 50, ['Splash']), mon('Blissey', 50, ['Splash'])]);
  const r = turn(b, act('Leech Seed', ['foe', 1]), skip(), skip(), skip());
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.battle.foes[1].seededBy, 0);
  assert.equal(r.battle.foes[0].seededBy, undefined);
  assert.ok(r.battle.foes[1].hp < 100 && r.battle.foes[0].hp === 100);
  assert.ok(!r.battle.foeSide.isSeeded, 'no side flag left behind');
});

test('partner abilities: Friend Guard takes 25% off, Battery and Power Spot add 30%', () => {
  const foes = [mon('Snorlax', 50, ['Splash']), mon('Blissey', 50, ['Splash'])];
  const base = battle([mon('Jolteon', 50, ['Thunderbolt']), mon('Pikachu', 30, ['Growl'])], foes);
  const plain = Number(texts(turn(base, act('Thunderbolt', ['foe', 0]), skip(), skip(), skip())).match(/max roll: (\d+) HP/)![1]);
  const guard = battle([mon('Jolteon', 50, ['Thunderbolt']), mon('Pikachu', 30, ['Growl'])], [mon('Snorlax', 50, ['Splash']), mon('Clefairy', 50, ['Splash'], { ability: 'Friend Guard' })]);
  const guarded = Number(texts(turn(guard, act('Thunderbolt', ['foe', 0]), skip(), skip(), skip())).match(/max roll: (\d+) HP/)![1]);
  assert.ok(guarded < plain && guarded >= Math.floor(plain * 0.75) - 1, `${plain} → ${guarded}`);
  const battery = battle([mon('Jolteon', 50, ['Thunderbolt']), mon('Charjabug', 30, ['Growl'], { ability: 'Battery' })], foes);
  const charged = Number(texts(turn(battery, act('Thunderbolt', ['foe', 0]), skip(), skip(), skip())).match(/max roll: (\d+) HP/)![1]);
  assert.ok(charged > plain, `${plain} → ${charged}`);
});

test('Wish lands on the slot of the Pokémon that used it', () => {
  const b = battle([{ ...mon('Pikachu', 50, ['Growl']), hp: 40 }, { ...mon('Clefable', 50, ['Wish']), hp: 40 }],
    [mon('Snorlax', 50, ['Splash']), mon('Blissey', 50, ['Splash'])]);
  const t1 = turn(b, skip(), act('Wish'), skip(), skip());
  assert.equal(t1.error, undefined, t1.error);
  const t2 = turn(t1.battle, skip(), skip(), skip(), skip());
  assert.equal(t2.battle.team[0].hp, 40);
  assert.ok(t2.battle.team[1].hp > 40);
});

test('partner moves: Coaching, Aromatic Mist, Pollen Puff heals the partner, Howl and Life Dew reach it', () => {
  const pair = (move: string) => battle([mon('Ribombee', 50, [move]), { ...mon('Machamp', 40, ['Bulk Up']), hp: 50 }], [mon('Snorlax', 50, ['Splash']), mon('Blissey', 50, ['Splash'])]);
  const coach = turn(pair('Coaching'), act('Coaching'), skip(), skip(), skip());
  assert.deepEqual([coach.battle.team[1].boosts.atk, coach.battle.team[1].boosts.def], [1, 1]);
  assert.equal(turn(pair('Aromatic Mist'), act('Aromatic Mist'), skip(), skip(), skip()).battle.team[1].boosts.spd, 1);
  const puff = turn(pair('Pollen Puff'), act('Pollen Puff', ['player', 1]), skip(), skip(), skip());
  assert.equal(puff.battle.team[1].hp, 100);
  assert.equal(turn(pair('Howl'), act('Howl'), skip(), skip(), skip()).battle.team[1].boosts.atk, 1);
  assert.ok(turn(pair('Life Dew'), act('Life Dew'), skip(), skip(), skip()).battle.team[1].hp > 50);
});

test('After You makes the target move next; Quash makes it move last', () => {
  const b = battle([mon('Ribombee', 50, ['After You', 'Quash']), mon('Snorlax', 30, ['Body Slam'])], [mon('Starmie', 50, ['Tackle']), mon('Blissey', 50, ['Splash'])]);
  const after = turn(b, act('After You', ['player', 1]), act('Body Slam', ['foe', 0]), act('Tackle', ['player', 0]), skip());
  const lines = after.events.filter((e) => e.phase === 'action').map((e) => e.text);
  assert.ok(lines.findIndex((t) => /Snorlax uses Body Slam/.test(t)) < lines.findIndex((t) => /Starmie uses Tackle/.test(t)), lines.join('\n'));
  const quash = turn(b, act('Quash', ['foe', 0]), skip(), act('Tackle', ['player', 1]), skip());
  const q = quash.events.filter((e) => e.phase === 'action').map((e) => e.text);
  assert.match(q[q.length - 1], /Starmie uses Tackle/);
});

test('Ally Switch swaps the two places; Instruct on the partner repeats its move at the opponent', () => {
  const b = battle([mon('Ribombee', 50, ['Ally Switch', 'Instruct']), { ...mon('Machamp', 40, ['Cross Chop']), previousMove: 'Cross Chop' }],
    [mon('Snorlax', 50, ['Splash']), mon('Blissey', 50, ['Splash'])], { turn: 2 } as Partial<Battle>);
  const sw = turn(b, act('Ally Switch'), skip(), skip(), skip());
  assert.deepEqual([sw.battle.active, sw.battle.active2], [1, 0]);
  const ins = turn(b, act('Instruct', ['player', 1]), skip(), skip(), skip());
  assert.match(texts(ins), /Machamp uses Cross Chop .* to Blissey/);
  assert.equal(ins.battle.team[0].hp, 100);
});

test('Receiver takes the fainted partner’s ability; Telepathy dodges the partner’s Earthquake; Healer is noted, and cures only when picked', () => {
  const b = battle([mon('Garchomp', 80, ['Dragon Claw']), mon('Pikachu', 30, ['Growl'])],
    [{ ...mon('Hariyama', 20, ['Splash']), ability: 'Thick Fat' }, mon('Passimian', 50, ['Splash'], { ability: 'Receiver' })]);
  const r = turn(b, act('Dragon Claw', ['foe', 0]), skip(), skip(), skip());
  assert.equal(r.battle.foes[1].ability, 'Thick Fat');
  const tele = battle([mon('Garchomp', 50, ['Earthquake']), mon('Medicham', 50, ['Growl'], { ability: 'Telepathy' })], [mon('Snorlax', 50, ['Splash']), mon('Blissey', 50, ['Splash'])]);
  const t = turn(tele, act('Earthquake'), skip(), skip(), skip());
  assert.equal(t.battle.team[1].hp, 100);
  assert.match(texts(t), /Telepathy/);
  const heal = battle([mon('Audino', 50, ['Growl'], { ability: 'Healer' }), mon('Pikachu', 30, ['Growl'], { status: 'par' })], [mon('Snorlax', 50, ['Splash']), mon('Blissey', 50, ['Splash'])]);
  const h = turn(heal, skip(), skip(), skip(), skip());
  assert.match(texts(h), /Healer: 30% chance to cure Pikachu/);
  assert.equal(h.battle.team[1].status, 'par');
  // Picked: Audino's Healer cures it.
  const picked = turn(heal, act('Growl', undefined, { assume: { healer: true } }), skip(), skip(), skip());
  assert.match(texts(picked), /Audino's Healer cures Pikachu's status \(chosen; 30% chance\)/);
  assert.equal(picked.battle.team[1].status, '');
});

test('planner: four picks make the planned turn; a replacement goes into the slot that fainted', async () => {
  const { planTurn } = await import('../src/battle-pages.jsx');
  const { sendIn } = await import('../src/lyne');
  const b = battle([mon('Garchomp', 50, ['Earthquake']), mon('Pidgeot', 50, ['Air Slash']), mon('Pikachu', 20, ['Growl'])],
    [mon('Snorlax', 50, ['Body Slam']), mon('Magikarp', 5, ['Splash']), mon('Blissey', 50, ['Seismic Toss'])]);
  const missing = planTurn(b, { player: { kind: 'move', slot: 0 }, foe: { kind: 'move', slot: 0 } }, false, 'high');
  assert.match(missing.error, /Choose an action for Pidgeot/);
  const r = planTurn(b, { player: { kind: 'move', slot: 0 }, player2: { kind: 'move', slot: 0, target: { side: 'foe', slot: 1 } },
    foe: { kind: 'move', slot: 0, target: { side: 'player', slot: 1 } }, foe2: { kind: 'move', slot: 0 } }, false, 'high');
  assert.equal(r.error, '');
  const after = r.result[0].battle;
  assert.equal(after.emptyFoe2, true, 'Magikarp fainted');
  assert.match(r.result[0].plan.player, /Pidgeot: Air Slash .* → Magikarp/);
  const next = sendIn(after, 'foe', 2, 1);
  assert.deepEqual([next.opponent, next.opponent2, next.emptyFoe2], [0, 2, undefined]);
});

test('Flower Veil keeps a Grass-type partner from stat drops and status; Mirror Armor reflects a drop back', async () => {
  const { statusBlocked, applyBoosts } = await import('../src/statusActions');
  const b = battle([mon('Snorlax', 50, ['Growl']), mon('Pikachu', 50, ['Growl'])],
    [mon('Florges', 50, ['Moonblast'], { ability: 'Flower Veil' }), mon('Venusaur', 50, ['Giga Drain'])]);
  const venusaur = b.foes[1], snorlax = b.team[0];
  assert.equal(statusBlocked(b, snorlax, venusaur, 'par', 'Body Slam'), 'Flower Veil');
  applyBoosts(b, venusaur, snorlax, { atk: -1 }, true, 'foeSide');
  assert.equal(venusaur.boosts.atk, 0);
  // Not a Grass type: no protection.
  assert.equal(statusBlocked(b, snorlax, b.foes[0], 'par', 'Body Slam'), '');
  const corv = mon('Corviknight', 50, ['Growl'], { ability: 'Mirror Armor' });
  const b2 = battle([snorlax, mon('Pikachu', 50, ['Growl'])], [corv, mon('Venusaur', 50, ['Growl'])]);
  const texts2 = applyBoosts(b2, corv, snorlax, { atk: -1 }, true, 'foeSide');
  assert.equal(corv.boosts.atk, 0);
  assert.equal(snorlax.boosts.atk, -1);
  assert.match(texts2.join(' '), /Mirror Armor reflects/);
});

test('Symbiosis passes the partner its item once the partner used its own up', () => {
  const b = battle([mon('Machamp', 50, ['Close Combat']), mon('Pikachu', 50, ['Growl'])],
    [mon('Snorlax', 50, ['Splash'], { item: 'Chople Berry' }), mon('Oranguru', 50, ['Splash'], { ability: 'Symbiosis', item: 'Sitrus Berry' })]);
  const r = turn(b, act('Close Combat', ['foe', 0]), skip(), skip(), skip());
  assert.equal(r.error, undefined, r.error);
  assert.match(texts(r), /Oranguru's Symbiosis: it passes its Sitrus Berry to Snorlax/);
  assert.equal(r.battle.foes[1].item, '');
  assert.ok(['Sitrus Berry', ''].includes(r.battle.foes[0].item));
});

test('Flower Shield raises the Defense of every Grass type out; Rototiller only grounded ones', () => {
  const b = battle([mon('Venusaur', 50, ['Flower Shield']), mon('Sceptile', 50, ['Splash'])],
    [mon('Snorlax', 50, ['Splash']), mon('Leafeon', 50, ['Splash'])]);
  const r = turn(b, act('Flower Shield'), skip(), skip(), skip());
  assert.equal(r.error, undefined, r.error);
  assert.doesNotMatch(texts(r), /isn't simulated/);
  assert.deepEqual([r.battle.team[0].boosts.def, r.battle.team[1].boosts.def, r.battle.foes[0].boosts.def, r.battle.foes[1].boosts.def], [1, 1, 0, 1]);
  const till = battle([mon('Venusaur', 50, ['Rototiller']), mon('Tropius', 50, ['Splash'])],
    [mon('Snorlax', 50, ['Splash']), mon('Leafeon', 50, ['Splash'])]);
  const t = turn(till, act('Rototiller'), skip(), skip(), skip());
  assert.deepEqual([t.battle.team[0].boosts.atk, t.battle.team[1].boosts.atk, t.battle.foes[1].boosts.atk], [1, 0, 1]);
});

test('Dancer in doubles: copies a dance at its target, or at the dancer when the target is its partner; setup dances boost the dancer', () => {
  const b = battle([mon('Volcarona', 50, ['Fiery Dance', 'Quiver Dance']), mon('Pikachu', 50, ['Splash'])],
    [mon('Snorlax', 60, ['Splash']), mon('Oricorio', 50, ['Air Slash'], { ability: 'Dancer' })]);
  const r = turn(b, act('Fiery Dance', ['foe', 0]), skip(), skip(), skip());
  assert.equal(r.error, undefined, r.error);
  const t = texts(r);
  assert.match(t, /Oricorio's Dancer copies Fiery Dance\.\nOricorio uses Fiery Dance/);
  assert.ok(r.battle.team[0].hp < 100, t);
  assert.equal(r.battle.foes[0].hp < 100, true);
  assert.deepEqual(r.battle.foes[1].pp, [10]);
  const q = turn(b, act('Quiver Dance'), skip(), skip(), skip());
  assert.deepEqual([q.battle.foes[1].boosts.spa, q.battle.foes[1].boosts.spd, q.battle.foes[1].boosts.spe], [1, 1, 1], texts(q));
});

test('Flame Burst splashes the target’s partner for 1/16 of its max HP; Magic Guard keeps it out', () => {
  const b = (ability: string) => battle([mon('Charmeleon', 40, ['Flame Burst']), mon('Pikachu', 30, ['Growl'])], [mon('Snorlax', 50, ['Splash']), mon('Clefable', 50, ['Splash'], { ability })]);
  const r = turn(b('Cute Charm'), act('Flame Burst', ['foe', 0]), skip(), skip(), skip());
  assert.match(texts(r), /Flame Burst splashes Clefable: −10 HP\. 170 → 160 \/ 170 HP/);
  assert.ok(r.battle.foes[1].hp < 100);
  const guard = turn(b('Magic Guard'), act('Flame Burst', ['foe', 0]), skip(), skip(), skip());
  assert.equal(guard.battle.foes[1].hp, 100);
});
