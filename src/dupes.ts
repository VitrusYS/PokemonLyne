// Dupes clause: a species is a duplicate when its evolution family is already claimed. A family
// stays claimed after evolution and after death, also once the dead Pokémon has been released.
import { familyFor } from './catalog';
import type { RunData } from './workspace';

export type DupeOwner = { name: string; species: string; dead: boolean };

/** The owned Pokémon (alive, dead or a recorded catch) whose evolution family covers this species. */
export function dupeOwner(run: RunData, species: string): DupeOwner | undefined {
  const family = familyFor(species);
  const owned = [...run.party, ...run.box].find((m) => familyFor(m.species) === family);
  if (owned) return { name: owned.nickname || owned.species, species: owned.species, dead: !!(owned.dead || run.deaths?.[owned.id]) };
  const death = Object.values(run.deaths ?? {}).find((d) => familyFor(d.species) === family);
  if (death) return { name: death.nickname || death.species, species: death.species, dead: true };
  const claim = Object.values(run.claims).find((c) => c?.outcome === 'Caught' && c.species && familyFor(c.species) === family);
  return claim ? { name: claim.nickname || claim.species!, species: claim.species!, dead: false } : undefined;
}

export const isDupe = (run: RunData, species: string) => !!dupeOwner(run, species);
