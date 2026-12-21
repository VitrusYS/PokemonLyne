// Moves that switch Pokémon mid-turn: the user's own pivots (U-turn, Volt Switch, Flip Turn,
// Parting Shot, Teleport, Baton Pass) and the moves that drag the target out (Roar, Whirlwind,
// Dragon Tail, Circle Throw). Who comes in is part of the planned action: `switchIndex` for the
// user's replacement, `forcedIndex` for the Pokémon dragged in (the game picks it at random).
import { moveEffects } from './moveEffects';
import { CONFUSION_BITS } from './actionChance';
import { FOCUS_ENERGY_BIT } from './changeMoves';
import { ESCAPE_BIT } from './faintMoves';
import { applyBoosts } from './statusActions';
import { generation, type Battle, type Mon } from './engine';

type Side = 'player' | 'foe';
const name = (m: Mon) => m.nickname || m.species;

/** The user switches out after this move (U-turn, Volt Switch, Parting Shot, Baton Pass …). */
export const selfSwitches = (move: string) => !!moveEffects(move)?.selfSwitch;
/** This move drags the target out and a random benched Pokémon comes in. */
export const forcesSwitch = (move: string) => !!moveEffects(move)?.forceSwitch;

/** Roster indexes of the living Pokémon that can come in on this side. */
export function benchOf(b: Battle, side: Side): number[] {
  const roster = side === 'player' ? b.team : b.foes;
  const active = side === 'player' ? b.active : b.opponent;
  // Double battles: the partner out isn't on the bench either.
  const partner = b.doubles ? (side === 'player' ? b.active2 : b.opponent2) : undefined;
  return roster.flatMap((m, i) => (i !== active && i !== partner && m && m.hp > 0 ? [i] : []));
}

/** Only Live knows a battle is wild; elsewhere a lone foe is treated as a trainer's last Pokémon. */
const wildBattle = (b: Battle) => b.liveInfo?.battleType === 'wild';

/** Why the target can't be dragged out, or '' when it can. */
export function dragBlocked(b: Battle, move: string, target: Mon): string {
  if (target.ability === 'Suction Cups') return 'Suction Cups';
  if (target.ability === 'Guard Dog') return 'Guard Dog';
  if (target.ingrained) return 'Ingrain';
  if (move === 'Roar' && target.ability === 'Soundproof') return 'Soundproof';
  return '';
}

/** Status moves that switch: Roar, Whirlwind, Parting Shot, Teleport and Baton Pass. The switch itself happens in the turn. */
export function switchMoveAction(b: Battle, side: Side, move: string): string[] | undefined {
  const own = side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  const target = side === 'player' ? b.foes[b.opponent] : b.team[b.active];
  const other: Side = side === 'player' ? 'foe' : 'player';
  switch (move) {
    case 'Roar':
    case 'Whirlwind': {
      const why = dragBlocked(b, move, target);
      if (why) return [`${move} failed: ${why}`];
      if (wildBattle(b)) return [`${move}: the battle ends · a wild Pokémon that wasn't caught is a failed encounter`];
      if (!benchOf(b, other).length) return [`${move} failed: no Pokémon left to come in`];
      return [`${name(target)} is dragged out`];
    }
    case 'Parting Shot':
      if (target.ability === 'Soundproof') return ['Parting Shot failed: Soundproof'];
      return applyBoosts(b, target, own, { atk: -1, spa: -1 }, true, side === 'player' ? 'foeSide' : 'playerSide');
    case 'Teleport':
    case 'Baton Pass':
      if (move === 'Teleport' && wildBattle(b)) return ['Teleport: the battle ends · a wild Pokémon that wasn\'t caught is a failed encounter'];
      if (!benchOf(b, side).length) return [`${move} failed: no Pokémon left to switch in`];
      return [move === 'Baton Pass' ? `${name(own)} passes its stat changes and effects on` : `${name(own)} teleports back`];
  }
  return undefined;
}

/** Whether a switching status move worked, from the texts it produced. */
export const switchMoveWorked = (move: string, texts: string[]) => {
  if (texts.some((t) => /failed|battle ends|^Blocked/.test(t))) return false;
  // Parting Shot switches only when it lowers a stat (Gen 7+).
  if (move === 'Parting Shot') return texts.some((t) => /\(now -?\d\)/.test(t) && !/^\w+: /.test(t));
  return true;
};

const PASSED_KEYS = [
  'confusionTurnsRemaining',
  'confusionTurnsElapsed',
  'substituteHp',
  'aquaRing',
  'ingrained',
  'magnetRiseTurnsRemaining',
  'telekinesisTurnsRemaining',
  'embargoTurnsRemaining',
  'healBlockTurnsRemaining',
  'perishCount',
] as const;
/** Same bit as statusActions' CURSED_BIT; kept here so the two modules don't import each other. */
const CURSED_BIT = 1 << 28;
// A function, not a constant: these modules import each other, so the bits aren't set yet at load time.
const passedBits = () => CONFUSION_BITS | FOCUS_ENERGY_BIT | ESCAPE_BIT | CURSED_BIT;

/** What Baton Pass hands to the next Pokémon. Read it before the switch. */
export function batonState(b: Battle, side: Side) {
  const own = side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  const effects = side === 'player' ? b.playerSide : b.foeSide;
  const kept: Partial<Mon> = {};
  for (const key of PASSED_KEYS) if (own[key] !== undefined) (kept as any)[key] = own[key];
  return {
    boosts: { ...own.boosts },
    accuracy: own.accuracy ?? 0,
    evasion: own.evasion ?? 0,
    kept,
    bits: (own.volatileStatus ?? 0) & passedBits(),
    seeded: !!effects?.isSeeded,
    substitute: !!effects?.isSubstitute,
  };
}

/** Puts the passed state on the Pokémon that came in; entry changes (Download, Sticky Web) stack on top. */
export function applyBaton(b: Battle, side: Side, passed: ReturnType<typeof batonState>): string {
  const m = side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  const effects = side === 'player' ? b.playerSide : b.foeSide;
  const clamp = (n: number) => Math.max(-6, Math.min(6, n));
  const boosts = { ...m.boosts };
  for (const [stat, n] of Object.entries(passed.boosts)) (boosts as any)[stat] = clamp(((boosts as any)[stat] || 0) + (n || 0));
  m.boosts = boosts;
  m.accuracy = clamp((m.accuracy ?? 0) + passed.accuracy);
  m.evasion = clamp((m.evasion ?? 0) + passed.evasion);
  Object.assign(m, passed.kept);
  m.volatileStatus = ((m.volatileStatus ?? 0) | passed.bits) >>> 0;
  if (effects) {
    if (passed.seeded) effects.isSeeded = true;
    if (passed.substitute) effects.isSubstitute = true;
  }
  const changes = Object.entries(m.boosts).filter(([, n]) => n).map(([s, n]) => `${s === 'spa' ? 'SpA' : s === 'spd' ? 'SpD' : s[0].toUpperCase() + s.slice(1)} ${n > 0 ? '+' : ''}${n}`);
  const extras = [
    passed.substitute && 'Substitute',
    passed.kept.confusionTurnsRemaining !== undefined || passed.bits & CONFUSION_BITS ? 'confusion' : '',
    passed.bits & FOCUS_ENERGY_BIT && 'Focus Energy',
    passed.seeded && 'Leech Seed',
    passed.bits & CURSED_BIT && 'Curse',
    passed.kept.perishCount !== undefined && 'Perish Song',
    passed.kept.aquaRing && 'Aqua Ring',
    passed.kept.ingrained && 'Ingrain',
  ].filter(Boolean);
  const all = [...changes, ...extras];
  return `${name(m)} receives ${all.length ? all.join(', ') : 'no stat changes'} · Baton Pass`;
}

/**
 * The battle as Pursuit sees it when `target`'s side switches out: the Pursuit user's move has double
 * power and hits the Pokémon that is leaving, before the switch (turnOrder/resolveTurn do the same).
 */
export function pursuitOnSwitch(b: Battle, user: 'player' | 'foe' = 'foe'): Battle {
  const roster = user === 'player' ? b.team : b.foes;
  const index = user === 'player' ? b.active : b.opponent;
  const m = roster[index];
  const base = m?.moveEdits?.Pursuit?.basePower ?? generation(b.mode).moves.get('pursuit' as any)?.basePower ?? 40;
  const doubled = { ...m, moveEdits: { ...m?.moveEdits, Pursuit: { ...m?.moveEdits?.Pursuit, basePower: base * 2 } } };
  const next = roster.map((x, i) => (i === index ? doubled : x));
  return user === 'player' ? { ...b, team: next } : { ...b, foes: next };
}
