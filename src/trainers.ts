import raw from './data/trainers.json';
import coverage from './data/trainer-coverage.json';
export const DOCUMENTED_ROSTERS = coverage.rosters;
export function trainerRoster(name: string) {
  return TRAINER_SETS[name.trim()];
}

type TrainerSet = (typeof raw)[keyof typeof raw][number];
/** Upstream whitespace suffixes distinguish repeated species, not separate trainers. */
export const TRAINER_SETS: Record<string, TrainerSet[]> = {};
for (const [label, roster] of Object.entries(raw)) {
  const name = label.trim();
  (TRAINER_SETS[name] ??= []).push(...roster);
}
for (const roster of Object.values(TRAINER_SETS)) roster.sort((a, b) => a.index - b.index);
for (const roster of Object.values(DOCUMENTED_ROSTERS))
  if (!Object.hasOwn(TRAINER_SETS, roster.name)) TRAINER_SETS[roster.name] = roster.party;
