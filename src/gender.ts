// Pokémon gender. The game stores no gender: it compares the low byte of the personality value
// with the species' gender ratio (0 = always male, 254 = always female, 255 = genderless,
// otherwise female when the byte is below the ratio). Ratios come from Pokémon Showdown's data;
// species missing from the table are 50/50 (127).
import ratios from './data/gender-ratios.json';
import type { Mon } from './engine';

export type Gender = 'M' | 'F' | 'N';

const RATIOS = ratios as Record<string, number>;
/** Species with a fixed (or no) gender, else the 50/50 default. */
export const genderRatio = (species: string): number => RATIOS[species] ?? 127;

export function genderFromPersonality(species: string, personality: number): Gender {
  const ratio = genderRatio(species);
  if (ratio === 255) return 'N';
  if (ratio === 254) return 'F';
  if (ratio === 0) return 'M';
  return (personality & 0xff) < ratio ? 'F' : 'M';
}

/** The species' only possible gender, if it has just one. */
export function fixedGender(species: string): Gender | undefined {
  const ratio = genderRatio(species);
  return ratio === 255 ? 'N' : ratio === 254 ? 'F' : ratio === 0 ? 'M' : undefined;
}

/**
 * The species' fixed gender wins (a stale gender after a species edit can't contradict it);
 * otherwise the read or chosen gender; undefined when the Pokémon could be either.
 */
export const genderOf = (m: Mon): Gender | undefined =>
  fixedGender(m.species) ?? (m.gender === 'M' || m.gender === 'F' ? m.gender : undefined);

/** True when both genders are known, neither is genderless and they differ. */
export function oppositeGenders(a: Mon, b: Mon): boolean | undefined {
  const x = genderOf(a),
    y = genderOf(b);
  if (x === 'N' || y === 'N') return false;
  if (!x || !y) return undefined;
  return x !== y;
}

export const GENDER_SIGNS: Record<Gender, string> = { M: '♂', F: '♀', N: '' };
