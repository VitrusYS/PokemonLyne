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
// The sheet doesn't say which damage roll the AI uses or how a few details are measured, so every
// condition is worked out as a range (best and worst case over all rolls and readings). A Pokémon is
// only named as the AI's choice when it wins in every case; otherwise the player picks.
import { battleSpeeds, damage, pokemon, type Battle, type Damage } from './engine';

export type Score = { index: number; species: string; min: number; max: number; why: string };
export type SwitchInPrediction =
  | { sure: true; index: number; scores: Score[] }
  | { sure: false; candidates: number[]; scores: Score[]; reason: string };

type Range = [worst: boolean, best: boolean];
const both: Range = [false, true];

const damaging = (r: Damage) => !r.error && r.category !== 'Status' && r.category !== 'Manual' && r.max > 0;

/** Highest damage the attacker's moves can do, lowest and highest roll; null if a move can't be worked out. */
function bestHit(b: Battle, side: 'player' | 'foe'): { min: number; max: number } | null {
  const mon = side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  let min = 0,
    max = 0;
  for (const move of mon.moves.filter(Boolean)) {
    const r = damage(b, side, move);
    if (r.error) return null;
    // Counter, Mirror Coat, Bide …: no damage to work out beforehand; the AI's damage check gives them 0.
    if (!damaging(r)) continue;
    // The best move is the one with the highest roll in each case.
    min = Math.max(min, r.min);
    max = Math.max(max, r.max);
  }
  return { min, max };
}

/** Survives a hit it would otherwise not: Focus Sash / Sturdy at full HP, Disguise. Unknown to the sheet. */
function maySurvive(b: Battle, side: 'player' | 'foe', full: boolean) {
  const m = side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  return (full && (m.item === 'Focus Sash' || m.ability === 'Sturdy')) || m.ability === 'Disguise';
}

function scoreOne(b: Battle, index: number): Score | { error: string } {
  const mon = b.foes[index];
  const view: Battle = { ...b, opponent: index, emptyFoe: false } as Battle;
  const [ps, fs] = battleSpeeds(view);
  if (!Number.isFinite(ps) || !Number.isFinite(fs)) return { error: 'speed unknown' };
  // Trick Room may or may not change what "faster" means to the AI: unknown, so both.
  const faster: Range = b.trickRoom ? both : fs >= ps ? [true, true] : [false, false];
  const out = bestHit(view, 'foe'),
    taken = bestHit(view, 'player');
  if (!out || !taken) return { error: 'a move can’t be worked out' };
  const own = pokemon(b.team[b.active], b.mode),
    them = pokemon(mon, b.mode);
  const playerHP = own.originalCurHP,
    aiHP = them.originalCurHP;
  if (!playerHP || !aiHP) return { error: 'HP unknown' };
  const ohko: Range = [out.min >= playerHP && !maySurvive(view, 'player', playerHP === own.maxHP()), out.max >= playerHP];
  const ohkod: Range = [taken.min >= aiHP && !maySurvive(view, 'foe', aiHP === them.maxHP()), taken.max >= aiHP];
  // "More damage than it takes, in %": of current or of maximum HP, capped at 100% or not.
  const pct = (dmg: number, hp: number, max: number, cap: boolean) => {
    const p = (dmg / hp) * 100;
    return cap ? Math.min(100, p) : p;
  };
  const readings = [true, false].flatMap((cap) => [true, false].map((current) => ({ cap, current })));
  const more = (dealt: number, received: number) =>
    readings.map(({ cap, current }) =>
      pct(dealt, current ? playerHP : own.maxHP(), own.maxHP(), cap) > pct(received, current ? aiHP : them.maxHP(), them.maxHP(), cap));
  const moreBest = more(out.max, taken.min), moreWorst = more(out.min, taken.max);
  const moreDmg: Range = [moreWorst.every(Boolean), moreBest.some(Boolean)];

  // Worst case: every condition at its least favourable value for this Pokémon; best case: most favourable.
  const at = (k: 0 | 1) => {
    const f = faster[k], o = ohko[k], d = ohkod[1 - k], m = moreDmg[k];
    const species = mon.species.split('-')[0];
    if (species === 'Ditto') return 2;
    if (species === 'Wynaut' || species === 'Wobbuffet') return !f && d ? -1 : 2;
    if (f && o) return 5;
    if (!f && o && !d) return 4;
    if (f && m) return 3;
    if (!f && m) return 2;
    if (f) return 1;
    if (d) return -1;
    return 0;
  };
  const min = at(0), max = at(1);
  const why = [
    faster[0] === faster[1] ? (faster[0] ? 'faster' : 'slower') : 'faster or slower (Trick Room)',
    ohko[0] === ohko[1] ? (ohko[0] ? 'OHKOs you' : 'no OHKO') : 'OHKO depends on the roll',
    ohkod[0] === ohkod[1] ? (ohkod[0] ? 'is OHKO’d' : 'not OHKO’d') : 'may be OHKO’d',
  ].join(', ');
  return { index, species: mon.species, min: Math.min(min, max), max: Math.max(min, max), why };
}

/**
 * Who the AI sends in against the player's active Pokémon, or null when there's no choice to make.
 * `leaving`: the Pokémon that is going out (it can't be picked); defaults to the one out now.
 */
export function switchInPrediction(b: Battle, leaving: number = b.opponent): SwitchInPrediction | null {
  if (b.doubles) return null;
  const options = b.foes.map((m, i) => (m && m.hp > 0 && i !== leaving ? i : -1)).filter((i) => i >= 0);
  if (!options.length) return null;
  if (!b.team[b.active] || b.team[b.active].hp <= 0)
    return { sure: false, candidates: options, scores: [], reason: 'Your Pokémon isn’t chosen yet.' };
  const scores: Score[] = [];
  for (const i of options) {
    let s: Score | { error: string };
    try {
      s = scoreOne(b, i);
    } catch {
      s = { error: 'can’t be worked out' };
    }
    if ('error' in s) return { sure: false, candidates: options, scores, reason: `${b.foes[i].species}: ${s.error}.` };
    scores.push(s);
  }
  // A Pokémon is sure to be picked when its worst score beats every later one's best score and at least
  // ties every earlier one's best (ties go to the first in party order).
  const winner = scores.find((s) =>
    scores.every((o) => o === s || (o.index < s.index ? s.min > o.max : s.min >= o.max)));
  if (winner) return { sure: true, index: winner.index, scores };
  // Could be picked: in its best case it beats every other one's worst case (same tie rule).
  const candidates = scores
    .filter((s) => scores.every((o) => o === s || (o.index < s.index ? s.max > o.min : s.max >= o.min)))
    .map((s) => s.index);
  return { sure: false, candidates, scores, reason: 'Depends on the damage rolls.' };
}
