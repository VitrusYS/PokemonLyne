// Showdown-style team text: paste a team in (parseTeam) or copy one out (exportTeam).
import * as standard from '@smogon/calc';
import { generation, makeMon, STATS, type Mon, type Stat } from './engine';

export function parseTeam(text: string, mode: string): Mon[] {
  const gen = generation(mode),
    result: Mon[] = [];
  const normalized = text
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/&#x20;|&nbsp;/g, ' ')
    .trim();
  const blocks: string[][] = [];
  for (const raw of normalized.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const detail =
      /^(?:[-–•]\s|Ability:|Level:|EVs:|IVs:|Tera Type:|Shiny:|Happiness:|Gender:|Friendship:|Dynamax Level:)/i.test(
        line,
      ) || / Nature$/i.test(line);
    if (!detail) blocks.push([line]);
    else if (blocks.length) blocks[blocks.length - 1].push(line.replace(/^[–•]\s/, '- '));
    else throw new Error(`Set detail before Pokémon header: ${line}`);
  }
  for (const block of blocks.map((lines) => lines.join('\n'))) {
    const lines = block
      .trim()
      .split(/\r?\n/)
      .map((s) => s.trim());
    if (!lines[0]) continue;
    const [header, item = ''] = lines[0].split(/\s+@\s+/),
      clean = header.replace(/\s+\([MF]\)$/, '');
    const matched = clean.match(/^(.*?)\s+\(([^)]+)\)$/),
      species = matched ? matched[2] : clean;
    const canonical = gen.species.get(standard.toID(species));
    if (!canonical)
      throw new Error(
        `Set ${result.length + 1}: “${species}” is not in ${mode === 'rnb' ? 'Run & Bun' : `Generation ${mode}`}. Check the ruleset and Pokémon header.`,
      );
    const mon = makeMon(canonical.name, mode, {
      nickname: matched ? matched[1] : '',
      item: item.trim(),
      moves: [],
    });
    for (const line of lines.slice(1)) {
      if (/^Ability:/i.test(line)) mon.ability = line.slice(8).trim();
      else if (/^Level:/i.test(line)) {
        const level = Number(line.slice(6).trim());
        if (!Number.isInteger(level) || level < 1 || level > 100)
          throw new Error(`${species}: level must be a whole number from 1 to 100.`);
        mon.level = level;
      } else if (/ Nature$/i.test(line)) mon.nature = line.replace(/ Nature$/i, '');
      else if (line.startsWith('Tera Type:')) mon.teraType = line.slice(10).trim();
      else if (/^(EVs|IVs):/i.test(line)) {
        const isEV = /^EVs:/i.test(line);
        const table = isEV ? mon.evs : mon.ivs;
        // The exporter emits an empty EV line for an all-zero spread.
        if (!line.slice(4).trim()) continue;
        for (const part of line.slice(4).split('/')) {
          const m = part.trim().match(/^(\d+)\s+(HP|Atk|Def|SpA|SpD|Spe)$/i);
          if (!m)
            throw new Error(
              `${species}: invalid ${isEV ? 'EV' : 'IV'} entry “${part.trim()}”; use whole numbers and a stat name.`,
            );
          table[m[2].toLowerCase() as Stat] = Math.min(isEV ? 252 : 31, Number(m[1]));
        }
      } else if (line.startsWith('-')) {
        const move = line
          .slice(1)
          .trim()
          .replace(/Hidden Power \[(\w+)\]/, 'Hidden Power $1');
        const data = gen.moves.get(standard.toID(move));
        if (!data)
          throw new Error(
            `${species}: unknown move “${move}” in ${mode === 'rnb' ? 'Run & Bun' : `Generation ${mode}`}.`,
          );
        mon.moves.push(data.name);
      }
    }
    if (mon.moves.length > 4) throw new Error(`${species} has more than four moves.`);
    if (
      Object.values(mon.evs).reduce((a, b) => a + b, 0) > 510 &&
      (mode === 'rnb' || Number(mode) >= 3)
    )
      throw new Error(`${species} has more than 510 EVs.`);
    if (mon.ability && !gen.abilities.get(standard.toID(mon.ability)))
      throw new Error(`Unknown ability: ${mon.ability}`);
    if (mon.item && !gen.items.get(standard.toID(mon.item)))
      throw new Error(`Unknown item: ${mon.item}`);
    if (!gen.natures.get(standard.toID(mon.nature)))
      throw new Error(`Unknown nature: ${mon.nature}`);
    if (mon.ability) mon.ability = gen.abilities.get(standard.toID(mon.ability))!.name;
    if (mon.item) mon.item = gen.items.get(standard.toID(mon.item))!.name;
    mon.nature = gen.natures.get(standard.toID(mon.nature))!.name;
    while (mon.moves.length < 4) mon.moves.push('');
    result.push(mon);
  }
  if (!result.length) throw new Error('Paste at least one Pokémon set.');
  if (result.length > 1000) throw new Error('Import up to 1,000 Pokémon at a time.');
  return result;
}

export function exportTeam(team: Mon[]): string {
  return team
    .map((m) =>
      [
        `${m.nickname ? `${m.nickname} (${m.species})` : m.species}${m.item ? ' @ ' + m.item : ''}`,
        `Ability: ${m.ability}`,
        `Level: ${m.level}`,
        `EVs: ${STATS.filter((s) => m.evs[s])
          .map(
            (s) =>
              `${m.evs[s]} ${
                {
                  hp: 'HP',
                  atk: 'Atk',
                  def: 'Def',
                  spa: 'SpA',
                  spd: 'SpD',
                  spe: 'Spe',
                }[s]
              }`,
          )
          .join(' / ')}`,
        `IVs: ${STATS.map(
          (s) =>
            `${m.ivs[s]} ${
              {
                hp: 'HP',
                atk: 'Atk',
                def: 'Def',
                spa: 'SpA',
                spd: 'SpD',
                spe: 'Spe',
              }[s]
            }`,
        ).join(' / ')}`,
        `${m.nature} Nature`,
        ...m.moves.filter(Boolean).map((s) => '- ' + s),
      ].join('\n'),
    )
    .join('\n\n');
}
