import test from 'node:test';
import assert from 'node:assert/strict';
import { damage, makeMon, pokemon, type Battle } from '../src/engine';
import { automaticAIOptions, predictEnemyMoves, repeatEffectOptions } from '../src/aiPrediction';
import { importLiveSnapshot } from '../src/live';

const settings = { options: {}, excluded: [] as number[], acceptUnknown: false };
const battle = (): Battle => ({
  mode: 'rnb',
  turn: 1,
  team: [
    makeMon('Grotle', 'rnb', { level: 19, moves: ['Razor Leaf', 'Bite', '', ''] }),
    makeMon('Mudkip', 'rnb', { level: 15, moves: ['Water Gun', '', '', ''] }),
  ],
  foes: [
    makeMon('Kubfu', 'rnb', { level: 20, moves: ['Brick Break', 'Leer', 'Sucker Punch', 'Protect'] }),
    makeMon('Zigzagoon', 'rnb', { level: 18, moves: ['Tackle', '', '', ''] }),
  ],
  active: 0,
  opponent: 0,
  weather: '',
  terrain: '',
  doubles: false,
  trickRoom: false,
  gravity: false,
  playerSide: {},
  foeSide: {},
});
const total = (moves: { probability: number }[]) => moves.reduce((a, m) => a + m.probability, 0);

test('AI odds form a complete distribution over the enemy moves', () => {
  const result = predictEnemyMoves(battle(), settings);
  assert.equal(result.moves.length, 4);
  assert.ok(Math.abs(total(result.moves) - 1) < 1e-6);
  assert.ok(result.moves.every((m) => m.probability >= 0 && m.probability <= 1));
});

test('moves without PP or excluded by the player get no share; the rest still add up to 1', () => {
  const b = battle();
  b.foes[0].pp = [0, 10, 10, 10];
  const result = predictEnemyMoves(b, { ...settings, excluded: [3] });
  const bySlot = Object.fromEntries(result.moves.map((m) => [m.slot, m]));
  assert.equal(bySlot[0].unavailable, true);
  assert.equal(bySlot[0].probability, 0);
  assert.equal(bySlot[3].unavailable, true);
  assert.equal(bySlot[3].probability, 0);
  assert.ok(Math.abs(total(result.moves) - 1) < 1e-6);
});

test('AI odds refuse positions they cannot estimate', () => {
  const wild = battle();
  wild.liveInfo = { session: 's', sequence: 1, phase: 'active', unknown: [], warnings: [], battleType: 'wild' };
  assert.throws(() => predictEnemyMoves(wild, settings), /wild/);
  const doubles = { ...battle(), doubles: true };
  assert.throws(() => predictEnemyMoves(doubles, settings), /doubles/);
  const fainted = battle();
  fainted.foes[0].hp = 0;
  assert.throws(() => predictEnemyMoves(fainted, settings), /living/);
  const dupes = battle();
  dupes.foes[0].moves = ['Leer', 'Leer', '', ''];
  assert.throws(() => predictEnemyMoves(dupes, settings), /Duplicate/);
  const unknown = battle();
  unknown.liveInfo = { session: 's', sequence: 1, phase: 'active', unknown: ['weather'], warnings: [], battleType: 'trainer' };
  assert.throws(() => predictEnemyMoves(unknown, settings), /assumptions/);
  assert.doesNotThrow(() => predictEnemyMoves(unknown, { ...settings, acceptUnknown: true }));
});

test('roster counts and first-turn history feed the AI options', () => {
  const b = battle();
  b.team[0].firstTurn = true;
  b.foes[0].previousMove = 'Protect';
  let options = automaticAIOptions(b);
  assert.equal(options.playerFirstTurnOutAiOpt, true);
  assert.equal(options.protectLastAiOpt, true);
  assert.equal(options.suckerPunchAiOpt, false);
  assert.equal(options.lastMonAiOpt, false);
  b.foes[1].hp = 0;
  b.team[1].hp = 0;
  options = automaticAIOptions(b);
  assert.equal(options.lastMonAiOpt, true);
  assert.equal(options.playerLastMonAiOpt, true);
});

test('confusion and infatuation of your Pokémon set the charmed-or-confused option, also from raw status2 bits', () => {
  const b = battle();
  assert.equal(automaticAIOptions(b).playerCharmedOrConfusedAiOpt, undefined);
  b.team[0].confusionTurnsRemaining = 2;
  assert.equal(automaticAIOptions(b).playerCharmedOrConfusedAiOpt, true);
  delete b.team[0].confusionTurnsRemaining;
  b.team[0].volatileStatus = 0x3; // older feeds: confusion counter in the low bits
  assert.equal(automaticAIOptions(b).playerCharmedOrConfusedAiOpt, true);
  assert.ok(repeatEffectOptions(b)['knownFailure:Confuse Ray']);
  b.team[0].volatileStatus = 0x10000; // infatuated with the enemy in battler slot 0
  assert.equal(automaticAIOptions(b).playerCharmedOrConfusedAiOpt, true);
  assert.equal(repeatEffectOptions(b)['knownFailure:Confuse Ray'], undefined);
});

test('a status on your Pokémon makes the enemy status moves known failures', () => {
  const b = battle();
  assert.deepEqual(repeatEffectOptions(b), {});
  b.team[0].status = 'par';
  const failed = repeatEffectOptions(b);
  assert.ok(failed['knownFailure:Thunder Wave'] && failed['knownFailure:Spore']);
});

// Live snapshot problems that don't touch the matchup must not hide damage or AI odds.
function liveRecord(species: string, slot: number, id: string) {
  const mon = makeMon(species, 'rnb', { level: 12, moves: ['Tackle', '', '', ''] }),
    p = pokemon(mon, 'rnb');
  return {
    id, slot, speciesName: species, level: 12, hp: p.maxHP(), maxHP: p.maxHP(), heldItem: 0, itemName: '',
    abilityName: mon.ability, natureName: mon.nature, statusName: '', moveNames: mon.moves, pp: [20, 0, 0, 0],
    ivs: mon.ivs, evs: mon.evs, attack: p.rawStats.atk, defense: p.rawStats.def, speed: p.rawStats.spe,
    spAttack: p.rawStats.spa, spDefense: p.rawStats.spd,
  };
}
const boosts = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, accuracy: 0, evasion: 0 };
function liveSnapshot(storage?: any) {
  const party = [liveRecord('Chimchar', 1, 'own1'), liveRecord('Pikachu', 2, 'own2')],
    enemyParty = [liveRecord('Zigzagoon', 1, 'foe1')];
  return {
    schemaVersion: 1, kind: 'party', sessionId: 's1', sequence: 1, party,
    ...(storage ? { storage } : {}),
    battle: {
      inBattle: true, phase: 'active', type: 'trainer', typeFlags: 8, battlerCount: 2, enemyParty,
      battlers: [{ ...party[0], side: 'player', position: 0, boosts }, { ...enemyParty[0], side: 'enemy', position: 1, boosts }],
    },
  };
}
function brokenBoxStorage() {
  const boxed = { ...liveRecord('Mudkip', 1, 'boxed'), experience: 500, isEgg: false, nickname: 'Box', heldItem: 5, itemName: 'Not A Real Item' };
  for (const key of ['hp', 'maxHP', 'statusName', 'attack', 'defense', 'speed', 'spAttack', 'spDefense']) delete (boxed as any)[key];
  return {
    status: 'complete', currentBox: 1,
    boxes: Array.from({ length: 14 }, (_, i) => ({ index: i + 1, name: `Box ${i + 1}`, wallpaper: 0, pokemon: i === 0 ? [boxed] : [] })),
  };
}

test('an unreadable boxed Pokémon leaves the PC unavailable but keeps live damage and AI odds', () => {
  const state = importLiveSnapshot(liveSnapshot(brokenBoxStorage()));
  assert.equal(state.battle.pc?.status, 'unavailable');
  assert.deepEqual(state.battle.box, []);
  assert.ok(state.warnings.some((w) => w.startsWith('PC data unavailable')));
  assert.deepEqual(state.battle.liveInfo?.warnings, []);
  const hit = damage(state.battle, 'player', 'Tackle');
  assert.notEqual(hit.category, 'Manual');
  assert.ok(hit.max > 0);
  const odds = predictEnemyMoves(state.battle, { ...settings, acceptUnknown: true });
  assert.ok(Math.abs(total(odds.moves) - 1) < 1e-6);
});

test('double battles show damage for the shown pair; AI odds stay off', () => {
  const snapshot: any = liveSnapshot();
  const foe2 = { ...liveRecord('Wurmple', 2, 'foe2') };
  snapshot.battle.enemyParty.push(foe2);
  snapshot.battle.battlerCount = 4;
  snapshot.battle.battlers.push(
    { ...snapshot.party[1], side: 'player', position: 2, boosts },
    { ...foe2, side: 'enemy', position: 3, boosts },
  );
  const state = importLiveSnapshot(snapshot);
  assert.equal(state.battle.doubles, true);
  assert.ok(state.warnings.some((w) => w.startsWith('Double battles')));
  assert.deepEqual(state.battle.liveInfo?.warnings, []);
  assert.ok(damage(state.battle, 'player', 'Tackle').max > 0);
  assert.throws(() => predictEnemyMoves(state.battle, { ...settings, acceptUnknown: true }), /doubles/);
});

test('enemy AI odds count calling and copying moves that would fail as failing', () => {
  const b = battle();
  b.foes[0] = makeMon('Pidgeotto', 'rnb', { level: 20, moves: ['Mirror Move', 'Copycat', 'Assist', 'Transform'] });
  b.foes[1] = makeMon('Zigzagoon', 'rnb', { level: 18, moves: ['Protect', '', '', ''] });
  let failed = repeatEffectOptions(b);
  assert.ok(failed['knownFailure:Mirror Move'] && failed['knownFailure:Copycat'] && failed['knownFailure:Assist']);
  assert.equal(failed['knownFailure:Transform'], undefined);
  b.team[0].previousMove = 'Razor Leaf';
  b.foes[0].transformed = { species: 'Grotle', moves: ['Mirror Move'] };
  b.foes[0].imprisoning = true;
  failed = repeatEffectOptions(b);
  assert.equal(failed['knownFailure:Mirror Move'], undefined);
  assert.equal(failed['knownFailure:Copycat'], undefined);
  assert.ok(failed['knownFailure:Transform'] && failed['knownFailure:Imprison']);
});

test('an enemy holding an Assault Vest gets no odds for its status moves', () => {
  const b = battle();
  b.foes[0].item = 'Assault Vest';
  const bySlot = Object.fromEntries(predictEnemyMoves(b, settings).moves.map((m) => [m.slot, m]));
  assert.equal(bySlot[1].unavailable, true);
  assert.equal(bySlot[3].unavailable, true);
  assert.equal(bySlot[1].probability + bySlot[3].probability, 0);
});

test('a choice-locked enemy only uses its locked move', () => {
  const b = battle();
  Object.assign(b.foes[0], { item: 'Choice Band', choiceMove: 'Brick Break' });
  const result = predictEnemyMoves(b, settings);
  assert.equal(result.moves.find((m) => m.slot === 0)!.probability, 1);
});
