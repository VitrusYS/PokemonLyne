// Run & Bun's post-KO switch-in AI (R&B 1.07 "Post-KO Switch-in AI" sheet): when the AI has to send a
// Pokémon in (after a faint, Eject Button, Red Card, …) it scores each Pokémon in its party against the
// player's Pokémon that is out and sends the highest score; ties go to the first in party order.
//
//   +5 faster and OHKOs            +4 slower, OHKOs and isn't OHKO'd
//   +3 faster, deals more % than it takes    +2 slower, deals more % than it takes
//   +1 faster      0 default       −1 slower and OHKO'd
//   Ditto: +2.  Wynaut / Wobbuffet: +2 unless slower and OHKO'd.
// A speed tie counts as faster (AI Document).
//
// The AI rolls a random damage roll for every damaging move (AI Document), so each Pokémon's score has a
// chance per roll; from those the chance that each Pokémon is the one sent in follows exactly. "% damage"
// is the damage as a share of the target's current HP. Still unknown: whether the AI counts Focus Sash,
// Sturdy or Disguise, and what "faster" means under Trick Room. Where they matter, both readings are
// worked out and the chance is shown as a range.
import { battleSpeeds, damage, pokemon, type Battle, type Damage } from './engine';

export type Chance = { index: number; species: string; min: number; max: number };
export type Score = { index: number; species: string; min: number; max: number; why: string };
export type SwitchInPrediction = {
  /** Chance (0–1) each Pokémon is sent in, lowest and highest over the open readings. */
  chances: Chance[];
  scores: Score[];
  /** The Pokémon sent in for certain (100% in every reading), if any. */
  sure?: number;
  /** Why no chances could be worked out. */
  reason?: string;
};

type Odds = [number, number][];
const damaging = (r: Damage) => !r.error && r.category !== 'Status' && r.category !== 'Manual' && r.max > 0;

/** Chance distribution of the highest damage over the attacker's moves, each move rolled on its own. */
function bestHitOdds(b: Battle, side: 'player' | 'foe'): Odds | null {
  const mon = side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  const moves: Odds[] = [];
  for (const move of mon.moves.filter(Boolean)) {
    const r = damage(b, side, move);
    if (r.error) return null;
    // Counter, Mirror Coat, Bide …: no damage to work out beforehand; the AI's damage check gives them 0.
    if (!damaging(r)) continue;
    moves.push(r.rollOdds ?? [[r.max, 1]]);
  }
  if (!moves.length) return [[0, 1]];
  // P(best ≤ x) = Π P(move ≤ x).
  const values = [...new Set(moves.flatMap((m) => m.map(([v]) => v)))].sort((x, y) => x - y);
  const cdf = (m: Odds, x: number) => m.reduce((s, [v, p]) => (v <= x ? s + p : s), 0);
  let prev = 0;
  const out: Odds = [];
  for (const x of values) {
    const c = moves.reduce((s, m) => s * cdf(m, x), 1);
    if (c - prev > 1e-12) out.push([x, c - prev]);
    prev = c;
  }
  return out;
}

const holder = (b: Battle, side: 'player' | 'foe') => (side === 'player' ? b.team[b.active] : b.foes[b.opponent]);
/** Holds something that may stop an OHKO the AI doesn't know about: Focus Sash / Sturdy at full HP, Disguise. */
function canSurvive(b: Battle, side: 'player' | 'foe', full: boolean) {
  const m = holder(b, side);
  return (full && (m.item === 'Focus Sash' || m.ability === 'Sturdy')) || m.ability === 'Disguise';
}

type Reading = { trFaster: boolean; survives: boolean };
type Matchup = { fasterPlain: boolean; out: Odds; taken: Odds; playerHP: number; aiHP: number; playerSurvives: boolean; aiSurvives: boolean; species: string };

function matchupOf(b: Battle, index: number): Matchup | { error: string } {
  const mon = b.foes[index];
  const view: Battle = { ...b, opponent: index, emptyFoe: false } as Battle;
  const [ps, fs] = battleSpeeds(view);
  if (!Number.isFinite(ps) || !Number.isFinite(fs)) return { error: 'speed unknown' };
  const out = bestHitOdds(view, 'foe'),
    taken = bestHitOdds(view, 'player');
  if (!out || !taken) return { error: 'a move can’t be worked out' };
  const own = pokemon(b.team[b.active], b.mode),
    them = pokemon(mon, b.mode);
  if (!own.originalCurHP || !them.originalCurHP) return { error: 'HP unknown' };
  return {
    fasterPlain: fs >= ps,
    out,
    taken,
    playerHP: own.originalCurHP,
    aiHP: them.originalCurHP,
    playerSurvives: canSurvive(view, 'player', own.originalCurHP === own.maxHP()),
    aiSurvives: canSurvive(view, 'foe', them.originalCurHP === them.maxHP()),
    species: mon.species,
  };
}

/** Chance of each score for one Pokémon under one reading. */
function scoreOdds(m: Matchup, r: Reading, trickRoom: boolean): Map<number, number> {
  const faster = trickRoom ? r.trFaster : m.fasterPlain;
  const base = m.species.split('-')[0];
  const res = new Map<number, number>();
  for (const [dealt, p1] of m.out)
    for (const [got, p2] of m.taken) {
      const ohko = dealt >= m.playerHP && !(r.survives && m.playerSurvives);
      const ohkod = got >= m.aiHP && !(r.survives && m.aiSurvives);
      const more = dealt / m.playerHP > got / m.aiHP;
      let s: number;
      if (base === 'Ditto') s = 2;
      else if (base === 'Wynaut' || base === 'Wobbuffet') s = !faster && ohkod ? -1 : 2;
      else if (faster && ohko) s = 5;
      else if (!faster && ohko && !ohkod) s = 4;
      else if (faster && more) s = 3;
      else if (!faster && more) s = 2;
      else if (faster) s = 1;
      else if (ohkod) s = -1;
      else s = 0;
      res.set(s, (res.get(s) || 0) + p1 * p2);
    }
  return res;
}

/** Chance each Pokémon wins: highest score, ties to the first in party order. Rolls are independent per Pokémon. */
function winOdds(dists: Map<number, number>[]): number[] {
  const below = (d: Map<number, number>, s: number, orEqual: boolean) =>
    [...d].reduce((t, [k, p]) => (k < s || (orEqual && k === s) ? t + p : t), 0);
  return dists.map((d, i) =>
    [...d].reduce((t, [s, p]) => t + p * dists.reduce((q, o, j) => (j === i ? q : q * below(o, s, j > i)), 1), 0));
}

/**
 * Who the AI sends in against the player's active Pokémon, with chances, or null when there's no choice.
 * `leaving`: the Pokémon going out (it can't be picked); defaults to the one out now. `allowed`: only these can
 * be picked (the hard switch's own check).
 */
export function switchInPrediction(b: Battle, leaving: number = b.opponent, allowed?: number[]): SwitchInPrediction | null {
  // Double battles (sheet, Double Battles tab): the AI's first slot looks at your first slot, the second at your
  // second; the partner already out can't be sent in. If your Pokémon in that slot is gone, it looks at the other.
  let partner: number | undefined;
  if (b.doubles) {
    const aiSlot = leaving === b.opponent2 ? 1 : 0;
    partner = aiSlot === 0 ? b.opponent2 : (b.emptyFoe ? undefined : b.opponent);
    const own = [b.emptyPlayer ? undefined : b.active, b.emptyPlayer2 ? undefined : b.active2];
    const facing = [own[aiSlot], own[1 - aiSlot]].find((i) => i !== undefined && b.team[i] && b.team[i].hp > 0);
    if (facing === undefined) return null;
    b = { ...b, active: facing, emptyPlayer: false, opponent: leaving };
  }
  const options = b.foes.map((m, i) => (m && m.hp > 0 && i !== leaving && i !== partner && (!allowed || allowed.includes(i)) ? i : -1)).filter((i) => i >= 0);
  if (!options.length) return null;
  const blank = (reason: string): SwitchInPrediction => ({ chances: [], scores: [], reason });
  if (!b.team[b.active] || b.team[b.active].hp <= 0) return blank('Your Pokémon isn’t chosen yet.');
  const ms: Matchup[] = [];
  for (const i of options) {
    let m: Matchup | { error: string };
    try {
      m = matchupOf(b, i);
    } catch {
      m = { error: 'can’t be worked out' };
    }
    if ('error' in m) return blank(`${b.foes[i].species}: ${m.error}.`);
    ms.push(m);
  }
  // Only the open questions that matter here get both readings.
  const survivesMatters = ms.some((m) => m.playerSurvives || m.aiSurvives);
  const readings: Reading[] = [];
  for (const trFaster of b.trickRoom ? [true, false] : [true])
    for (const survives of survivesMatters ? [true, false] : [false]) readings.push({ trFaster, survives });
  const perReading = readings.map((r) => winOdds(ms.map((m) => scoreOdds(m, r, !!b.trickRoom))));
  const round = (x: number) => Math.round(x * 1e9) / 1e9;
  const chances: Chance[] = options.map((index, k) => ({
    index,
    species: ms[k].species,
    min: round(Math.min(...perReading.map((w) => w[k]))),
    max: round(Math.max(...perReading.map((w) => w[k]))),
  }));
  const scores: Score[] = options.map((index, k) => {
    const all = readings.flatMap((r) => [...scoreOdds(ms[k], r, !!b.trickRoom).keys()]);
    const m = ms[k];
    const outMin = m.out[0][0], outMax = m.out[m.out.length - 1][0];
    const inMin = m.taken[0][0], inMax = m.taken[m.taken.length - 1][0];
    const why = [
      b.trickRoom ? 'speed under Trick Room unclear' : m.fasterPlain ? 'faster' : 'slower',
      outMin >= m.playerHP ? 'OHKOs you' : outMax >= m.playerHP ? 'OHKO depends on the roll' : 'no OHKO',
      inMin >= m.aiHP ? 'is OHKO’d' : inMax >= m.aiHP ? 'may be OHKO’d' : 'not OHKO’d',
    ].join(', ');
    return { index, species: m.species, min: Math.min(...all), max: Math.max(...all), why };
  });
  const certain = chances.find((c) => c.min >= 1 - 1e-9);
  return { chances, scores, ...(certain ? { sure: certain.index } : {}) };
}

/** "62%", "20–37%"; under 1% shows as "<1%". */
export function chanceText(c: Chance): string {
  const pct = (x: number) => (x > 0 && x < 0.005 ? '<1' : String(Math.round(x * 100)));
  return c.min === c.max || pct(c.min) === pct(c.max) ? `${pct(c.max)}%` : `${pct(c.min)}–${pct(c.max)}%`;
}
