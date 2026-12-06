// Run & Bun level-up learnsets (from the game's documentation), including earlier evolutions.
import data from './data/learnsets.json';

type Entry = { levelUp: [number, string][]; abilities: string[]; evolvesFrom?: string; evolution?: string[] };
const sets = data as Record<string, Entry>;

/** The species and every earlier evolution, newest first. */
export function evolutionLine(species: string): string[] {
  const line: string[] = [];
  for (let s: string | undefined = species; s && sets[s] && !line.includes(s); s = sets[s].evolvesFrom) line.push(s);
  return line;
}
export const hasLearnset = (species: string) => !!sets[species];

/** Moves the Pokémon can know at this level by levelling up, as itself or as an earlier evolution. */
export function learnableMoves(species: string, level: number): string[] {
  const out = new Set<string>();
  for (const s of evolutionLine(species)) for (const [lv, move] of sets[s].levelUp) if (lv <= level) out.add(move);
  return [...out].sort((a, b) => a.localeCompare(b));
}
export const abilitiesFor = (species: string): string[] => sets[species]?.abilities ?? [];
