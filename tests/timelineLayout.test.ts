import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutEntries, progressX, splitMarks, totalWidth } from '../src/timelineLayout';

const e = (key: string, width: number, trainerIndex?: number) => ({ key, kind: (trainerIndex === undefined ? 'encounter' : 'trainer') as 'trainer' | 'encounter', width, trainerIndex });

test('entries sit side by side with a gap', () => {
  const placed = layoutEntries([e('a', 400), e('b', 312, 0), e('c', 312, 1)], 120);
  assert.deepEqual(placed.map((p) => p.x), [0, 520, 952]);
  assert.equal(totalWidth(placed), 1264);
  assert.equal(totalWidth([]), 0);
});

test('split marks sit just after their trainer; duplicates collapse to the last', () => {
  const placed = layoutEntries([e('b', 312, 0), e('c', 312, 1), e('d', 312, 2)], 120);
  const marks = splitMarks(placed, [
    { trainerIndex: 0, name: 'roxanne', cap: 15, trainerName: 'Leader Roxanne' },
    { trainerIndex: 1, name: 'sidney', cap: 80, trainerName: 'Elite Four Sidney' },
    { trainerIndex: 2, name: 'sidney', cap: 80, trainerName: 'Elite Four Sidney' },
  ], 120);
  assert.deepEqual(marks.map((m) => [m.trainerName, m.x]), [['Leader Roxanne', 372], ['Elite Four Sidney', 1236]]);
});

test('progress is the centre of the next trainer, or the end when the run is done', () => {
  const placed = layoutEntries([e('a', 400), e('b', 312, 0), e('c', 312, 1)], 120);
  assert.equal(progressX(placed, 1), 952 + 156);
  assert.equal(progressX(placed, -1), 1264);
  assert.equal(progressX([], -1), 0);
});
