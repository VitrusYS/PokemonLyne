// Live-import regression tests carried over from the V1 project (tests/run.cjs), limited to the
// modules V2 shares with V1. They protect the reader → app import against silent changes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const e = require('../src/engine.ts');
const live = require('../src/live.ts');
const ai = require('../src/aiPrediction.ts');
const turns = require('../src/turns.ts');
const aiSettings = { options: {}, excluded: [], acceptUnknown: false };

/** V1's default calculator position, kept here for the tests that start from it. */
function initialBattle(mode = 'rnb') {
  const available = e.names(mode, 'moves');
  const b = {
    mode, turn: 1, box: [],
    team: [
      e.makeMon('Swampert', mode, { moves: ['Surf', 'Ice Beam', 'Earthquake', 'Protect'], item: '', nature: 'Modest' }),
      e.makeMon('Gyarados', mode, { moves: ['Waterfall', 'Earthquake', 'Dragon Dance', 'Protect'], nature: 'Adamant' }),
      e.makeMon('Gengar', mode, { moves: ['Shadow Ball', 'Thunderbolt', 'Psychic', 'Protect'], nature: 'Timid' }),
    ],
    foes: [e.makeMon('Snorlax', mode, { moves: ['Body Slam', 'Earthquake', 'Rest', 'Crunch'], nature: 'Careful' })],
    active: 0, opponent: 0, weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
  };
  for (const m of [...b.team, ...b.foes]) m.moves = m.moves.map((move) => (available.includes(move) ? move : ''));
  return b;
}

function saveId(trainerId = 0x1234abcd) {
  const v = { version: 1, profile: 'runbun-68ec5b0c', trainerId, gender: 1, nameBytes: 'bebfbccfc1ffffff', playerName: 'DEBUG' };
  return { ...v, key: `rnb:v1:${v.profile}:${trainerId.toString(16).padStart(8, '0')}:1:${v.nameBytes}` };
}

function liveFixture() {
  const record = (species, slot, id) => {
    const mon = e.makeMon(species, 'rnb', { level: 12, moves: ['Tackle', '', '', ''] }),
      p = e.pokemon(mon, 'rnb');
    return {
      id,
      slot,
      speciesName: species,
      level: 12,
      hp: p.maxHP(),
      maxHP: p.maxHP(),
      heldItem: 1,
      itemName: 'Leftovers',
      abilityName: mon.ability,
      natureName: mon.nature,
      statusName: '',
      moveNames: mon.moves,
      pp: [20, 0, 0, 0],
      ivs: mon.ivs,
      evs: mon.evs,
      attack: p.rawStats.atk,
      defense: p.rawStats.def,
      speed: p.rawStats.spe,
      spAttack: p.rawStats.spa,
      spDefense: p.rawStats.spd,
    };
  };
  const party = [record('Chimchar', 1, 'own1'), record('Pikachu', 2, 'own2')],
    enemyParty = [record('Ekans', 1, 'foe1')];
  const active = (m, side, position) => ({
    ...structuredClone(m),
    side,
    position,
    boosts: { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, accuracy: 0, evasion: 0 },
  });
  return {
    schemaVersion: 1,
    kind: 'party',
    sessionId: 's1',
    sequence: 1,
    party,
    battle: {
      inBattle: true,
      phase: 'active',
      battlerCount: 2,
      enemyParty,
      battlers: [active(party[0], 'player', 0), active(enemyParty[0], 'enemy', 1)],
    },
  };
}

function pcFixture() {
  const s = liveFixture(),
    m = structuredClone(s.party[0]);
  for (const key of [
    'hp',
    'maxHP',
    'statusName',
    'attack',
    'defense',
    'speed',
    'spAttack',
    'spDefense',
  ])
    delete m[key];
  Object.assign(m, { id: 'boxed', slot: 30, experience: 1000, isEgg: false, nickname: 'Boxed' });
  s.profile = 'runbun-68ec5b0c';
  s.saveIdentity = saveId();
  s.storage = {
    status: 'complete',
    currentBox: 14,
    boxes: Array.from({ length: 14 }, (_, i) => ({
      index: i + 1,
      name: `Box ${i + 1}`,
      wallpaper: 0,
      pokemon: i === 13 ? [m] : [],
    })),
  };
  return s;
}

test('Live import overlays consumed items, zero HP/PP and boosts without changing source records', () => {
  const s = liveFixture(),
    a = s.battle.battlers[0];
  a.heldItem = 0;
  a.itemName = '';
  a.hp = 0;
  a.pp[0] = 0;
  a.boosts.atk = -1;
  a.statusName = 'brn';
  const original = JSON.stringify(s),
    result = live.importLiveSnapshot(s),
    m = result.battle.team[0];
  assert.equal(m.item, '');
  assert.equal(m.hp, 0);
  assert.equal(m.pp[0], 0);
  assert.equal(m.boosts.atk, -1);
  assert.equal(m.status, 'brn');
  assert.equal(result.warnings.length, 0);
  assert.equal(JSON.stringify(s), original);
  assert.equal(s.party[0].itemName, 'Leftovers');
  assert.equal(result.battle.team.length, 2);
});

test('Live import reads Substitute from the active battlers\' status2 bits onto each side', () => {
  const s = liveFixture();
  s.battle.battlers[1].volatileStatus = 1 << 24;
  s.battle.battlers[0].volatileStatus = 0;
  let b = live.importLiveSnapshot(s).battle;
  assert.equal(b.foeSide.isSubstitute, true);
  assert.equal(b.playerSide.isSubstitute, false);
  // Older feeds without status2 leave it unset.
  delete s.battle.battlers[1].volatileStatus;
  delete s.battle.battlers[0].volatileStatus;
  b = live.importLiveSnapshot(s).battle;
  assert.equal(b.foeSide.isSubstitute, undefined);
  // A switch-in never brings the old Substitute along.
  s.battle.battlers[0].volatileStatus = 1 << 24;
  b = live.importLiveSnapshot(s).battle;
  const { switchEntry } = require('../src/battleEffects.ts');
  assert.equal(switchEntry(b, 'player', 1).battle.playerSide.isSubstitute, false);
});

test('Live switching follows party identity; end/transition clears opponent and stages', () => {
  const s = liveFixture();
  s.battle.battlers[0] = { ...s.battle.battlers[0], ...s.party[1] };
  assert.equal(live.importLiveSnapshot(s).battle.active, 1);
  s.battle.phase = 'transition';
  s.battle.battlers = [];
  let r = live.importLiveSnapshot(s);
  assert.equal(r.enemy.length, 0);
  assert.equal(r.battle.emptyFoe, true);
  assert.equal(r.battle.team[0].boosts.atk, 0);
  s.battle.phase = 'outside';
  s.battle.inBattle = false;
  r = live.importLiveSnapshot(s);
  assert.equal(r.enemy.length, 0);
  assert.equal(r.battle.emptyFoe, true);
});

test('Live invalid names, identities, schemas and stats fail explicitly', () => {
  for (const mutate of [
    (s) => (s.schemaVersion = 2),
    (s) => (s.battle.battlers[0].id = 'wrong'),
    (s) => (s.party[1].speciesName = 'MissingMon'),
    (s) => (s.battle.battlers[0].pp = [2]),
    (s) => (s.battle.battlers[0].ivs.atk = 99),
  ]) {
    const s = liveFixture();
    mutate(s);
    assert.throws(() => live.importLiveSnapshot(s));
  }
  const s = liveFixture();
  s.battle.battlers[0].maxHP += 10;
  s.battle.battlers[0].types = ['Water'];
  s.battle.battlers[0].attack += 20;
  assert.equal(live.importLiveSnapshot(s).warnings.length, 0);
});

test('Live bridge addresses are limited to local HTTP origins', () => {
  assert.equal(live.bridgeAddress('http://127.0.0.1:55641'), 'http://127.0.0.1:55641');
  for (const address of [
    'https://example.com',
    'http://localhost:55641/v1/state',
    'http://user:pass@localhost',
    'http://127.0.0.1?token=test',
  ])
    assert.throws(() => live.bridgeAddress(address));
});

test('Live Encore restricts enemy choices and decoded effects survive import', () => {
  const s = liveFixture(),
    m = s.battle.battlers[1];
  m.confusionTurnsRemaining = 4;
  m.encoreTurnsRemaining = 2;
  m.encoreMoveName = m.moveNames[0];
  const b = live.importLiveSnapshot(s).battle;
  assert.equal(b.foes[b.opponent].encoreMove, m.moveNames[0]);
  assert.equal(b.foes[b.opponent].confusionTurnsRemaining, 4);
  b.foes[b.opponent].moves = ['Tackle', 'Leer'];
  b.foes[b.opponent].pp = [10, 10];
  b.foes[b.opponent].encoreMove = 'Tackle';
  const result = ai.predictEnemyMoves(b, { ...aiSettings, acceptUnknown: true });
  assert.equal(result.moves[0].probability, 1);
  assert.equal(result.moves[1].probability, 0);
  assert.equal(result.moves[1].unavailable, true);
  m.encoreMoveName = '';
  assert.throws(() => live.importLiveSnapshot(s), /volatile/);
});

test('Live import rejects contradictory type and raw flags', () => {
  const s = liveFixture();
  s.battle.type = 'wild';
  s.battle.typeFlags = 8;
  assert.throws(() => live.importLiveSnapshot(s), /contradictory/);
  s.battle.type = 'trainer';
  assert.equal(live.importLiveSnapshot(s).battle.liveInfo.battleType, 'trainer');
  s.battle.typeFlags = 0x80000008;
  assert.throws(() => live.importLiveSnapshot(s), /contradictory/);
});

test('Verified rain imports countdown without claiming other field effects', () => {
  const s = liveFixture();
  s.field = { weather: 'Rain', weatherTurnsRemaining: 3 };
  const b = live.importLiveSnapshot(s).battle;
  assert.equal(b.weather, 'Rain');
  assert.equal(b.effectTurns.weather, 3);
  assert.ok(!b.liveInfo.unknown.includes('weather'));
  assert.ok(b.liveInfo.unknown.includes('terrain'));
  s.field.weatherTurnsRemaining = 0;
  assert.throws(() => live.importLiveSnapshot(s), /weather/);
  s.field = null;
  assert.ok(live.importLiveSnapshot(s).battle.liveInfo.unknown.includes('weather'));
});

test('Ordinary live weather imports timers and ignores stale timers for permanent weather', () => {
  for (const weather of ['Rain', 'Sun', 'Sand', 'Hail']) {
    const s = liveFixture();
    s.field = { weather, weatherTurnsRemaining: 5 };
    const b = live.importLiveSnapshot(s).battle;
    assert.equal(b.weather, weather);
    assert.equal(b.effectTurns.weather, 5);
    assert.ok(!b.liveInfo.unknown.includes('weather'));
    s.field.weatherTurnsRemaining = null;
    const permanent = live.importLiveSnapshot(s).battle;
    assert.equal(permanent.weather, weather);
    assert.ok(permanent.effectTurns?.weather == null);
  }
});

test('Live screens and hazards reach damage calculations and preserve unknown old feeds', () => {
  const s = liveFixture();
  const side = () => ({
    isReflect: false,
    isLightScreen: false,
    isAuroraVeil: false,
    isTailwind: false,
    isSR: false,
    spikes: 0,
    turns: { isReflect: null, isLightScreen: null, isAuroraVeil: null, isTailwind: null },
  });
  s.field = { weather: '', weatherTurnsRemaining: null, sides: { player: side(), enemy: side() } };
  s.field.sides.enemy.isReflect = true;
  s.field.sides.enemy.turns.isReflect = 5;
  s.field.sides.player.spikes = 2;
  s.field.sides.player.isSR = true;
  const b = live.importLiveSnapshot(s).battle;
  assert.equal(b.foeSide.isReflect, true);
  assert.equal(b.effectTurns['foeSide.isReflect'], 5);
  assert.equal(b.playerSide.spikes, 2);
  assert.equal(b.playerSide.isSR, true);
  assert.ok(!b.liveInfo.unknown.includes('foeSide.isReflect'));
  assert.ok(b.liveInfo.unknown.includes('volatileEffects'));
  b.team[b.active].moves = ['Scratch'];
  const screened = e.damage(b, 'player', 'Scratch');
  const clear = structuredClone(b);
  clear.foeSide.isReflect = false;
  assert.ok(screened.max < e.damage(clear, 'player', 'Scratch').max);
  s.field.sides.enemy.isReflect = false;
  assert.throws(() => live.importLiveSnapshot(s), /duration/);
  delete s.field.sides;
  assert.ok(live.importLiveSnapshot(s).battle.liveInfo.unknown.includes('foeSide.isReflect'));
});

test('Live Toxic Spikes and Sticky Web import layers without double-applying entry effects', () => {
  const s = liveFixture();
  const side = () => ({
    isReflect: false,
    isLightScreen: false,
    isAuroraVeil: false,
    isTailwind: false,
    isSR: false,
    spikes: 0,
    turns: { isReflect: null, isLightScreen: null, isAuroraVeil: null, isTailwind: null },
  });
  s.field = {
    weather: null,
    weatherTurnsRemaining: null,
    sides: { player: side(), enemy: side() },
  };
  assert.ok(live.importLiveSnapshot(s).battle.liveInfo.unknown.includes('foeSide.toxicSpikes'));
  s.field.sides.enemy.toxicSpikes = 2;
  s.field.sides.enemy.isStickyWeb = true;
  const b = live.importLiveSnapshot(s).battle;
  assert.equal(b.foeSide.toxicSpikes, 2);
  assert.equal(b.foeSide.isStickyWeb, true);
  assert.ok(!b.liveInfo.unknown.includes('foeSide.toxicSpikes'));
  const oldBoosts = b.foes[b.opponent].boosts;
  assert.deepEqual(
    oldBoosts,
    live.importLiveSnapshot(liveFixture()).battle.foes[b.opponent].boosts,
  );
  s.field.sides.enemy.toxicSpikes = 3;
  assert.throws(() => live.importLiveSnapshot(s), /hazard/);
});

test('Live toxic and move restrictions survive import and restrict AI choices', () => {
  const s = liveFixture();
  const foe = s.battle.battlers[1];
  foe.statusName = 'tox';
  foe.toxicCounter = 3;
  foe.disableTurnsRemaining = 4;
  foe.disabledMoveName = foe.moveNames[0];
  foe.tauntTurnsRemaining = 3;
  foe.choiceMoveName = '';
  const b = live.importLiveSnapshot(s).battle;
  const m = b.foes[b.opponent];
  assert.equal(m.toxicCounter, 3);
  assert.equal(e.pokemon(m, 'rnb').toxicCounter, 4);
  assert.equal(e.moveRestriction(m, 'rnb', m.moves[0]), 'Disabled');
  const restrictionBattle = initialBattle('rnb');
  restrictionBattle.team = [e.makeMon('Chimchar', 'rnb', { moves: ['Ember', 'Scratch', '', ''] })];
  restrictionBattle.foes = [
    e.makeMon('Ekans', 'rnb', {
      moves: ['Tackle', 'Leer', 'Wrap', 'Toxic'],
      disableTurnsRemaining: 4,
      disabledMove: 'Tackle',
      tauntTurnsRemaining: 3,
    }),
  ];
  const predicted = ai.predictEnemyMoves(restrictionBattle, aiSettings);
  assert.equal(predicted.moves.find((m) => m.name === 'Tackle').probability, 0);
  assert.equal(predicted.moves.find((m) => m.name === 'Leer').probability, 0);
  assert.equal(predicted.moves.find((m) => m.name === 'Wrap').probability, 1);

  const testMon = e.makeMon('Ekans', 'rnb', {
    moves: ['Tackle', 'Leer', 'Wrap', 'Toxic'],
    tauntTurnsRemaining: 3,
  });
  assert.equal(e.moveRestriction(testMon, 'rnb', 'Leer'), 'Taunted');
  assert.equal(e.moveRestriction(testMon, 'rnb', 'Tackle'), undefined);
  testMon.item = 'Choice Scarf';
  testMon.choiceMove = 'Wrap';
  assert.equal(e.moveRestriction(testMon, 'rnb', 'Tackle'), 'Choice lock');
  testMon.item = '';
  assert.equal(e.moveRestriction(testMon, 'rnb', 'Tackle'), undefined);
  m.toxicCounter = 15;
  assert.equal(e.pokemon(m, 'rnb').toxicCounter, 15);
  m.ability = 'Poison Heal';
  assert.equal(e.pokemon(m, 'rnb').toxicCounter, 0);
  foe.toxicCounter = 16;
  assert.throws(() => live.importLiveSnapshot(s), /restriction/);
});

test('AI avoids duplicate live effects while retaining legal ineffective moves', () => {
  const cases = [
    ['Stealth Rock', (b) => (b.playerSide.isSR = true)],
    ['Spikes', (b) => (b.playerSide.spikes = 3)],
    ['Toxic Spikes', (b) => (b.playerSide.toxicSpikes = 2)],
    ['Sticky Web', (b) => (b.playerSide.isStickyWeb = true)],
    ['Reflect', (b) => (b.foeSide.isReflect = true)],
    ['Light Screen', (b) => (b.foeSide.isLightScreen = true)],
    ['Aurora Veil', (b) => (b.foeSide.isAuroraVeil = true)],
    ['Tailwind', (b) => (b.foeSide.isTailwind = true)],
    ['Taunt', (b) => (b.team[0].tauntTurnsRemaining = 2)],
    ['Encore', (b) => (b.team[0].encoreTurnsRemaining = 2)],
    ['Disable', (b) => (b.team[0].disableTurnsRemaining = 2)],
    ['Confuse Ray', (b) => (b.team[0].confusionTurnsRemaining = 2)],
    ['Leech Seed', (b) => (b.playerSide.isSeeded = true)],
    ['Substitute', (b) => (b.foeSide.isSubstitute = true)],
    ['Hypnosis', (b) => (b.team[0].status = 'par')],
    ['Toxic', (b) => (b.team[0].status = 'par')],
  ];
  for (const [move, apply] of cases) {
    const b = initialBattle('rnb');
    b.team = [e.makeMon('Chimchar', 'rnb', { level: 30, moves: ['Ember', 'Scratch', '', ''] })];
    b.foes = [e.makeMon('Ekans', 'rnb', { level: 30, moves: [move, 'Tackle', '', ''] })];
    apply(b);
    const result = ai.predictEnemyMoves(b, aiSettings);
    const repeated = result.moves.find((m) => m.name === move);
    assert.equal(repeated.probability, 0, move);
    assert.equal(repeated.unavailable, false, move + ' remains legally selectable');
  }
});

test('Known live Seed reaches residual and repeat AI checks while older feeds retain Unknown', () => {
  const f = liveFixture();
  f.field = { weather: '', weatherTurnsRemaining: null, sides: { player: {}, enemy: {} } };
  for (const side of Object.values(f.field.sides))
    Object.assign(side, {
      isReflect: false,
      isLightScreen: false,
      isAuroraVeil: false,
      isTailwind: false,
      isSR: false,
      spikes: 0,
      isSeeded: false,
      turns: { isReflect: null, isLightScreen: null, isAuroraVeil: null, isTailwind: null },
    });
  f.field.sides.player.isSeeded = true;
  const b = live.importLiveSnapshot(f).battle;
  assert.equal(b.playerSide.isSeeded, true);
  assert.ok(!b.liveInfo.unknown.includes('playerSide.isSeeded'));
  assert.ok(
    require('../src/battleEffects.ts')
      .residualDamage(b, 'player')
      .sources.some((s) => s.name === 'Leech Seed'),
  );
  delete f.field.sides.player.isSeeded;
  assert.ok(live.importLiveSnapshot(f).battle.liveInfo.unknown.includes('playerSide.isSeeded'));
});

test('Live terrain and Trick Room import with independent timers; malformed and missing fields stay honest', () => {
  const f = liveFixture();
  f.field = {
    weather: 'Rain',
    weatherTurnsRemaining: 3,
    terrain: 'Grassy',
    terrainTurnsRemaining: 4,
    trickRoom: true,
    trickRoomTurnsRemaining: 2,
  };
  const b = live.importLiveSnapshot(f).battle;
  assert.equal(b.terrain, 'Grassy');
  assert.equal(b.trickRoom, true);
  assert.deepEqual(b.effectTurns, { weather: 3, terrain: 4, trickRoom: 2 });
  assert.ok(!b.liveInfo.unknown.includes('terrain'));
  assert.ok(!b.liveInfo.unknown.includes('trickRoom'));
  f.field.terrain = '';
  assert.throws(() => live.importLiveSnapshot(f), /terrain/);
  f.field.terrainTurnsRemaining = null;
  f.field.trickRoom = false;
  assert.throws(() => live.importLiveSnapshot(f), /Trick Room/);
  f.field.trickRoomTurnsRemaining = null;
  const absent = live.importLiveSnapshot(f).battle;
  assert.equal(absent.terrain, '');
  assert.equal(absent.trickRoom, false);
  delete f.field.terrain;
  delete f.field.trickRoom;
  assert.ok(live.importLiveSnapshot(f).battle.liveInfo.unknown.includes('terrain'));
});

test('Live conversion carries persistent identity and accepts legacy feeds without it', () => {
  const s = liveFixture();
  assert.equal(live.importLiveSnapshot(s).saveIdentity, undefined);
  s.profile = 'runbun-68ec5b0c';
  s.saveIdentity = saveId();
  assert.deepEqual(live.importLiveSnapshot(s).saveIdentity, saveId());
  s.saveIdentity.key = 'bad';
  assert.throws(() => live.importLiveSnapshot(s), /persistent save/);
});

test('Live PC import keeps physical slots, prepared stats and owned identity across party transfers', () => {
  const s = pcFixture(),
    b = live.importLiveSnapshot(s).battle,
    m = b.box[0];
  assert.deepEqual(m.pcSlot, { box: 14, slot: 30 });
  assert.equal(m.hp, 100);
  assert.equal(m.status, '');
  assert.equal(m.battleStats, undefined);
  assert.equal(m.nickname, 'Boxed');
  assert.equal(b.pc.boxes.length, 14);
  assert.deepEqual(m.pcSlot, { box: 14, slot: 30 });
  const transferred = structuredClone(s);
  transferred.storage.boxes[13].pokemon = [];
  transferred.party[1] = { ...transferred.party[1], ...s.storage.boxes[13].pokemon[0], slot: 2 };
  assert.equal(live.importLiveSnapshot(transferred).battle.team[1].id, m.id);
  assert.ok(e.pokemon(m, 'rnb').maxHP() > 1);
});



test('Ending import is separate from live enemies and rejects malformed or active-phase evidence', () => {
  const f = pcFixture();
  const ended = {
    type: 'trainer',
    playerParty: e.clone(f.party),
    enemyParty: e.clone(f.battle.enemyParty),
  };
  ended.enemyParty.forEach((m) => (m.hp = 0));
  Object.assign(f.battle, {
    phase: 'outside',
    inBattle: false,
    type: 'unknown',
    typeFlags: 0,
    battlers: [],
    enemyParty: [],
    endedBattle: ended,
  });
  f.field = null;
  const b = live.importLiveSnapshot(f).battle;
  assert(b.emptyFoe);
  assert.equal(b.liveInfo.ending.foes[0].hp, 0);
  f.battle.endedBattle.enemyParty = [];
  assert.throws(() => live.importLiveSnapshot(f), /ended battle/);
  const active = pcFixture();
  active.battle.endedBattle = ended;
  assert.throws(() => live.importLiveSnapshot(active), /ended battle/);
});



test('A reader update whose foe lost more HP than any normal Tackle is recorded as an estimated crit', () => {
  const { recordBattle } = require('../src/runEvents.ts');
  const { looksLikeCrit } = require('../src/critEstimate.ts');
  const { emptyRun } = require('../src/workspace.ts');
  const base = liveFixture();
  const maxFoe = base.battle.enemyParty[0].maxHP, maxOwn = base.party[0].maxHP;
  const turn = (counter, foeHp, ownHp) => {
    const s = liveFixture();
    s.battle.turnCounter = counter;
    for (const r of [s.party[0], s.battle.battlers[0]]) Object.assign(r, { hp: ownHp, previousMoveName: counter ? 'Tackle' : null });
    for (const r of [s.battle.enemyParty[0], s.battle.battlers[1]]) Object.assign(r, { hp: foeHp, previousMoveName: counter ? 'Tackle' : null });
    return live.importLiveSnapshot(s).battle;
  };
  const first = turn(0, maxFoe, maxOwn);
  const normal = e.damage(first, 'player', 'Tackle'), crit = e.damage(first, 'player', 'Tackle', true);
  assert.ok(normal.max + crit.max < maxFoe, 'fixture leaves room for two hits');
  assert.ok(crit.max > normal.max + 1, 'a high crit roll is clearly above the normal range');
  const ctx = { isCrit: looksLikeCrit };
  // Turn 1: a normal hit each way. Turn 2: our Tackle lands a crit-sized hit.
  let run = recordBattle(emptyRun(), first, ctx, 1);
  run = recordBattle(run, turn(1, maxFoe - normal.max, maxOwn - 1), ctx, 2);
  assert.equal(run.monStats['live-owned-own1'].critsLanded, undefined);
  run = recordBattle(run, turn(2, maxFoe - normal.max - crit.max, maxOwn - 2), ctx, 3);
  assert.equal(run.monStats['live-owned-own1'].critsLanded, 1);
  assert.equal(run.monStats['live-owned-own1'].critsTaken, undefined);
});

test('Live double battles keep both actives; the partners are listed for the Live page', () => {
  const s = liveFixture(),
    own2 = s.party[1],
    foe2 = { ...structuredClone(s.battle.enemyParty[0]), id: 'foe2', slot: 2, speciesName: 'Zigzagoon' };
  s.battle.enemyParty.push(foe2);
  const boosts = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, accuracy: 0, evasion: 0 };
  s.battle.battlerCount = 4;
  s.battle.battlers.push(
    { ...structuredClone(own2), side: 'player', position: 2, boosts },
    { ...structuredClone(foe2), side: 'enemy', position: 3, boosts },
  );
  const r = live.importLiveSnapshot(s);
  assert.equal(r.battle.doubles, true);
  assert.equal(r.battle.active, 0);
  assert.equal(r.battle.opponent, 0);
  assert.deepEqual(r.battle.liveInfo.partners, { player: 1, foe: 1 });
  // Singles have no partners.
  assert.equal(live.importLiveSnapshot(liveFixture()).battle.liveInfo.partners, undefined);
});
