// Compares the calculator's Run & Bun move data (power, type), src/data/move-rng.json (accuracy),
// src/data/move-effects.json (secondary-effect chance) and src/data/move-pp.json with Run & Bun's official "Move Changes" sheet, extracted to JSON by
// tools/rnb-extract-moves.py (the sheet itself never goes into the repo).
//   npx tsx tools/rnb-compare-moves.ts tools/_scratch/moves.json
// Prints one line per difference, then the sheet's effect changes (checked by hand and by tests).
import { readFileSync } from 'node:fs';
import pp from '../src/data/move-pp.json' with { type: 'json' };
import rng from '../src/data/move-rng.json' with { type: 'json' };
import effects from '../src/data/move-effects.json' with { type: 'json' };
import { generation } from '../src/engine';

type Row = { move: string; bp: string; pp: string; accuracy: string; chance: string; type: string };
const sheet = JSON.parse(readFileSync(process.argv[2], 'utf8')) as { stats: Row[]; effects: { move: string; change: string }[] };
const gen = generation('rnb');
/** The sheet's spellings that differ from the move data. */
const ALIASES: Record<string, string> = { 'Sand-Attack': 'Sand Attack', 'Precicipe Blades': 'Precipice Blades' };
const id = (name: string) => (ALIASES[name] ?? name).toLowerCase().replace(/[^a-z0-9]/g, '');
const after = (cell: string) => (cell && cell !== 'None' ? cell.split('>').pop()!.replace('%', '').trim() : undefined);

let differences = 0;
for (const row of sheet.stats) {
  const move = gen.moves.get(id(row.move));
  if (!move) {
    console.log(`${row.move}: not in the calculator's move data`);
    differences++;
    continue;
  }
  const diff = (what: string, mine: unknown, theirs: string | undefined) => {
    if (theirs === undefined || String(mine) === theirs) return;
    console.log(`${row.move}: ${what} ${mine} ≠ sheet ${theirs}`);
    differences++;
  };
  diff('power', move.basePower, after(row.bp));
  diff('accuracy', (rng as any)[id(row.move)]?.accuracy, after(row.accuracy));
  diff('type', move.type, after(row.type));
  diff('PP', (pp as Record<string, number>)[id(row.move)], after(row.pp));
  const fx = (effects as any).moves[id(row.move)];
  diff('effect chance (move-effects.json)', fx?.secondary?.chance ?? fx?.secondaries?.[0]?.chance, after(row.chance));
  diff('effect chance (calculator)', move.secondaries?.[0]?.chance ?? move.secondary?.chance, after(row.chance));
}
console.log(`\n${differences} difference(s) in numbers.\n\nEffect changes to check by hand:`);
for (const e of sheet.effects) console.log(`- ${e.move}: ${e.change}`);
