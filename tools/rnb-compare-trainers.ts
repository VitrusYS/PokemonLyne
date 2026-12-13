// Compares the app's trainer teams (src/data/progression.json order, teams via src/trainers.ts)
// with Run & Bun's official "Trainer Battles" sheet, extracted to JSON by
// tools/rnb-extract-trainers.py (the sheet itself never goes into the repo).
//   python3 tools/rnb-extract-trainers.py "Trainer Battles.xlsx" tools/_scratch/tb.json
//   npx tsx tools/rnb-compare-trainers.ts tools/_scratch/tb.json [--upto <trainer-id-or-name>]
// Prints one line per difference (species, level, ability, item, nature, moves), in game order.
import { readFileSync } from 'node:fs';
import progression from '../src/data/progression.json' with { type: 'json' };
import { trainerRoster } from '../src/trainers';

type DocMon = { species: string; level: string; item: string; ability: string; nature: string; moves: string[] };
type DocTrainer = { name: string; mons: DocMon[] };
const args = process.argv.slice(2);
const doc = JSON.parse(readFileSync(args[0], 'utf8')) as DocTrainer[];
const upto = args.includes('--upto') ? args[args.indexOf('--upto') + 1] : undefined;
const order = (progression as any).trainers as {
  id: string; name: string; calculatorNames: string[];
}[];

/** Spelling used by the sheet → the app's spelling (names only, not values). */
const key = (s: string) =>
  s.toLowerCase()
    .replace(/[’'.]/g, '')
    .replace(/_/g, '-')
    .replace(/-galarian$/, '-galar').replace(/-alolan$/, '-alola').replace(/-hisuian$/, '-hisui')
    .replace(/[^a-z0-9]/g, '');
const same = (a: string, b: string) => key(a) === key(b);

let differences = 0;
const report = (where: string, text: string) => {
  differences++;
  console.log(`${where}: ${text}`);
};
if (doc.length !== order.length) report('all', `sheet has ${doc.length} trainers, app has ${order.length}`);
for (const [i, t] of order.entries()) {
  const d = doc[i];
  if (!d) break;
  const where = `#${i + 1} ${t.name}`;
  const docName = d.name.replace(/\s*\[.*$/, '');
  if (!t.calculatorNames.some((n) => same(n, docName)) && !same(t.name, docName))
    report(where, `name differs: sheet "${d.name}"`);
  const roster = t.calculatorNames.map((n) => trainerRoster(n)).find(Boolean) ?? trainerRoster(t.name) ?? [];
  if (roster.length !== d.mons.length) report(where, `team size ${roster.length} ≠ sheet ${d.mons.length}`);
  d.mons.forEach((m, j) => {
    const a = roster[j] as any;
    if (!a) return;
    const w = `${where} · ${m.species}`;
    if (!same(a.species, m.species)) report(w, `species ${a.species} ≠ sheet ${m.species}`);
    if (String(a.level) !== m.level) report(w, `level ${a.level} ≠ sheet ${m.level}`);
    if (!same(a.ability ?? '', m.ability)) report(w, `ability ${a.ability} ≠ sheet ${m.ability}`);
    if (!same(a.item ?? '', m.item)) report(w, `item ${a.item || '(none)'} ≠ sheet ${m.item || '(none)'}`);
    if (!same(a.nature ?? '', m.nature)) report(w, `nature ${a.nature} ≠ sheet ${m.nature}`);
    const mine = (a.moves ?? []).filter(Boolean).map(key).join(',');
    const theirs = m.moves.map(key).join(',');
    if (m.moves.length && mine !== theirs) report(w, `moves ${(a.moves ?? []).join('/')} ≠ sheet ${m.moves.join('/')}`);
  });
  if (upto && (t.id === upto || t.name === upto)) break;
}
console.log(`\n${differences} difference(s).`);
