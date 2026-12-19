// Lists every move, ability and held item Run & Bun's trainers use, in game order of first
// appearance (src/data/progression.json order, teams from src/data/trainers.json), with the first
// trainer and how many trainer Pokémon use it. Feeds the R&B coverage checklist.
//   npx tsx tools/rnb-elements.ts            → markdown tables
//   npx tsx tools/rnb-elements.ts --json     → JSON
//   npx tsx tools/rnb-elements.ts --upto <trainer-id-or-name>  → only elements up to that trainer
import progression from '../src/data/progression.json' with { type: 'json' };
import trainers from '../src/data/trainers.json' with { type: 'json' };

type TrainerMon = { species: string; ability?: string; item?: string; moves?: string[] };
type Entry = { name: string; first: string; firstIndex: number; uses: number };
const teams = trainers as unknown as Record<string, TrainerMon[]>;
const order = (progression as any).trainers as { id: string; name: string; location: string; calculatorNames: string[] }[];

const args = process.argv.slice(2);
const upto = args.includes('--upto') ? args[args.indexOf('--upto') + 1] : undefined;
const tables: Record<'moves' | 'abilities' | 'items', Map<string, Entry>> = { moves: new Map(), abilities: new Map(), items: new Map() };
const note = (kind: keyof typeof tables, name: string | undefined, where: string, index: number) => {
  if (!name) return;
  const entry = tables[kind].get(name) ?? { name, first: where, firstIndex: index, uses: 0 };
  entry.uses++;
  tables[kind].set(name, entry);
};
for (const [index, t] of order.entries()) {
  const where = `${t.name} (${t.location})`;
  for (const calcName of new Set(t.calculatorNames.map((n) => n.trim())))
    for (const m of teams[calcName] ?? []) {
      note('abilities', m.ability, where, index);
      note('items', m.item, where, index);
      for (const move of m.moves ?? []) note('moves', move, where, index);
    }
  if (upto && (t.id === upto || t.name === upto)) break;
}
if (args.includes('--json')) {
  console.log(JSON.stringify(Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, [...v.values()]])), null, 2));
} else {
  for (const [kind, map] of Object.entries(tables)) {
    console.log(`\n## ${kind[0].toUpperCase() + kind.slice(1)} (${map.size})\n`);
    console.log('| # | Name | First trainer | Trainer Pokémon using it |\n|---|---|---|---|');
    [...map.values()]
      .sort((a, b) => a.firstIndex - b.firstIndex || a.name.localeCompare(b.name))
      .forEach((e, i) => console.log(`| ${i + 1} | ${e.name} | ${e.first} | ${e.uses} |`));
  }
}
