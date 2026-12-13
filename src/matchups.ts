// How each of the player's Pokémon fares against each Pokémon of a trainer, one on one.
// Cautious by design: our damage uses the lowest roll, theirs the highest, no crits.
import { battleSpeeds, damage, type Battle, type Mon } from './engine';
import type { BattleField } from './rnbFields';

export type Hit = { move: string; minPercent: number; maxPercent: number; hits: number };
export type Pairing = {
  /** Our best move by guaranteed damage, and how many hits it needs at worst. */
  offense?: Hit;
  /** Their best move against us at its highest roll, and how few hits it could need. */
  defense?: Hit;
  speed: 'faster' | 'slower' | 'tie';
  result: 'win' | 'lose' | 'even';
};
export type MonMatchups = { mon: Mon; pairings: Pairing[]; wins: number; losses: number; score: number; margin: number };

/** One on one, under the trainer's permanent field (Run & Bun area weather, Tailwind …) if any. */
const duel = (own: Mon, foe: Mon, field: BattleField = {}): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [own], foes: [foe], active: 0, opponent: 0, weather: field.weather ?? '', terrain: field.terrain ?? '',
    doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: { ...field.foeSide },
  }) as Battle;

function bestHit(b: Battle, side: 'player' | 'foe', moves: string[], pick: 'min' | 'max'): Hit | undefined {
  let best: Hit | undefined;
  for (const move of moves) {
    if (!move) continue;
    let d;
    try {
      d = damage(b, side, move);
    } catch {
      continue;
    }
    const percent = pick === 'min' ? d.minPercent : d.maxPercent;
    if (!(percent > 0)) continue;
    const hit = { move, minPercent: d.minPercent, maxPercent: d.maxPercent, hits: Math.ceil(100 / percent) };
    const key = pick === 'min' ? hit.minPercent : hit.maxPercent;
    if (!best || key > (pick === 'min' ? best.minPercent : best.maxPercent)) best = hit;
  }
  return best;
}

export function pairing(own: Mon, foe: Mon, field?: BattleField): Pairing {
  const b = duel({ ...own, hp: 100 }, { ...foe, hp: 100 }, field);
  const offense = bestHit(b, 'player', own.moves, 'min');
  const defense = bestHit(b, 'foe', foe.moves, 'max');
  let speed: Pairing['speed'] = 'tie';
  try {
    const [mine, theirs] = battleSpeeds(b);
    speed = mine > theirs ? 'faster' : mine < theirs ? 'slower' : 'tie';
  } catch {}
  const ours = offense?.hits ?? Infinity, theirs = defense?.hits ?? Infinity;
  // We win if we need fewer hits, or the same number and we move first.
  const result: Pairing['result'] =
    ours === Infinity && theirs === Infinity ? 'even'
    : ours < theirs || (ours === theirs && speed === 'faster') ? 'win'
    : theirs < ours || (ours === theirs && speed === 'slower') ? 'lose'
    : 'even';
  return { ...(offense ? { offense } : {}), ...(defense ? { defense } : {}), speed, result };
}

/** Ranks the player's Pokémon by how many of the trainer's team they beat one on one. */
export function rankMatchups(mons: Mon[], foes: Mon[], field?: BattleField): MonMatchups[] {
  return mons
    .filter((m) => !m.dead && !m.isEgg)
    .map((mon) => {
      const pairings = foes.map((foe) => pairing(mon, foe, field));
      const wins = pairings.filter((p) => p.result === 'win').length;
      const losses = pairings.filter((p) => p.result === 'lose').length;
      // Tie-break: how comfortably it wins, as hits they need minus hits we need (capped per foe).
      const margin = pairings.reduce((n, p) => n + Math.max(-5, Math.min(5, (p.defense?.hits ?? 6) - (p.offense?.hits ?? 6))), 0);
      return { mon, pairings, wins, losses, score: wins * 2 - losses, margin };
    })
    .sort((a, b) => b.score - a.score || b.margin - a.margin || b.wins - a.wins);
}

/** For each foe, our Pokémon that beat it, best first (fewest hits needed). */
export function answersFor(ranked: MonMatchups[], foeIndex: number, limit = 2) {
  return ranked
    .filter((r) => r.pairings[foeIndex]?.result === 'win')
    .sort((a, b) => (a.pairings[foeIndex].offense?.hits ?? 99) - (b.pairings[foeIndex].offense?.hits ?? 99))
    .slice(0, limit)
    .map((r) => r.mon);
}
