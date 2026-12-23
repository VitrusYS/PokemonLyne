// Moves from the 2026-12-17 Run & Bun scan (claude/rnb-missing.md sections A and B), checked against
// pokeemerald-expansion 1.6.0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { ESCAPE_BIT } from '../src/faintMoves';

const act = (move: string, extra: Partial<TurnAction> = {}): TurnAction => ({ move, outcome: 'max', critical: false, manualDamage: 0, note: '', ...extra } as TurnAction);
const mon = (species: string, moves: string[], extra: Record<string, unknown> = {}) => makeMon(species, 'rnb', { level: 60, moves, pp: [10, 10, 10, 10], ...extra });
const battle = (player: Mon, foe: Mon, field: Partial<Battle> = {}): Battle => ({
  mode: 'rnb', turn: 1, team: [player, mon('Zigzagoon', ['Tackle'], { level: 20 })], foes: [foe, mon('Wurmple', ['Tackle'], { level: 20 })],
  box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...field,
} as unknown as Battle);
const turn = (b: Battle, p: TurnAction, f: TurnAction, first: 'player' | 'foe' | 'auto' = 'auto') => {
  const r = resolveTurn(b, { player: p, foe: f, first, remaining: {} });
  assert.equal(r.error, undefined, r.error);
  return r;
};
const texts = (r: { events: { text: string }[] }) => r.events.map((e) => e.text).join('\n');

test('Future Sight lands at the end of the turn after next, on whoever is in', () => {
  let b = battle(mon('Snorlax', ['Curse']), mon('Alakazam', ['Future Sight', 'Calm Mind'], { level: 40 }));
  let r = turn(b, act('Curse'), act('Future Sight'));
  assert.equal(r.battle.team[0].hp, 100, 'no damage on the turn it is used');
  r = turn(r.battle, act('Curse'), act('Calm Mind'));
  const after2 = r.battle.team[0].hp;
  assert.doesNotMatch(texts(r), /Future Sight \(/);
  r = turn(r.battle, act('Curse'), act('Calm Mind'));
  assert.match(texts(r), /Future Sight \(highest roll/);
  assert.ok(r.battle.team[0].hp < after2);
});

test('Future Sight fails while one is already coming', () => {
  const b = battle(mon('Snorlax', ['Tackle']), mon('Alakazam', ['Future Sight'], { level: 40 }));
  const r1 = turn(b, act('Tackle'), act('Future Sight'));
  const r2 = turn(r1.battle, act('Tackle'), act('Future Sight'));
  assert.match(texts(r2), /Future Sight · it fails: an attack is already coming/);
});

test('Focus Punch fails when its user was hit first, works otherwise', () => {
  const b = battle(mon('Machamp', ['Mach Punch', 'Bulk Up']), mon('Breloom', ['Focus Punch']));
  let r = turn(b, act('Mach Punch'), act('Focus Punch'));
  assert.match(texts(r), /Focus Punch · it fails: it lost its focus/);
  assert.equal(r.battle.team[0].hp, 100);
  r = turn(b, act('Bulk Up'), act('Focus Punch'));
  assert.ok(r.battle.team[0].hp < 100);
});

test('Growth gives +2 in sun, +1 otherwise', () => {
  const r1 = turn(battle(mon('Machamp', ['Tackle']), mon('Venusaur', ['Growth'])), act('Tackle'), act('Growth'));
  assert.equal(r1.battle.foes[0].boosts.atk, 1);
  const r2 = turn(battle(mon('Machamp', ['Tackle']), mon('Venusaur', ['Growth']), { weather: 'Sun' }), act('Tackle'), act('Growth'));
  assert.equal(r2.battle.foes[0].boosts.atk, 2);
  assert.equal(r2.battle.foes[0].boosts.spa, 2);
});

test('Grassy Glide moves first in Grassy Terrain', () => {
  const b = battle(mon('Jolteon', ['Tackle']), mon('Rillaboom', ['Grassy Glide'], { level: 40 }), { terrain: 'Grassy' });
  const r = turn(b, act('Tackle'), act('Grassy Glide'));
  assert.match(r.events[0].text, /Rillaboom moves first/);
});

test('Clear Smog resets the target’s stat changes', () => {
  const r = turn(battle(mon('Machamp', ['Swords Dance']), mon('Weezing', ['Clear Smog'])), act('Swords Dance'), act('Clear Smog'), 'player');
  assert.equal(r.battle.team[0].boosts.atk, 0);
  assert.match(texts(r), /stat changes are reset/);
});

test('Rapid Spin clears hazards, Leech Seed and binding on the user’s side', () => {
  const foe = mon('Forretress', ['Rapid Spin']);
  Object.assign(foe, { trappingTurnsRemaining: 3, trappingMove: 'Wrap', trappedBy: { id: 'x', band: false } });
  const r = turn(battle(mon('Machamp', ['Bulk Up']), foe, { foeSide: { isSR: true, spikes: 2, isSeeded: true } }), act('Bulk Up'), act('Rapid Spin'));
  assert.equal(r.battle.foeSide.isSR, false);
  assert.equal(r.battle.foeSide.spikes, 0);
  assert.equal(r.battle.foeSide.isSeeded, false);
  assert.equal(r.battle.foes[0].trappingTurnsRemaining, undefined);
  assert.match(texts(r), /Rapid Spin clears Stealth Rock, Spikes, Leech Seed, Wrap/);
});

test('Steel Roller removes the terrain and fails without one', () => {
  let r = turn(battle(mon('Machamp', ['Bulk Up']), mon('Copperajah', ['Steel Roller']), { terrain: 'Electric' }), act('Bulk Up'), act('Steel Roller'));
  assert.equal(r.battle.terrain, '');
  r = turn(battle(mon('Machamp', ['Bulk Up']), mon('Copperajah', ['Steel Roller'])), act('Bulk Up'), act('Steel Roller'));
  assert.match(texts(r), /Steel Roller · it fails: there is no terrain/);
});

test('Dream Eater and Poltergeist fail instead of dealing 0', () => {
  let r = turn(battle(mon('Machamp', ['Bulk Up']), mon('Hypno', ['Dream Eater'])), act('Bulk Up'), act('Dream Eater'));
  assert.match(texts(r), /Dream Eater · it fails: Machamp isn't asleep/);
  r = turn(battle(mon('Machamp', ['Bulk Up']), mon('Dragapult', ['Poltergeist'])), act('Bulk Up'), act('Poltergeist'));
  assert.match(texts(r), /Poltergeist · it fails: Machamp holds no item/);
});

test('Natural Gift uses up the berry; Fling throws the item and applies it', () => {
  let r = turn(battle(mon('Machamp', ['Bulk Up']), mon('Snorlax', ['Natural Gift'], { item: 'Sitrus Berry' })), act('Bulk Up'), act('Natural Gift'));
  assert.equal(r.battle.foes[0].item, '');
  r = turn(battle(mon('Machamp', ['Bulk Up']), mon('Ambipom', ['Fling'], { item: 'Flame Orb' })), act('Bulk Up'), act('Fling'));
  assert.equal(r.battle.foes[0].item, '');
  assert.equal(r.battle.team[0].status, 'brn');
  r = turn(battle(mon('Machamp', ['Bulk Up']), mon('Ambipom', ['Fling'])), act('Bulk Up'), act('Fling'));
  assert.match(texts(r), /Fling · it fails: it has no item/);
});

test('2–5 hit moves: odds shown, planned as the roll says unless the player picks', () => {
  const b = battle(mon('Snorlax', ['Bulk Up']), mon('Cloyster', ['Icicle Spear'], { ability: 'Shell Armor' }));
  let r = turn(b, act('Bulk Up'), act('Icicle Spear'));
  assert.match(texts(r), /Icicle Spear hits 2–5 times \(2: 35%, 3: 35%, 4: 15%, 5: 15%\) · planned as 5/);
  r = turn(b, act('Bulk Up'), act('Icicle Spear', { assume: { hits: 2 } }));
  assert.match(texts(r), /planned as 2 \(chosen\)/);
  assert.match(texts(r), /2 hits/);
  const link = battle(mon('Snorlax', ['Bulk Up']), mon('Cloyster', ['Icicle Spear'], { ability: 'Skill Link' }));
  assert.doesNotMatch(texts(turn(link, act('Bulk Up'), act('Icicle Spear'))), /hits 2–5 times/);
});

test('Throat Chop stops sound moves this turn and next', () => {
  const b = battle(mon('Exploud', ['Boomburst', 'Tackle']), mon('Weavile', ['Throat Chop', 'Ice Shard']));
  let r = turn(b, act('Boomburst'), act('Throat Chop'));
  assert.match(texts(r), /can't use sound moves/);
  assert.equal(r.battle.foes[0].hp, 100, 'the Boomburst after it fails');
  const blocked = resolveTurn(r.battle, { player: act('Boomburst'), foe: act('Ice Shard'), first: 'auto', remaining: {} });
  assert.match(blocked.error ?? '', /cannot use Boomburst: Throat Chop/, 'still blocked next turn');
  r = turn(r.battle, act('Tackle'), act('Ice Shard'));
  r = turn(r.battle, act('Boomburst'), act('Ice Shard'));
  assert.ok(r.battle.foes[0].hp < 100, 'free again after two turns');
});

test('Anchor Shot / Spirit Shackle / Thousand Waves trap; Jaw Lock traps both; Ghosts stay free', () => {
  let r = turn(battle(mon('Machamp', ['Bulk Up']), mon('Dhelmise', ['Anchor Shot'])), act('Bulk Up'), act('Anchor Shot'));
  assert.ok((r.battle.team[0].volatileStatus ?? 0) & ESCAPE_BIT);
  r = turn(battle(mon('Machamp', ['Bulk Up']), mon('Drednaw', ['Jaw Lock'])), act('Bulk Up'), act('Jaw Lock'));
  assert.ok((r.battle.team[0].volatileStatus ?? 0) & ESCAPE_BIT);
  assert.ok((r.battle.foes[0].volatileStatus ?? 0) & ESCAPE_BIT);
  r = turn(battle(mon('Gengar', ['Calm Mind']), mon('Zygarde', ['Thousand Waves'])), act('Calm Mind'), act('Thousand Waves'));
  assert.ok(!((r.battle.team[0].volatileStatus ?? 0) & ESCAPE_BIT));
});

test('Burning Jealousy burns only a target whose stats rose this turn', () => {
  let r = turn(battle(mon('Machamp', ['Bulk Up']), mon('Torkoal', ['Burning Jealousy'], { level: 30 })), act('Bulk Up'), act('Burning Jealousy'), 'player');
  assert.equal(r.battle.team[0].status, 'brn');
  r = turn(battle(mon('Machamp', ['Tackle']), mon('Torkoal', ['Burning Jealousy'], { level: 30 })), act('Tackle'), act('Burning Jealousy'), 'player');
  assert.equal(r.battle.team[0].status, '');
});

test('Last Resort fails until the other moves were used', () => {
  const b = battle(mon('Machamp', ['Bulk Up']), mon('Eevee', ['Last Resort', 'Quick Attack']));
  let r = turn(b, act('Bulk Up'), act('Last Resort'), 'player');
  assert.match(texts(r), /Last Resort · it fails: Eevee hasn't used Quick Attack yet/);
  r = turn(r.battle, act('Bulk Up'), act('Quick Attack'), 'player');
  r = turn(r.battle, act('Bulk Up'), act('Last Resort'), 'player');
  assert.ok(r.battle.team[0].hp < 100);
});

test('Tri Attack notes its 20% status chance; Sparkling Aria cures a burn; Secret Power is noted', () => {
  let r = turn(battle(mon('Machamp', ['Bulk Up']), mon('Porygon2', ['Tri Attack'])), act('Bulk Up'), act('Tri Attack'));
  assert.match(texts(r), /20% chance Machamp gets burned, paralyzed or frozen/);
  const burned = mon('Machamp', ['Bulk Up']);
  burned.status = 'brn';
  r = turn(battle(burned, mon('Primarina', ['Sparkling Aria'])), act('Bulk Up'), act('Sparkling Aria'));
  assert.equal(r.battle.team[0].status, '');
  assert.doesNotMatch(texts(r), /not simulated yet/);
  r = turn(battle(mon('Machamp', ['Bulk Up']), mon('Mew', ['Secret Power'])), act('Bulk Up'), act('Secret Power'));
  assert.match(texts(r), /depends on where the battle is/);
});

test('Relic Song switches Meloetta’s forme; it reverts when it leaves', () => {
  const r = turn(battle(mon('Machamp', ['Bulk Up']), mon('Meloetta', ['Relic Song'])), act('Bulk Up'), act('Relic Song'));
  assert.equal(r.battle.foes[0].species, 'Meloetta-Pirouette');
  const out = turn(r.battle, act('Bulk Up'), act('Relic Song', { outcome: 'switch', switchIndex: 1 }));
  assert.equal(out.battle.foes[0].species, 'Meloetta');
});

test('Bide stores damage for two turns, then strikes back for double', () => {
  const b = battle(mon('Machamp', ['Tackle']), mon('Snorlax', ['Bide', 'Tackle']));
  let r = turn(b, act('Tackle'), act('Bide'), 'foe');
  assert.match(texts(r), /stores energy/);
  const taken1 = 100 - r.battle.foes[0].hp;
  r = turn(r.battle, act('Tackle'), act('Tackle'), 'foe');
  assert.match(texts(r), /locked into Bide/);
  r = turn(r.battle, act('Tackle'), act('Tackle'), 'foe');
  assert.match(texts(r), /unleashes its energy · 2× the \d+ damage/);
  assert.ok(taken1 > 0);
  assert.equal(r.battle.foes[0].bide, undefined);
});

test('Burn Up: the user stops being a Fire type, so a second Burn Up fails (and the AI sees it as useless)', async () => {
  const { makeMon } = await import('../src/engine');
  const { resolveTurn } = await import('../src/turns');
  const { repeatEffectOptions } = await import('../src/aiPrediction');
  const b = { mode: 'rnb', turn: 1, team: [makeMon('Snorlax', 'rnb', { level: 50, moves: ['Growl'] })], foes: [makeMon('Arcanine', 'rnb', { level: 50, moves: ['Burn Up', 'Crunch'] })], box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {} } as any;
  const a = (move: string, outcome = 'max') => ({ move, outcome, critical: false, manualDamage: 0, note: '' }) as any;
  const r1 = resolveTurn(b, { player: a('Growl', 'skip'), foe: a('Burn Up'), first: 'auto', remaining: {} });
  assert.deepEqual(r1.battle.foes[0].currentTypes, ['???']);
  assert.equal(repeatEffectOptions(r1.battle)['knownFailure:Burn Up'], true);
  const r2 = resolveTurn(r1.battle, { player: a('Growl', 'skip'), foe: a('Burn Up'), first: 'auto', remaining: {} });
  assert.match(r2.events.map((e) => e.text).join('\n'), /it fails: Arcanine isn't a Fire type/);
});

test('Natural Gift that has no effect keeps the berry (Custap Berry = Ghost vs a Normal type)', () => {
  const r = turn(battle(mon('Snorlax', ['Bulk Up']), mon('Donphan', ['Natural Gift'], { item: 'Custap Berry' })), act('Bulk Up'), act('Natural Gift'));
  assert.equal(r.battle.foes[0].item, 'Custap Berry');
  assert.match(texts(r), /Natural Gift · it doesn't affect Snorlax/);
});

test('Scale Shot raises the user’s Speed and lowers its Defense once after its last hit', () => {
  const r = turn(battle(mon('Snorlax', ['Bulk Up']), mon('Garchomp', ['Scale Shot'])), act('Bulk Up'), act('Scale Shot', { assume: { hits: 5 } } as Partial<TurnAction>));
  assert.deepEqual([r.battle.foes[0].boosts.spe, r.battle.foes[0].boosts.def], [1, -1]);
});

test('Feint hits a Pokémon behind Protect', () => {
  const r = turn(battle(mon('Snorlax', ['Protect']), mon('Machamp', ['Feint']), {}), act('Protect'), act('Feint'));
  assert.match(texts(r), /protection is lifted by Feint/);
  assert.ok(r.battle.team[0].hp < 100);
});
