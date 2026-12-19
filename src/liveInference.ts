// Live can't read Safeguard, Mist, Yawn drowsiness, an activated Flash Fire or an eaten berry from game
// memory. They are worked out from what Live does see between two settled updates of the same fight:
// which moves lost PP (were used), which items vanished and how HP changed. Only clear cases count;
// anything doubtful stays unknown. Unburden isn't needed: Live reads the doubled Speed directly.
import { engine, generation, type Battle, type Mon } from './engine';
import moveFacts from './data/move-rng.json';
import { sameFight } from './liveHold';

type Side = 'player' | 'foe';
type SideMemo = { safeguardFrom?: number; mistFrom?: number };
export type LiveMemo = {
  /** The last settled battle of this fight. */
  prev?: Battle;
  /** The fight was followed from its first turn, so nothing was missed before. */
  fromStart: boolean;
  sides: Record<Side, SideMemo>;
  /** Yawn on the Pokémon out on this side: the turn Yawn was used. */
  yawn: Partial<Record<Side, { id: string; turn: number }>>;
  /** Pokémon whose Flash Fire is on (side:id); cleared when they leave the field. */
  flashFire: string[];
  /** Pokémon that ate a berry this fight (side:id). */
  ate: string[];
  sequence?: number;
};

export const newMemo = (): LiveMemo => ({ fromStart: false, sides: { player: {}, foe: {} }, yawn: {}, flashFire: [], ate: [] });

const roster = (b: Battle, s: Side) => (s === 'player' ? b.team : b.foes);
const activeOf = (b: Battle, s: Side): Mon | undefined => roster(b, s)[s === 'player' ? b.active : b.opponent];
const key = (s: Side, m: Mon) => `${s}:${m.id ?? m.species}`;
const other = (s: Side): Side => (s === 'player' ? 'foe' : 'player');
const same = (a?: Mon, c?: Mon) => !!a && !!c && (a.id ?? a.species) === (c.id ?? c.species);
const factOf = (move: string) => (moveFacts as Record<string, { accuracy?: number }>)[move.toLowerCase().replace(/[^a-z0-9]/g, '')];
/** Can't miss: 100% accurate or never checks accuracy. */
const sureHit = (move: string) => {
  const a = factOf(move)?.accuracy;
  return a === 100 || a === 0;
};
const typeOf = (move: string): string => {
  try {
    return new (engine('rnb').Move)(generation('rnb'), move).type;
  } catch {
    return '';
  }
};

/** Moves each Pokémon on a side used between two updates: a move whose PP dropped. */
function usedMoves(prev: Battle, next: Battle, s: Side): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const m of roster(next, s)) {
    const before = roster(prev, s).find((p) => same(p, m));
    if (!before?.pp || !m.pp) continue;
    const used = m.moves.filter((mv, i) => mv && before.moves[i] === mv && (m.pp![i] ?? 0) < (before.pp![i] ?? 0));
    if (used.length) out.set(m.id ?? m.species, used);
  }
  return out;
}

const PROTECTS = ['Protect', 'Detect', "King's Shield", 'Spiky Shield', 'Baneful Bunker', 'Obstruct', 'Max Guard'];
const ITEM_TAKERS = ['Knock Off', 'Thief', 'Covet', 'Incinerate', 'Trick', 'Switcheroo', 'Corrosive Gas', 'Bestow'];
const SLEEPLESS = ['Insomnia', 'Vital Spirit', 'Sweet Veil', 'Comatose', 'Purifying Salt'];

/** Updates the memo from the next settled update of a fight. Returns the memo to keep. */
export function observe(memo: LiveMemo, next: Battle): LiveMemo {
  if (!next.liveInfo || next.liveInfo.updating || next.emptyFoe || next.emptyPlayer) return memo;
  if (memo.sequence === next.liveInfo.sequence) return memo;
  const prev = memo.prev;
  if (!prev || !sameFight(prev, next)) {
    const fresh = newMemo();
    fresh.fromStart = (next.turn ?? 0) <= 1;
    fresh.prev = next;
    fresh.sequence = next.liveInfo.sequence;
    return fresh;
  }
  const m: LiveMemo = { ...memo, sides: { player: { ...memo.sides.player }, foe: { ...memo.sides.foe } }, yawn: { ...memo.yawn }, flashFire: [...memo.flashFire], ate: [...memo.ate], prev: next, sequence: next.liveInfo.sequence };
  const turn = prev.turn ?? 0;
  const advanced = (next.turn ?? 0) > turn;
  for (const s of ['player', 'foe'] as Side[]) {
    const used = usedMoves(prev, next, s);
    const foeUsed = usedMoves(prev, next, other(s));
    const allFoe = [...foeUsed.values()].flat();
    const user = activeOf(prev, s);
    const userMoves = (user && used.get(user.id ?? user.species)) || [];
    const target = activeOf(prev, other(s)), targetNow = activeOf(next, other(s));
    if (advanced) {
      // Safeguard / Mist: 5 turns for the user's side, counting the turn it was used.
      if (userMoves.includes('Safeguard') && !(m.sides[s].safeguardFrom !== undefined && turn - m.sides[s].safeguardFrom < 5)) m.sides[s].safeguardFrom = turn;
      if (userMoves.includes('Mist') && !(m.sides[s].mistFrom !== undefined && turn - m.sides[s].mistFrom < 5)) m.sides[s].mistFrom = turn;
      // Defog clears the target's side; Court Change swaps the sides.
      if (userMoves.includes('Defog')) m.sides[other(s)] = {};
      // Yawn: only when nothing could have stopped it.
      if (userMoves.includes('Yawn') && target && same(target, targetNow) && !target.status && !targetNow!.status &&
          !SLEEPLESS.includes(target.ability) && !m.yawn[other(s)] &&
          !(s === 'player' ? prev.foeSide : prev.playerSide).isSubstitute &&
          !allFoe.some((mv) => PROTECTS.includes(mv)) && !safeguardUp(m, other(s), turn) &&
          !['Electric', 'Misty'].includes(prev.terrain))
        m.yawn[other(s)] = { id: target.id ?? target.species, turn };
      // Flash Fire: the holder stayed in, a sure-hit Fire move was used at it, and it lost no HP.
      if (target && same(target, targetNow) && target.ability === 'Flash Fire' && targetNow!.hp >= target.hp &&
          userMoves.some((mv) => typeOf(mv) === 'Fire' && sureHit(mv)) && !allFoe.some((mv) => PROTECTS.includes(mv)) &&
          !(s === 'player' ? prev.foeSide : prev.playerSide).isSubstitute) {
        const k = key(other(s), target);
        if (!m.flashFire.includes(k)) m.flashFire.push(k);
      }
    }
    // Eaten berries: a berry that vanished without being taken; Bug Bite / Pluck eat the target's berry.
    for (const mon of roster(next, s)) {
      const before = roster(prev, s).find((p) => same(p, mon));
      if (!before || !/ Berry$/.test(before.item) || mon.item) continue;
      const ownMoves = used.get(mon.id ?? mon.species) || [];
      if (ownMoves.some((mv) => ['Fling', 'Natural Gift', 'Trick', 'Switcheroo', 'Bestow'].includes(mv))) continue;
      if (allFoe.some((mv) => ITEM_TAKERS.includes(mv))) continue;
      const pecker = allFoe.some((mv) => mv === 'Bug Bite' || mv === 'Pluck') && activeOf(prev, other(s));
      const eater = pecker ? key(other(s), pecker) : key(s, mon);
      if (!m.ate.includes(eater)) m.ate.push(eater);
    }
    // Leaving the field ends drowsiness and Flash Fire.
    const now = activeOf(next, s);
    if (m.yawn[s] && (!now || (now.id ?? now.species) !== m.yawn[s]!.id || now.status)) delete m.yawn[s];
    m.flashFire = m.flashFire.filter((k) => !k.startsWith(s + ':') || (now && k === key(s, now)));
  }
  // Court Change after the rest, so it swaps what is now up.
  for (const s of ['player', 'foe'] as Side[]) {
    const u = activeOf(prev, s);
    if (advanced && u && (usedMoves(prev, next, s).get(u.id ?? u.species) || []).includes('Court Change'))
      m.sides = { player: m.sides.foe, foe: m.sides.player };
  }
  return m;
}

function safeguardUp(m: LiveMemo, s: Side, turn: number) {
  const from = m.sides[s].safeguardFrom;
  return from !== undefined && turn - from < 5;
}

/** The battle with what the memo knows applied. */
export function applyMemo(memo: LiveMemo, b: Battle): Battle {
  if (!b.liveInfo || !memo.prev || !sameFight(memo.prev, b)) return b;
  const turn = b.turn ?? 0;
  const next: Battle = {
    ...b,
    team: b.team.map((x) => ({ ...x })),
    foes: b.foes.map((x) => ({ ...x })),
    playerSide: { ...b.playerSide },
    foeSide: { ...b.foeSide },
    effectTurns: { ...b.effectTurns },
    liveInfo: { ...b.liveInfo },
  };
  const unknown = new Set(next.liveInfo!.unknown);
  for (const s of ['player', 'foe'] as Side[]) {
    const sideKey = s === 'player' ? 'playerSide' : 'foeSide';
    const field = next[sideKey] as Record<string, unknown>;
    for (const [flag, from] of [['isSafeguard', memo.sides[s].safeguardFrom], ['isMist', memo.sides[s].mistFrom]] as const) {
      // Used on turn t, it lasts through the end of turn t + 4.
      const left = from === undefined ? 0 : from + 5 - turn;
      field[flag] = left > 0;
      if (left > 0) next.effectTurns![`${sideKey}.${flag}`] = left;
      if (!memo.fromStart && !(left > 0)) unknown.add(`${sideKey}.${flag}`);
    }
    const out = activeOf(next, s);
    const y = memo.yawn[s];
    if (out && y && (out.id ?? out.species) === y.id && turn === y.turn + 1 && !out.status) out.yawnTurnsRemaining = 1;
    for (const mon of roster(next, s)) {
      if (memo.flashFire.includes(key(s, mon)) && mon === out) mon.abilityOn = true;
      if (memo.ate.includes(key(s, mon))) mon.ateBerry = true;
    }
  }
  next.liveInfo!.unknown = [...unknown];
  if (memo.fromStart) next.liveInfo!.berriesTracked = true;
  return next;
}
