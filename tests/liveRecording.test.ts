// Whole-pipeline checks: raw reader snapshots → importLiveSnapshot → applyObservations, the same
// path the Live page takes. Each test plays a short piece of a run and checks what was recorded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importLiveSnapshot } from '../src/live';
import { applyObservations, lineKeyFor, type LiveLine } from '../src/liveRecording';
import { makeMon, pokemon } from '../src/engine';
import { isDupe } from '../src/dupes';
import { confirmReset, currentAttempt, initialWorkspace, type Workspace } from '../src/workspace';

const stats = (n: number) => ({ hp: n, atk: n, def: n, spa: n, spd: n, spe: n });
const ABILITY: Record<string, string> = {
  Treecko: 'Overgrow', Starly: 'Keen Eye', Surskit: 'Swift Swim', Lillipup: 'Vital Spirit',
  Poochyena: 'Rattled', Rookidee: 'Unnerve', Pidgey: 'Keen Eye',
};
const MOVES: Record<string, string[]> = {
  Treecko: ['Pound', 'Leer', '', ''], Starly: ['Tackle', 'Growl', '', ''], Surskit: ['Bubble', 'Quick Attack', '', ''],
  Lillipup: ['Tackle', 'Bite', 'Sand Attack', ''], Poochyena: ['Bite', 'Quick Attack', 'Sand Attack', ''],
  Rookidee: ['Wing Attack', 'Sand Attack', 'Swagger', ''], Pidgey: ['Tackle', 'Sand Attack', '', ''],
};

/** One reader record. `hp` is a fraction of max HP; stats match the calculator so nothing warns. */
function rec(species: string, level: number, id: string, slot: number, hp = 1, extra: any = {}) {
  const set = makeMon(species, 'rnb', { level, nature: 'Hardy', ability: ABILITY[species], ivs: stats(31) as any, evs: stats(0) as any });
  const p = pokemon(set, 'rnb');
  const maxHP = p.maxHP();
  const moveNames = MOVES[species];
  return {
    id, slot, speciesName: species, level, hp: Math.round(maxHP * hp), maxHP,
    attack: p.rawStats.atk, defense: p.rawStats.def, speed: p.rawStats.spe, spAttack: p.rawStats.spa, spDefense: p.rawStats.spd,
    heldItem: 0, itemName: '', abilityName: ABILITY[species], natureName: 'Hardy', statusName: '',
    moveNames, pp: moveNames.map((m) => (m ? 20 : 0)), ivs: stats(31), evs: stats(0), ...extra,
  };
}
const boxed = (r: any, slot: number) => {
  const { hp, maxHP, statusName, attack, defense, speed, spAttack, spDefense, ...rest } = r;
  return { ...rest, slot, experience: 100, isEgg: false, nickname: r.nickname ?? '' };
};
const storage = (box: any[] = []) => ({
  status: 'complete',
  currentBox: 1,
  boxes: Array.from({ length: 14 }, (_, i) => ({ index: i + 1, name: 'BOX ' + (i + 1), wallpaper: 0, pokemon: i ? [] : box.map((r, n) => boxed(r, n + 1)) })),
});
const identity = {
  version: 1, profile: 'runbun-test', trainerId: 12345, gender: 0, nameBytes: 'bbccddffffffffff', playerName: 'MAY',
  key: 'rnb:v1:runbun-test:00003039:0:bbccddffffffffff',
};
const place = (areaName: string) => ({ mapGroup: 0, mapNumber: 1, areaId: 1, areaName });

/** A small game: builds reader snapshots with rising sequence numbers and feeds them in. */
function game(ws: Workspace = initialWorkspace(1000)) {
  let sequence = 0, clock = 1000;
  let line: LiveLine = { attemptId: null, nodes: [] };
  const g = {
    ws,
    get line() { return line; },
    feed(...snapshots: any[]) {
      const observations = snapshots.map((s) => importLiveSnapshot({ schemaVersion: 1, kind: 'party', sessionId: 's1', profile: 'runbun-test', saveIdentity: identity, capturedAt: clock, ...s, sequence: ++sequence }));
      const result = applyObservations(g.ws, observations, line, { playerName: 'MAY', now: () => (clock += 1000) });
      g.ws = result.ws;
      line = result.line;
      return g;
    },
    outside(area: string, party: any[], box: any[] = [], endedBattle?: any) {
      return g.feed({ location: place(area), party, storage: storage(box), battle: { inBattle: false, phase: 'outside', battlers: [], ...(endedBattle ? { endedBattle } : {}) } });
    },
    active(area: string, type: 'wild' | 'trainer', party: any[], enemy: any[], turn = 0, box: any[] = [], mine = 0, theirs = 0) {
      const battlers = [
        { ...party[mine], side: 'player', position: 0 },
        { ...enemy[theirs], side: 'enemy', position: 1 },
      ];
      return g.feed({
        location: place(area), party, storage: storage(box),
        battle: { inBattle: true, phase: 'active', type, battlerCount: 2, battlers, enemyParty: enemy, turnCounter: turn, readiness: 'action' },
      });
    },
    get run() { return currentAttempt(g.ws).run; },
  };
  return g;
}

const treecko = (hp = 1) => rec('Treecko', 6, 'p1', 1, hp, { nickname: 'Leafy' });

test('new game binds the empty attempt and remembers the starter', () => {
  const g = game().outside('Littleroot Town', [treecko()]);
  const attempt = currentAttempt(g.ws);
  assert.equal(attempt.saveKey, identity.key);
  assert.equal(attempt.playerName, 'MAY');
  assert.equal(g.run.starter, 'Treecko');
  assert.equal(g.run.visited.littleroottown, true);
});

test('fleeing from an unclaimed family uses the area as Failed without claiming the family', () => {
  const wild = rec('Lillipup', 3, 'w1', 1);
  const g = game().outside('Route 101', [treecko()])
    .active('Route 101', 'wild', [treecko()], [wild])
    .active('Route 101', 'wild', [treecko()], [wild], 1)
    .outside('Route 101', [treecko()], [], { type: 'wild', playerParty: [treecko()], enemyParty: [wild] });
  const claim = g.run.claims.route101;
  assert.equal(claim?.outcome, 'Failed');
  assert.equal(claim?.species, 'Lillipup');
  assert.equal(claim?.reason, 'Ended without a catch');
  assert.equal(g.run.currentFight, undefined);
  // The watched battle's turns were saved as a recorded fight.
  assert.equal(Object.keys(g.run.recorded).length, 1);
  assert.equal(g.line.nodes.length, 0);
});

test('a catch claims the area; a later dupe of that family does not use the next area', () => {
  const surskit = rec('Surskit', 4, 'w1', 1);
  const caught = rec('Surskit', 4, 'w1', 2);
  let g = game().outside('Petalburg City', [treecko()])
    .active('Petalburg City', 'wild', [treecko()], [surskit])
    .outside('Petalburg City', [treecko(), caught], [], { type: 'wild', playerParty: [treecko()], enemyParty: [surskit] });
  assert.equal(g.run.claims.petalburgcity?.outcome, 'Caught');
  assert.equal(g.run.claims.petalburgcity?.species, 'Surskit');

  // Route 102: a second Surskit is a dupe. Fleeing leaves the area free.
  const dupe = rec('Surskit', 4, 'w2', 1);
  g = g.outside('Route 102', [treecko(), caught])
    .active('Route 102', 'wild', [treecko(), caught], [dupe])
    .outside('Route 102', [treecko(), caught], [], { type: 'wild', playerParty: [treecko(), caught], enemyParty: [dupe] });
  assert.equal(g.run.claims.route102, undefined);

  // The next eligible Pokémon there is caught and sent to the PC.
  const starly = rec('Starly', 4, 'w3', 1);
  g = g.active('Route 102', 'wild', [treecko(), caught], [starly])
    .outside('Route 102', [treecko(), caught], [rec('Starly', 4, 'w3', 1)], { type: 'wild', playerParty: [treecko(), caught], enemyParty: [starly] });
  assert.equal(g.run.claims.route102?.outcome, 'Caught');
  assert.equal(g.run.claims.route102?.species, 'Starly');
  assert.equal(g.run.box.length, 1);
});

test('a catch that reaches the PC one update after the battle exit replaces the automatic Failed', () => {
  const starly = rec('Starly', 4, 'w3', 1);
  const g = game().outside('Route 102', [treecko()])
    .active('Route 102', 'wild', [treecko()], [starly])
    .outside('Route 102', [treecko()], [], { type: 'wild', playerParty: [treecko()], enemyParty: [starly] });
  assert.equal(g.run.claims.route102?.outcome, 'Failed');
  g.outside('Route 102', [treecko()], [rec('Starly', 4, 'w3', 1)]);
  assert.equal(g.run.claims.route102?.outcome, 'Caught');
  assert.equal(g.run.events?.filter((e) => e.kind === 'encounter').map((e: any) => e.outcome).join(), 'Caught');
});

test('a trainer fight with a death: win, next trainer, killer and the turn line', () => {
  const calvin = [rec('Poochyena', 5, 'e1', 1), rec('Lillipup', 6, 'e2', 2), rec('Rookidee', 6, 'e3', 3)];
  const starly = rec('Starly', 7, 'p2', 2, 1, { nickname: 'Pip' });
  const party = (t: number, s: number) => [treecko(t), { ...starly, hp: Math.round(starly.maxHP * s) }];
  const foes = (a: number, b: number, c: number) =>
    calvin.map((m, i) => ({ ...m, hp: Math.round(m.maxHP * [a, b, c][i]) }));
  let g = game().outside('Route 102', party(1, 1));
  g = g.active('Route 102', 'trainer', party(1, 1), foes(1, 1, 1), 0, [], 1)
    .active('Route 102', 'trainer', party(1, 0.3), foes(0.5, 1, 1), 1, [], 1);
  assert.equal(lineKeyFor(g.line.nodes[0].battle), 'brawly:route102:youngstercalvin');
  // Poochyena knocks Pip out with Bite.
  const poochBit = foes(0.5, 1, 1).map((m, i) => (i === 0 ? { ...m, previousMoveName: 'Bite' } : m));
  g = g.feed({
    location: place('Route 102'), party: party(1, 0), storage: storage(),
    battle: {
      inBattle: true, phase: 'active', type: 'trainer', battlerCount: 2, turnCounter: 2, readiness: 'party', enemyParty: poochBit,
      battlers: [{ ...party(1, 0)[1], side: 'player', position: 0 }, { ...poochBit[0], side: 'enemy', position: 1 }],
    },
  });
  const death = g.run.deaths?.['live-owned-p2'];
  assert.equal(death?.species, 'Starly');
  assert.equal(death?.killer?.species, 'Poochyena');
  assert.equal(death?.killer?.move, 'Bite');
  assert.equal(death?.killer?.trainerName, 'Youngster Calvin');
  // Leafy finishes the fight.
  g = g.active('Route 102', 'trainer', party(0.8, 0), foes(0, 0, 0.2), 5, [], 0, 2)
    .outside('Route 102', party(0.8, 0), [], { type: 'trainer', playerParty: party(0.8, 0), enemyParty: foes(0, 0, 0) });
  assert.ok(g.run.wins['brawly:route102:youngstercalvin']);
  assert.ok(g.run.cursor >= 1);
  const fight = g.run.events?.find((e) => e.kind === 'fight') as any;
  assert.equal(fight?.result, 'won');
  assert.equal(fight?.deaths, 1);
  const recorded = Object.values(g.run.recorded)[0] as any[];
  assert.ok(recorded.length >= 3);
  // Route 102 was visited but its encounter is untouched by a trainer fight.
  assert.equal(g.run.claims.route102, undefined);
  // Healing at a Pokémon Center does not bring Pip back.
  g = g.outside('Petalburg City', party(1, 1));
  assert.equal(g.run.party.find((m) => m.id === 'live-owned-p2')?.dead, true);
});

test('losing a watched trainer fight freezes the attempt', () => {
  const calvin = [rec('Poochyena', 5, 'e1', 1), rec('Lillipup', 6, 'e2', 2), rec('Rookidee', 6, 'e3', 3)];
  const g = game().outside('Route 102', [treecko()])
    .active('Route 102', 'trainer', [treecko()], calvin)
    .outside('Route 102', [treecko()], [], { type: 'trainer', playerParty: [treecko(0)], enemyParty: calvin });
  assert.equal(currentAttempt(g.ws).status, 'wiped');
  assert.equal(currentAttempt(g.ws).run.deaths?.['live-owned-p1']?.species, 'Treecko');
});

test('a reset asks first; confirming starts attempt 2 on the same game', () => {
  const starly = rec('Starly', 7, 'p2', 2);
  let g = game().outside('Route 102', [treecko(), starly]);
  g = g.outside('Littleroot Town', [rec('Treecko', 5, 'n1', 1)]);
  assert.equal(g.ws.prompt?.kind, 'reset');
  // Nothing is recorded while the question waits.
  assert.equal(g.run.party.length, 2);
  g.ws = confirmReset(g.ws, 9000);
  const attempt = currentAttempt(g.ws);
  assert.equal(attempt.number, 2);
  assert.equal(attempt.saveKey, identity.key);
  g = g.outside('Littleroot Town', [rec('Treecko', 5, 'n1', 1)]);
  assert.equal(g.run.starter, 'Treecko');
  assert.equal(g.run.party.length, 1);
});

test('a wild battle where your Pokémon dies and the foe faints: death by the wild Pokémon, area Failed (Fainted)', () => {
  const starly = rec('Starly', 7, 'p2', 2, 1, { nickname: 'Pip' });
  const wild = (hp: number, extra: any = {}) => rec('Pidgey', 5, 'w1', 1, hp, extra);
  let g = game().outside('Route 102', [treecko(), starly])
    .active('Route 102', 'wild', [treecko(), starly], [wild(1)], 0, [], 1)
    .active('Route 102', 'wild', [treecko(), { ...starly, hp: 0 }], [wild(0.6, { previousMoveName: 'Tackle' })], 1, [], 1)
    .active('Route 102', 'wild', [treecko(), { ...starly, hp: 0 }], [wild(0)], 2)
    .outside('Route 102', [treecko(), { ...starly, hp: 0 }], [], { type: 'wild', playerParty: [treecko(), { ...starly, hp: 0 }], enemyParty: [wild(0)] });
  const death = g.run.deaths?.['live-owned-p2'];
  assert.equal(death?.killer?.species, 'Pidgey');
  assert.equal(death?.killer?.move, 'Tackle');
  assert.equal(death?.areaKey, 'route102');
  assert.equal(g.run.claims.route102?.outcome, 'Failed');
  assert.equal(g.run.claims.route102?.reason, 'Fainted');
  assert.equal(currentAttempt(g.ws).status, 'active');
});

test('catching a duplicate family leaves the area free and tags the catch Illegal', () => {
  const surskit = rec('Surskit', 5, 'p2', 2);
  const dupe = rec('Surskit', 4, 'w1', 1);
  const g = game().outside('Route 102', [treecko(), surskit])
    .active('Route 102', 'wild', [treecko(), surskit], [dupe])
    .outside('Route 102', [treecko(), surskit, rec('Surskit', 4, 'w1', 3)], [], { type: 'wild', playerParty: [treecko(), surskit], enemyParty: [dupe] });
  assert.equal(g.run.claims.route102, undefined);
  assert.equal(g.run.illegal?.['live-owned-w1']?.rule, 'dupe-catch');
  assert.ok(g.run.deaths?.['live-owned-w1']);
});

test('catching in an already used area tags the catch Illegal and keeps the first result', () => {
  const pidgey = rec('Pidgey', 4, 'w1', 1);
  const starly = rec('Starly', 4, 'w2', 1);
  let g = game().outside('Route 102', [treecko()])
    .active('Route 102', 'wild', [treecko()], [pidgey])
    .outside('Route 102', [treecko()], [], { type: 'wild', playerParty: [treecko()], enemyParty: [pidgey] });
  assert.equal(g.run.claims.route102?.outcome, 'Failed');
  g = g.active('Route 102', 'wild', [treecko()], [starly])
    .outside('Route 102', [treecko(), rec('Starly', 4, 'w2', 2)], [], { type: 'wild', playerParty: [treecko()], enemyParty: [starly] });
  assert.equal(g.run.claims.route102?.outcome, 'Failed');
  assert.equal(g.run.claims.route102?.species, 'Pidgey');
  assert.equal(g.run.illegal?.['live-owned-w2']?.rule, 'used-area');
});

test('evolving after a fight keeps the Pokémon and its claim; no new catch', () => {
  const starly = rec('Starly', 13, 'p2', 2);
  let g = game().outside('Route 102', [treecko()])
    .active('Route 102', 'wild', [treecko()], [rec('Starly', 4, 'p2', 1)])
    .outside('Route 102', [treecko(), starly], [], { type: 'wild', playerParty: [treecko()], enemyParty: [rec('Starly', 4, 'p2', 1)] });
  assert.equal(g.run.claims.route102?.species, 'Starly');
  ABILITY.Staravia = 'Intimidate';
  MOVES.Staravia = MOVES.Starly;
  g = g.outside('Route 102', [treecko(), rec('Staravia', 14, 'p2', 2)]);
  assert.equal(g.run.claims.route102?.outcome, 'Caught');
  assert.equal(g.run.party[1].species, 'Staravia');
  assert.equal(Object.keys(g.run.illegal ?? {}).length, 0);
  assert.equal(g.run.events?.filter((e) => e.kind === 'encounter').length, 1);
});

test('a family stays claimed after its dead Pokémon is released: a wild one is a dupe', () => {
  const pip = rec('Starly', 7, 'p2', 2, 1, { nickname: 'Pip' });
  const calvin = [rec('Poochyena', 5, 'e1', 1), rec('Lillipup', 6, 'e2', 2), rec('Rookidee', 6, 'e3', 3)];
  const box = [rec('Pidgey', 4, 'b1', 1)];
  let g = game().outside('Route 103', [treecko(), pip], box)
    .active('Route 103', 'trainer', [treecko(), pip], calvin, 0, box, 1)
    .active('Route 103', 'trainer', [treecko(), { ...pip, hp: 0 }], calvin, 1, box, 1);
  assert.ok(g.run.deaths?.['live-owned-p2']);
  // Pip is released; Starly was a gift, so no area claim names its family.
  g = g.outside('Route 102', [treecko()], box);
  assert.equal(g.run.party.length, 1);
  assert.equal(isDupe(g.run, 'Staravia'), true);
  const wild = rec('Starly', 4, 'w1', 1);
  g = g.active('Route 102', 'wild', [treecko()], [wild], 0, box)
    .outside('Route 102', [treecko()], box, { type: 'wild', playerParty: [treecko()], enemyParty: [wild] });
  assert.equal(g.run.claims.route102, undefined);
});
