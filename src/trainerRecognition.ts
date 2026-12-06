import { TRAINER_SETS as trainers, trainerRoster } from './trainers';

type RosterEntry = { species: string; level: number };
const normalize = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/♀/g, 'f')
    .replace(/♂/g, 'm')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
const signature = (roster: RosterEntry[]) =>
  roster
    .map((m) => `${normalize(m.species)}:${m.level}`)
    .sort()
    .join('|');
const index = new Map<string, string[]>();
for (const [name, roster] of Object.entries(trainers)) {
  const key = signature(roster);
  index.set(key, [...(index.get(key) ?? []), name].sort());
}

/** Exact, order-independent full roster match. Does not establish battle type. */
export function recognizeTrainer(roster: RosterEntry[]): string[] {
  if (!roster.length) return [];
  return [...(index.get(signature(roster)) ?? [])];
}

export function resolveTrainerName(name: string, roster: RosterEntry[] = []): string | undefined {
  if (trainerRoster(name)) return name.trim();
  const candidates = recognizeTrainer(roster);
  return candidates.length === 1 ? candidates[0] : undefined;
}
