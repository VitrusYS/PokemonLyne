// Compares a lyne's planned team with the team in the game, so the player sees what still has to
// change before the fight. Only the lead's position matters; the others just have to be in the team.
import type { Battle, Mon } from './engine';

export type Difference = { kind: 'lead' | 'missing' | 'item' | 'moves' | 'level' | 'ability' | 'status'; species: string; text: string };
const name = (m: Mon) => m.nickname || m.species;
const statusName: Record<string, string> = { psn: 'poisoned', tox: 'badly poisoned', brn: 'burned', par: 'paralysed', slp: 'asleep', frz: 'frozen' };

/** Each planned Pokémon's game counterpart: same id if present, otherwise same species not taken yet. */
function pair(plan: Mon[], game: Mon[]) {
  const used = new Set<Mon>();
  const byId = plan.map((p) => game.find((g) => g.id === p.id || (p.sourceId && g.sourceId === p.sourceId)));
  byId.forEach((g) => g && used.add(g));
  return plan.map((p, i) => {
    if (byId[i]) return byId[i];
    const g = game.find((x) => !used.has(x) && x.species === p.species);
    if (g) used.add(g);
    return g;
  });
}

export function readiness(plan: Mon[], game: Mon[], lead = 0): Difference[] {
  const out: Difference[] = [], missing: Difference[] = [];
  const matched = pair(plan, game);
  const planLead = plan[lead];
  if (planLead && (!game[0] || matched[lead] !== game[0])) out.push({ kind: 'lead', species: planLead.species, text: `Lead with ${name(planLead)}${game[0] ? ` (now ${name(game[0])})` : ''}` });
  plan.forEach((p, i) => {
    const g = matched[i];
    if (!g) return void missing.push({ kind: 'missing', species: p.species, text: `${name(p)} is not in your team` });
    if ((p.item || '') !== (g.item || '')) out.push({ kind: 'item', species: p.species, text: p.item ? `${name(p)}: give ${p.item}${g.item ? ` (holds ${g.item})` : ''}` : `${name(p)}: take ${g.item} off` });
    const want = p.moves.filter(Boolean), have = g.moves.filter(Boolean);
    const teach = want.filter((m) => !have.includes(m)), forget = have.filter((m) => !want.includes(m));
    if (teach.length || forget.length)
      out.push({ kind: 'moves', species: p.species, text: `${name(p)}: ${[teach.length && 'teach ' + teach.join(', '), forget.length && 'forget ' + forget.join(', ')].filter(Boolean).join(', ')}` });
    if (g.level < p.level) out.push({ kind: 'level', species: p.species, text: `${name(p)}: level ${g.level}, planned ${p.level}` });
    if (p.ability && g.ability && p.ability !== g.ability) out.push({ kind: 'ability', species: p.species, text: `${name(p)}: ability ${g.ability}, planned ${p.ability}` });
    if (p.status && p.status !== (g.status || '')) out.push({ kind: 'status', species: p.species, text: `${name(p)}: planned ${statusName[p.status] ?? p.status}` });
  });
  return [...out, ...missing];
}

type PlanLyne = { start: { battle: Battle }; nodes: { id: string; parent?: string; battle: Battle; plan?: { player: string; foe: string }; tag?: string }[] };
const same = (a: Battle, b: Battle) =>
  a.team[a.active]?.species === b.team[b.active]?.species && a.foes[a.opponent]?.species === b.foes[b.opponent]?.species && (a.turn ?? 1) === (b.turn ?? 1);

/**
 * The planned turn to play now: a turn planned from a state with the same turn number and the same
 * two Pokémon out. Main-line turns win, then the first one planned.
 */
export function nextPlannedMove(lyne: PlanLyne, now: Battle) {
  const states = new Map<string, Battle>([['start', lyne.start.battle], ...lyne.nodes.map((n) => [n.id, n.battle] as [string, Battle])]);
  const candidates = lyne.nodes.filter((n) => n.plan && states.has(n.parent ?? 'start') && same(states.get(n.parent ?? 'start')!, now));
  return candidates.find((n) => n.tag === 'main') ?? candidates.find((n) => n.tag !== 'risk') ?? candidates[0];
}
