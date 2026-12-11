import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LiveObservationQueue, decodeObservations } from '../src/liveJournal';
import { parseSaveIdentity } from '../src/saveIdentity';
import { parseGameLocation, areaNameKey } from '../src/location';
import { recognizeTrainer, resolveTrainerName } from '../src/trainerRecognition';
import { trainerRoster, TRAINER_SETS } from '../src/trainers';

const stats = (n: number) => ({ hp: n, atk: n, def: n, spa: n, spd: n, spe: n });
const record = (slot = 1, id = 'own1') => ({
  id,
  slot,
  speciesName: 'Chimchar',
  level: 10,
  hp: 30,
  maxHP: 30,
  heldItem: 0,
  itemName: '',
  abilityName: 'Blaze',
  natureName: 'Hardy',
  statusName: '',
  moveNames: ['Scratch', '', '', ''],
  pp: [35, 0, 0, 0],
  ivs: stats(31),
  evs: stats(0),
});
const outside = () => ({ inBattle: false, phase: 'outside', battlers: [] });
/** One observation at the given sequence, shaped like the reader's battle journal entries. */
const item = (sequence: number, extra: any = {}) => ({
  schemaVersion: 1,
  kind: 'party',
  sessionId: 's1',
  sequence,
  profile: 'runbun-test',
  capturedAt: sequence * 10,
  party: [record()],
  battle: outside(),
  ...extra,
});
/** The current snapshot carrying earlier observations in its buffer. */
const snapshot = (sequence: number, buffered: any[], extra: any = {}) => ({
  ...item(sequence, extra),
  observations: buffered,
});

test('queue hands out each observation once and skips ones it already saw', () => {
  const q = new LiveObservationQueue();
  q.push(snapshot(3, [item(1), item(2), item(3)]));
  assert.deepEqual(
    q.drain().map((s) => s.sequence),
    [1, 2, 3],
  );
  q.push(snapshot(5, [item(2), item(3), item(4), item(5)]));
  assert.deepEqual(
    q.drain().map((s) => s.sequence),
    [4, 5],
  );
  assert.deepEqual(q.drain(), []);
});

test('queue starts over when the reader starts a new session', () => {
  const q = new LiveObservationQueue();
  q.push(snapshot(9, [item(9)]));
  q.drain();
  q.push({ ...snapshot(2, [{ ...item(2), sessionId: 's2' }]), sessionId: 's2' });
  assert.deepEqual(
    q.drain().map((s) => [s.session, s.sequence]),
    [['s2', 2]],
  );
});

test('one invalid buffered observation does not drop the valid ones around it', () => {
  const q = new LiveObservationQueue();
  const broken = item(2, { party: [{ ...record(), statusName: 'weird' }] });
  q.push(snapshot(3, [item(1), broken, item(3)]));
  assert.deepEqual(
    q.drain().map((s) => s.sequence),
    [1, 3],
  );
  // The broken observation stays in the reader's buffer for a while; it must not block later ones.
  q.push(snapshot(4, [broken, item(3), item(4)]));
  assert.deepEqual(
    q.drain().map((s) => s.sequence),
    [4],
  );
});

test('a snapshot with a broken header is refused as a whole', () => {
  const q = new LiveObservationQueue();
  assert.throws(() => q.push({ ...snapshot(2, [item(1)]), sessionId: '' }));
  assert.throws(() => q.push(snapshot(2, [item(3)])), /order/);
  assert.throws(() => q.push(snapshot(2, [item(1), item(1)])), /order/);
  assert.throws(() => q.push(snapshot(40, Array.from({ length: 33 }, (_, i) => item(i + 1)))));
});

test('queue keeps at most 256 waiting observations', () => {
  const q = new LiveObservationQueue();
  for (let s = 1; s <= 300; s++) q.push(item(s));
  const out = q.drain();
  assert.equal(out.length, 256);
  assert.equal(out[0].sequence, 45);
  assert.equal(out.at(-1)!.sequence, 300);
});

test('error snapshots deliver only their buffered observations', () => {
  const states = decodeObservations({
    schemaVersion: 1,
    kind: 'error',
    sessionId: 's1',
    sequence: 3,
    profile: 'runbun-test',
    capturedAt: 30,
    observations: [item(1), item(2)],
  });
  assert.deepEqual(
    states.map((s) => s.sequence),
    [1, 2],
  );
});

const identity = (over: any = {}) => {
  const v = {
    version: 1,
    profile: 'runbun-test',
    trainerId: 0xabc,
    gender: 0,
    nameBytes: 'bebfbcffffffffff',
    playerName: 'ABC',
    ...over,
  };
  return {
    ...v,
    key: `rnb:v1:${v.profile}:${Number(v.trainerId).toString(16).padStart(8, '0')}:${v.gender}:${v.nameBytes}`,
    ...('key' in over ? { key: over.key } : {}),
  };
};

test('save identity accepts a well-formed identity and rejects mismatches', () => {
  assert.equal(parseSaveIdentity(undefined), undefined);
  assert.equal(parseSaveIdentity(identity())!.trainerId, 0xabc);
  assert.throws(() => parseSaveIdentity(identity(), 'other-profile'));
  assert.throws(() => parseSaveIdentity(identity({ key: 'rnb:v1:x' })));
  assert.throws(() => parseSaveIdentity(identity({ gender: 2 })));
  assert.throws(() => parseSaveIdentity(identity({ trainerId: 2 ** 32 })));
  assert.throws(() => parseSaveIdentity(identity({ playerName: '  ' })));
  // Name bytes must be text followed only by 0xFF padding.
  assert.throws(() => parseSaveIdentity(identity({ nameBytes: 'ffffffffffffffff' })), /name/);
  assert.throws(() => parseSaveIdentity(identity({ nameBytes: 'bbffbbffffffffff' })), /name/);
});

test('game location validation and area keys', () => {
  assert.equal(parseGameLocation(null), undefined);
  assert.deepEqual(
    parseGameLocation({ mapGroup: 0, mapNumber: 16, areaId: 17, areaName: 'Route 101', extra: 1 }),
    { mapGroup: 0, mapNumber: 16, areaId: 17, areaName: 'Route 101' },
  );
  assert.throws(() => parseGameLocation({ mapGroup: 256, mapNumber: 0, areaId: 0, areaName: 'X' }));
  assert.throws(() => parseGameLocation({ mapGroup: 0, mapNumber: 0, areaId: 0, areaName: 'A\nB' }));
  assert.throws(() => parseGameLocation([]));
  assert.equal(areaNameKey('Pokémon League — Route 1'), 'pokemonleagueroute1');
});

test('trainer recognition matches a full roster in any order', () => {
  const name = Object.keys(TRAINER_SETS).find(
    (n) => recognizeTrainer(trainerRoster(n)!).length === 1,
  )!;
  const roster = [...trainerRoster(name)!].reverse();
  assert.deepEqual(recognizeTrainer(roster), [name]);
  assert.equal(resolveTrainerName('', roster), name);
  assert.deepEqual(recognizeTrainer([]), []);
  assert.deepEqual(recognizeTrainer(roster.slice(1)).includes(name), false);
  assert.equal(resolveTrainerName(` ${name} `), name);
});
