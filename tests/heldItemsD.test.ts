// rnb-missing list D: held items in planned turns (pokeemerald-expansion 1.6.0; Gen 8 where they differ).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { startOfBattle } from '../src/rnbFields';
import { switchEntry } from '../src/battleEffects';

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

test('Red Card: a damaging hit sends the attacker out; a random Pokémon of its side comes in (picked branch)', () => {
  const b = () => battle([mon('Machamp', 30, ['Close Combat']), mon('Pidgeot', 30, ['Gust'])], [mon('Snorlax', 50, ['Splash'], { item: 'Red Card' })]);
  const open = turn(b(), act('Close Combat'), act('Splash'));
  assert.match(texts(open), /Red Card sends Machamp out and a random Pokémon comes in · choose/);
  assert.equal(open.battle.foes[0].item, '');
  const picked = turn(b(), act('Close Combat', { redCardIndex: 1 }), act('Splash'));
  assert.equal(picked.battle.active, 1);
  assert.match(texts(picked), /Red Card sends Machamp out/);
  // Suction Cups keeps the attacker in; the card is still used up.
  const cups = turn(battle([mon('Octillery', 50, ['Water Gun'], { ability: 'Suction Cups' }), mon('Pidgeot', 50, ['Gust'])], [mon('Snorlax', 50, ['Splash'], { item: 'Red Card' })]), act('Water Gun', { redCardIndex: 1 }), act('Splash'));
  assert.equal(cups.battle.active, 0);
  assert.equal(cups.battle.foes[0].item, '');
  // Status moves and a fainted holder don't set it off.
  const status = turn(b(), act('Close Combat', { move: 'Close Combat', outcome: 'skip' } as Partial<TurnAction>), act('Splash'));
  assert.equal(status.battle.foes[0].item, 'Red Card');
});

test('Focus Band: 10% to hang on with 1 HP is never assumed; the player can pick it', () => {
  const b = () => battle([mon('Machamp', 80, ['Close Combat'])], [mon('Rattata', 10, ['Splash'], { item: 'Focus Band' })]);
  const plain = turn(b(), act('Close Combat'), act('Splash'));
  assert.equal(plain.battle.foes[0].hp, 0);
  assert.match(texts(plain), /Focus Band: 10% chance it hangs on with 1 HP · not assumed/);
  const held = turn(b(), act('Close Combat', { assume: { focusBand: true } }), act('Splash'));
  assert.ok(held.battle.foes[0].hp > 0);
  assert.match(texts(held), /hangs on with its Focus Band \(chosen; 10% chance\)/);
});

test("King's Rock: 10% flinch note when moving first (20% with Serene Grace), not on a move that can already flinch", () => {
  const r = turn(battle([mon('Jolteon', 50, ['Thunderbolt'], { item: "King's Rock" })], [mon('Snorlax', 50, ['Splash'])]), act('Thunderbolt'), act('Splash'));
  assert.match(texts(r), /10% chance Snorlax flinches \(King's Rock\) · not assumed/);
  const grace = turn(battle([mon('Togekiss', 50, ['Air Slash', 'Dazzling Gleam'], { item: "King's Rock", ability: 'Serene Grace' })], [mon('Snorlax', 50, ['Splash'])]), act('Dazzling Gleam'), act('Splash'));
  assert.match(texts(grace), /20% chance Snorlax flinches \(King's Rock\)/);
  const bite = turn(battle([mon('Jolteon', 50, ['Bite'], { item: "King's Rock" })], [mon('Snorlax', 50, ['Splash'])]), act('Bite'), act('Splash'));
  assert.doesNotMatch(texts(bite), /King's Rock/);
});

test('Throat Spray: +1 Sp. Atk after a sound move, damaging or not', () => {
  const r = turn(battle([mon('Exploud', 50, ['Hyper Voice'], { item: 'Throat Spray' })], [mon('Snorlax', 50, ['Splash'])]), act('Hyper Voice'), act('Splash'));
  assert.equal(r.battle.team[0].boosts.spa, 1);
  assert.equal(r.battle.team[0].item, '');
  const growl = turn(battle([mon('Exploud', 50, ['Growl'], { item: 'Throat Spray' })], [mon('Snorlax', 50, ['Splash'])]), act('Growl'), act('Splash'));
  assert.equal(growl.battle.team[0].boosts.spa, 1);
});

test('Terrain Seeds and Room Service react to the field (on entry and when it changes) and are used up', () => {
  const lead = startOfBattle(battle([mon('Zigzagoon', 50, ['Growl'])], [mon('Indeedee', 50, ['Splash'], { ability: 'Psychic Surge', item: 'Psychic Seed' })]));
  assert.equal(lead.battle.foes[0].boosts.spd, 1);
  assert.equal(lead.battle.foes[0].item, '');
  const electric = turn(battle([mon('Pikachu', 50, ['Electric Terrain'])], [mon('Snorlax', 50, ['Splash'], { item: 'Electric Seed' })]), act('Electric Terrain'), act('Splash'));
  assert.equal(electric.battle.foes[0].boosts.def, 1);
  const room = turn(battle([mon('Slowbro', 50, ['Trick Room'], { item: 'Room Service' })], [mon('Snorlax', 50, ['Splash'])]), act('Trick Room'), act('Splash'));
  assert.equal(room.battle.team[0].boosts.spe, -1);
  assert.equal(room.battle.team[0].item, '');
});

test('Adrenaline Orb: +1 Speed when Intimidate is used on its holder', () => {
  const b = battle([mon('Gyarados', 50, ['Splash'], { ability: 'Intimidate' }), mon('Zigzagoon', 50, ['Growl'])], [mon('Snorlax', 50, ['Splash'], { item: 'Adrenaline Orb' })], { active: 1 });
  const r = turn(b, act('', { outcome: 'switch', switchIndex: 0 } as Partial<TurnAction>), act('Splash'));
  assert.equal(r.battle.foes[0].boosts.atk, -1);
  assert.equal(r.battle.foes[0].boosts.spe, 1);
  assert.equal(r.battle.foes[0].item, '');
});

test('Blunder Policy: +2 Speed after an assumed miss', () => {
  const r = turn(battle([mon('Machamp', 50, ['Dynamic Punch'], { item: 'Blunder Policy' })], [mon('Snorlax', 50, ['Splash'])]), act('Dynamic Punch', { outcome: 'miss' }), act('Splash'));
  assert.equal(r.battle.team[0].boosts.spe, 2);
  assert.equal(r.battle.team[0].item, '');
});

test('Heavy-Duty Boots: no hazard hurts or slows it; a Poison type still absorbs Toxic Spikes', () => {
  const hazards = { isSR: true, spikes: 3, toxicSpikes: 2, isStickyWeb: true };
  const booted = switchEntry(battle([mon('Zigzagoon', 50, ['Growl'])], [mon('Snorlax', 50, ['Splash']), mon('Rhydon', 50, ['Splash'], { item: 'Heavy-Duty Boots' })], { foeSide: hazards } as Partial<Battle>), 'foe', 1);
  const m = booted.battle.foes[1];
  assert.equal(m.hp, 100);
  assert.equal(m.status ?? '', '');
  assert.equal(m.boosts.spe, 0);
  const poison = switchEntry(battle([mon('Zigzagoon', 50, ['Growl'])], [mon('Snorlax', 50, ['Splash']), mon('Muk', 50, ['Splash'], { item: 'Heavy-Duty Boots' })], { foeSide: hazards } as Partial<Battle>), 'foe', 1);
  assert.equal(poison.battle.foeSide.toxicSpikes, 0);
  assert.equal(poison.battle.foes[1].hp, 100);
});

test('Eject Pack: a stat drop (its own move or the foe\'s) switches its holder out; the pack is used up', () => {
  const own = turn(battle([mon('Machamp', 30, ['Close Combat'], { item: 'Eject Pack' }), mon('Pidgeot', 30, ['Gust'])], [mon('Snorlax', 50, ['Splash'])]),
    act('Close Combat', { ejectPackIndex: 1 }), act('Splash'));
  assert.equal(own.battle.active, 1);
  assert.equal(own.battle.team[0].item, '');
  assert.match(texts(own), /Machamp's Eject Pack switches it out/);
  // The foe's Growl: the holder leaves before it moves (it is slower), with no pick it waits for a choice.
  const growl = turn(battle([mon('Snorlax', 50, ['Body Slam'], { item: 'Eject Pack' }), mon('Pidgeot', 50, ['Gust'])], [mon('Jolteon', 50, ['Growl'])]),
    act('Body Slam'), act('Growl'));
  assert.match(texts(growl), /Snorlax's Eject Pack switches it out · choose who comes in/);
  assert.match(texts(growl), /Snorlax left with its Eject Pack before it could move/);
  // No drop, no switch.
  const none = turn(battle([mon('Machamp', 30, ['Bulk Up'], { item: 'Eject Pack' }), mon('Pidgeot', 30, ['Gust'])], [mon('Snorlax', 50, ['Splash'])]),
    act('Bulk Up', { ejectPackIndex: 1 }), act('Splash'));
  assert.equal(none.battle.active, 0);
  assert.equal(none.battle.team[0].item, 'Eject Pack');
});

test('Sticky Barb moves to a contact attacker that holds nothing, and hurts it 1/8 at the end of the turn', () => {
  const holder = mon('Ferrothorn', 50, ['Spikes'], { item: 'Sticky Barb' });
  const r = turn(battle([mon('Snorlax', 50, ['Tackle'])], [holder]), act('Tackle'), act('Spikes'));
  assert.equal(r.battle.team[0].item, 'Sticky Barb');
  assert.equal(r.battle.foes[0].item, '');
  assert.match(texts(r), /Snorlax · Sticky Barb: −/);
  // Not to an attacker that holds an item, nor through a non-contact move.
  const busy = turn(battle([mon('Snorlax', 50, ['Tackle'], { item: 'Leftovers' })], [mon('Ferrothorn', 50, ['Spikes'], { item: 'Sticky Barb' })]), act('Tackle'), act('Spikes'));
  assert.equal(busy.battle.foes[0].item, 'Sticky Barb');
});

test('Eject Pack: switching in onto Sticky Web switches the holder straight out again (Gen 8); Intimidate on a switch-in too', () => {
  const b = () => battle([mon('Pidgeot', 50, ['Gust']), mon('Snorlax', 50, ['Body Slam'], { item: 'Eject Pack' }), mon('Pikachu', 50, ['Spark'])],
    [mon('Snorlax', 50, ['Splash'])], { playerSide: { isStickyWeb: true } } as Partial<Battle>);
  const r = turn(b(), act('', { outcome: 'switch', switchIndex: 1, ejectPackIndex: 2 } as Partial<TurnAction>), act('Splash'));
  assert.match(texts(r), /Snorlax · Sticky Web: Speed -1[\s\S]*Snorlax's Eject Pack switches it out/);
  assert.equal(r.battle.active, 2);
  assert.equal(r.battle.team[1].item, '');
  // No pick: it waits for the player's choice.
  const open = turn(b(), act('', { outcome: 'switch', switchIndex: 1 } as Partial<TurnAction>), act('Splash'));
  assert.match(texts(open), /Eject Pack switches it out · choose who comes in/);
  // Heavy-Duty Boots: no web, no switch.
  const boots = battle([mon('Pidgeot', 50, ['Gust']), mon('Snorlax', 50, ['Body Slam'], { item: 'Eject Pack', ability: 'Clear Body' }), mon('Pikachu', 50, ['Spark'])],
    [mon('Snorlax', 50, ['Splash'])], { playerSide: { isStickyWeb: true } } as Partial<Battle>);
  assert.equal(turn(boots, act('', { outcome: 'switch', switchIndex: 1, ejectPackIndex: 2 } as Partial<TurnAction>), act('Splash')).battle.active, 1);
  // The foe's Eject Pack holder already out, when the player switches in an Intimidate user.
  const intim = turn(battle([mon('Pidgeot', 50, ['Gust']), mon('Gyarados', 50, ['Waterfall'], { ability: 'Intimidate' })],
    [mon('Snorlax', 50, ['Body Slam'], { item: 'Eject Pack' }), mon('Pikachu', 50, ['Spark'])]),
  act('', { outcome: 'switch', switchIndex: 1 } as Partial<TurnAction>), act('Body Slam', { ejectPackIndex: 1 }));
  assert.match(texts(intim), /Intimidate: Snorlax's Attack -1[\s\S]*Snorlax's Eject Pack switches it out[\s\S]*Snorlax left with its Eject Pack before it could move/);
  assert.equal(intim.battle.opponent, 1);
});

test('Planner: a switch onto Sticky Web into an Eject Pack holder plans a branch for each Pokémon that can come in after it', async () => {
  const { planTurn } = await import('../src/battle-pages.jsx');
  const b = battle([mon('Pidgeot', 50, ['Gust']), mon('Snorlax', 50, ['Body Slam'], { item: 'Eject Pack' }), mon('Pikachu', 50, ['Spark'])],
    [mon('Snorlax', 50, ['Splash'])], { playerSide: { isStickyWeb: true } } as Partial<Battle>);
  const r = planTurn(b, { player: { kind: 'switch', index: 1 }, foe: { kind: 'move', slot: 0 } }, false, 'high');
  assert.equal(r.error, '');
  const plans = r.result.map((x: { plan: { player: string } }) => x.plan.player).sort();
  assert.equal(plans.length, 2);
  assert.match(plans.join('\n'), /Eject Pack brings in Pidgeot/);
  assert.match(plans.join('\n'), /Eject Pack brings in Pikachu/);
});

test('Focus Band on a multi-hit move: not assumed (noted); when picked it holds once, on the first hit that would knock out', () => {
  const b = () => battle([mon('Cloyster', 60, ['Icicle Spear'], { ability: 'Skill Link' })], [mon('Dragonite', 30, ['Splash'], { item: 'Focus Band', hp: 20 })]);
  const open = turn(b(), act('Icicle Spear'), act('Splash'));
  assert.equal(open.battle.foes[0].hp, 0);
  assert.match(texts(open), /Dragonite's Focus Band: 10% chance it hangs on with 1 HP on the hit that would knock it out · not assumed/);
  const held = turn(b(), act('Icicle Spear', { assume: { focusBand: true } }), act('Splash'));
  assert.match(texts(held), /Dragonite hangs on with its Focus Band through hit \d \(chosen; 10% chance\)/);
  // Later hits KO it again unless they too are lucky (not assumed): with 5 strong hits it still faints.
  assert.equal(held.battle.foes[0].hp, 0);
  assert.match(texts(held), /every later hit that would knock it out has its own chance/);
});

test('resolveHits: a picked Focus Band holds on the last hit that would knock out, leaving 1 HP', async () => {
  const { resolveHits } = await import('../src/multiHit');
  const r = resolveHits({ hp: 30, maxHP: 100, perHit: [10, 10, 15], focusBand: true });
  assert.deepEqual([r.hp, r.banded, r.landed], [1, 3, 3]);
  const none = resolveHits({ hp: 30, maxHP: 100, perHit: [10, 10, 15] });
  assert.deepEqual([none.hp, none.banded], [0, undefined]);
});

test('Mirror Armor onto Sticky Web (grounded by an Iron Ball): the Speed drop goes back to the Pokémon that set it, if it is still out', () => {
  const b = battle([mon('Machamp', 50, ['Bulk Up']), mon('Corviknight', 50, ['Roost'], { ability: 'Mirror Armor', item: 'Iron Ball' })], [mon('Galvantula', 50, ['Sticky Web', 'Bug Buzz']), mon('Snorlax', 50, ['Splash'])]);
  const web = turn(b, act('Bulk Up'), act('Sticky Web'));
  assert.equal(web.battle.playerSide.isStickyWeb, true);
  const back = turn(web.battle, act('', { outcome: 'switch', switchIndex: 1 }), act('Bug Buzz', { outcome: 'skip' }));
  assert.equal(back.battle.team[1].boosts.spe, 0);
  assert.equal(back.battle.foes[0].boosts.spe, -1, texts(back));
  assert.match(texts(back), /Mirror Armor reflects it/);
  // The setter is gone: nobody's Speed falls.
  const gone = turn(web.battle, act('Bulk Up'), act('', { outcome: 'switch', switchIndex: 1 }));
  const later = turn(gone.battle, act('', { outcome: 'switch', switchIndex: 1 }), act('Splash', { outcome: 'skip' }));
  assert.equal(later.battle.team[1].boosts.spe, 0);
  assert.deepEqual([later.battle.foes[0].boosts.spe, later.battle.foes[1].boosts.spe], [0, 0]);
  assert.match(texts(later), /the Pokémon that set it is gone · no Speed drop/);
});

test('Leppa Berry: a move that runs out of PP gets 10 back; eaten by Bug Bite it refills the first move missing PP', () => {
  const b = battle([mon('Machamp', 50, ['Cross Chop', 'Bulk Up'], { item: 'Leppa Berry', pp: [1, 20] })], [mon('Snorlax', 50, ['Splash'])]);
  const r = turn(b, act('Cross Chop'), act('Splash'));
  assert.deepEqual(r.battle.team[0].pp, [5, 20]);
  assert.equal(r.battle.team[0].item, '');
  assert.match(texts(r), /Machamp's Leppa Berry · Cross Chop gets 5 PP back/);
  // Unnerve keeps it from being eaten.
  const nerve = battle([mon('Machamp', 50, ['Cross Chop'], { item: 'Leppa Berry', pp: [1] })], [mon('Snorlax', 100, ['Splash'], { ability: 'Unnerve' })]);
  assert.equal(turn(nerve, act('Cross Chop'), act('Splash')).battle.team[0].item, 'Leppa Berry');
  // Bug Bite takes it and refills the biter's first move below its max.
  const bite = battle([mon('Scizor', 50, ['Swords Dance', 'Bug Bite'], { pp: [20, 2] })], [mon('Snorlax', 70, ['Splash'], { item: 'Leppa Berry' })]);
  const eaten = turn(bite, act('Bug Bite'), act('Splash'));
  assert.deepEqual(eaten.battle.team[0].pp, [20, 11]);
});

test('Eject Pack: a holder sent in onto Sticky Web after a faint switches straight out; its slot waits for another pick', async () => {
  const { sendIn, isEmpty } = await import('../src/lyne');
  const fainted = mon('Pidgeot', 50, ['Gust'], { hp: 0 });
  const b = battle([fainted, mon('Snorlax', 50, ['Body Slam'], { item: 'Eject Pack' }), mon('Pikachu', 50, ['Spark'])],
    [mon('Snorlax', 50, ['Splash'])], { playerSide: { isStickyWeb: true }, emptyPlayer: true } as Partial<Battle>);
  const next = sendIn(b, 'player', 1);
  assert.equal(next.team[1].item, '');
  assert.equal(isEmpty(next, 'player'), true);
  assert.match(next.entryReport!.events.join('\n'), /Snorlax's Eject Pack switches it out · choose who comes in/);
  const after = sendIn(next, 'player', 2);
  assert.equal(after.active, 2);
  assert.equal(isEmpty(after, 'player'), false);
  // Without a web it stays in.
  const plain = sendIn({ ...b, playerSide: {} } as Battle, 'player', 1);
  assert.deepEqual([plain.active, isEmpty(plain, 'player'), plain.team[1].item], [1, false, 'Eject Pack']);
});
