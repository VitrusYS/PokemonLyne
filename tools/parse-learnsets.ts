// Builds src/data/learnsets.json from the Run & Bun documentation file
// "Learnset, Evolution Methods and Abilities.txt".
// Usage: npx tsx tools/parse-learnsets.ts "<path to the .txt>"
import { readFileSync, writeFileSync } from 'node:fs';
import { choices } from '../src/catalog.js';

const key = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/♀/g, 'f').replace(/♂/g, 'm').replace(/[^a-z0-9]/g, '');
// The file writes regional forms as "RaichuAlolan" / "Typhlosion-Hisuian"; the calculator uses "Raichu-Alola".
const formKey = (s: string) => key(s.replace(/-?(Alolan|Galarian|Hisuian|Paldean)$/, (_, r) => ({ Alolan: 'alola', Galarian: 'galar', Hisuian: 'hisui', Paldean: 'paldea' })[r as string]!));
const species = new Map(choices.species.map((n: string) => [key(n), n]));
const moves = new Map(choices.moves.map((n: string) => [key(n), n]));
const abilities = new Map(choices.abilities.map((n: string) => [key(n), n]));
const fixMove: Record<string, string> = { vicegrip: 'Vise Grip', highjumpkick: 'High Jump Kick' };
const fixSpecies: Record<string, string> = { urshifurapidstrikestyle: 'Urshifu-Rapid-Strike' };

type Entry = { levelUp: [number, string][]; abilities: string[]; evolves: string[]; into: string[] };
const out: Record<string, Entry> = {}, unknown = { species: new Set<string>(), moves: new Set<string>(), abilities: new Set<string>() };
const order: string[] = [];
let current: Entry | undefined;

for (const raw of readFileSync(process.argv[2], 'utf8').split(/\r?\n/)) {
  const line = raw.trim();
  if (!line || /^Stat changes:/.test(line)) continue;
  const lv = /^Lv\.\s*(\d+)\s+(.+)$/.exec(line);
  const ab = /^(Ability 1|Ability 2|Hidden Ability):\s*(.+)$/.exec(line);
  const ev = /^Evolves\b(.*)$/.exec(line);
  if (lv && current) {
    const name = moves.get(key(lv[2])) ?? fixMove[key(lv[2])];
    if (name) current.levelUp.push([+lv[1], name]);
    else unknown.moves.add(lv[2]);
  } else if (ab && current) {
    if (ab[2] === 'None') continue;
    const name = abilities.get(key(ab[2]));
    if (!name) unknown.abilities.add(ab[2]);
    else if (!current.abilities.includes(name)) current.abilities.push(name);
  } else if (ev && current) {
    current.evolves.push(line);
    const target = /\binto ([A-Z][\w.'-]*(?:-[A-Z]\w*)?)/.exec(line)?.[1];
    if (target) current.into.push(target);
  } else {
    const name = species.get(formKey(line)) ?? species.get(key(line)) ?? fixSpecies[key(line)];
    if (!name) unknown.species.add(line);
    current = { levelUp: [], abilities: [], evolves: [], into: [] };
    out[name ?? line] = current;
    order.push(name ?? line);
  }
}
// "Evolves at level 16" without a target means the next Pokémon in the file.
const result: Record<string, { levelUp: [number, string][]; abilities: string[]; evolvesFrom?: string; evolution?: string[] }> = {};
order.forEach((name, i) => (result[name] = { levelUp: out[name].levelUp, abilities: out[name].abilities }));
order.forEach((name, i) => {
  const e = out[name];
  const targets = e.into.length ? e.into.map((t) => species.get(formKey(t)) ?? species.get(key(t)) ?? t) : e.evolves.length ? [order[i + 1]] : [];
  for (const t of new Set(targets)) if (result[t] && !result[t].evolvesFrom) result[t].evolvesFrom = name;
  if (e.evolves.length) result[name].evolution = e.evolves;
});
writeFileSync(new URL('../src/data/learnsets.json', import.meta.url), JSON.stringify(result));
console.log(order.length, 'species;', 'unknown species:', [...unknown.species], 'moves:', [...unknown.moves], 'abilities:', [...unknown.abilities]);
