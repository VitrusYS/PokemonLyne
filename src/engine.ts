import * as standard from '@smogon/calc';
import type { GameLocation } from './location';
import { genderOf } from './gender';
import moveCatalog from './data/move-effects.json';
import * as rnb from '../vendor/run-and-bun/src/adaptable';
import { Generations as RnbGenerations } from '../vendor/run-and-bun/src/data';
import { getFinalSpeed as rnbSpeed } from '../vendor/run-and-bun/src/mechanics/util';
import { getFinalSpeed as standardSpeed } from '@smogon/calc/dist/mechanics/util';

export const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'] as const;
export type Stat = (typeof STATS)[number];

export type Mon = {
  id: string;
  species: string;
  nickname: string;
  level: number;
  ability: string;
  abilityOn: boolean;
  item: string;
  nature: string;
  hp: number;
  status: string;
  moves: string[];
  /** Current PP when imported from a live game snapshot. */
  pp?: number[];
  /** Persistent source identity; PC position is separate from ownership. */
  sourceId?: string;
  pcSlot?: { box: number; slot: number };
  isEgg?: boolean;
  /** From the personality value when read from the game, or chosen in the calculator. */
  gender?: 'M' | 'F' | 'N';
  dead?: boolean;
  accuracy?: number;
  evasion?: number;
  volatileStatus?: number;
  currentTypes?: string[];
  battleStats?: Record<Stat, number>;
  baseStats?: Record<Stat, number>;
  moveEdits?: Record<string, {basePower?: number; type?: string; category?: string}>;
  itemSuppressed?: boolean;
  catchRate?: number;
  isUltraBeast?: boolean;
  sleepTurnsElapsed?: number;
  sleepTurnsRemaining?: number;
  confusionTurnsRemaining?: number;
  /** Confused with a counter nobody read (inflicted in a planned turn): confused actions so far. */
  confusionTurnsElapsed?: number;
  trappingTurnsRemaining?: number;
  trappingMove?: string;
  encoreTurnsRemaining?: number;
  encoreMove?: string;
  toxicCounter?: number;
  disableTurnsRemaining?: number;
  disabledMove?: string;
  tauntTurnsRemaining?: number;
  /** Torment: can't use the same move twice in a row; ends on switching out. Planned turns only. */
  tormented?: boolean;
  /** Heal Block: no healing and no moves that heal. Planned turns only. */
  healBlockTurnsRemaining?: number;
  /** Yawn: drowsy; falls asleep when this reaches 0 at the end of a turn (2 → 1 → asleep). Planned turns only. */
  yawnTurnsRemaining?: number;
  /** Aqua Ring and Ingrain: 1/16 HP back at the end of each turn; Ingrain also keeps it in. Planned turns only. */
  /** Ability before Worry Seed, Skill Swap and similar changed it; it returns on the next switch-in. */
  originalAbility?: string;
  /** Transform: what it copied, and its own moves and PP, which come back on its next switch-in. Planned turns only. */
  /** Imprison: the opponent can't use moves this Pokémon also knows while it stays in. Planned turns only. */
  imprisoning?: boolean;
  /** Mimic: the slot it took over and Mimic's PP; Mimic comes back on the next switch-in. Planned turns only. */
  mimicked?: { slot: number; pp?: number };
  transformed?: { species: string; moves: string[]; pp?: number[] };
  aquaRing?: boolean;
  /** Perish Song: the game's perish count (3, 2, 1, 0); it faints at the end of the turn it is 0. Planned turns only. */
  perishCount?: number;
  ingrained?: boolean;
  /** No Retreat: it can't switch out until it faints. Planned turns only. */
  noRetreat?: boolean;
  /** Grudge: a move that knocks this Pokémon out before it moves again loses all its PP. */
  grudge?: boolean;
  /** Substitute's HP when it was made in a planned turn; unknown for one read from the game. */
  substituteHp?: number;
  /** Stockpile: how many times (1–3) and the Defense and Sp. Def stages it actually added. Planned turns only. */
  stockpile?: { count: number; def: number; spd: number };
  /** Magnet Rise and Telekinesis: turns left off the ground. Planned turns only. */
  magnetRiseTurnsRemaining?: number;
  telekinesisTurnsRemaining?: number;
  /** Embargo: turns left without its held item (itemSuppressed is set meanwhile). Planned turns only. */
  embargoTurnsRemaining?: number;
  /** Tar Shot: Fire moves hit it twice as hard until it switches out. */
  tarShot?: boolean;
  /** Miracle Eye: Psychic moves hit it even if it is Dark type, until it switches out. */
  miracleEyed?: boolean;
  /** Electrify: its move this turn becomes Electric type. Planned turns only. */
  electrified?: boolean;
  /** Powder: a Fire move it uses this turn fails and hurts it for 1/4 of its max HP. Planned turns only. */
  powdered?: boolean;
  /** Forest's Curse or Trick-or-Treat: the type added on top of its own (also in currentTypes). */
  addedType?: string;
  /** Octolock: can't escape and loses 1 Defense and Sp. Def stage each turn while the user stays in. */
  octolocked?: boolean;
  /** Roost used this turn by a Flying type: the types to give back when the turn ends. */
  roost?: { types?: string[] };
  choiceMove?: string;
  firstTurn?: boolean;
  previousMove?: string;
  /** The move a calling move (Sleep Talk, Metronome…) turned into, valid while previousMove is `via`. */
  calledBy?: { via: string; move: string };
  protectPreviousTwo?: boolean;
  /** Protecting moves in a row that worked (planned turns); see protect.ts. */
  protectStreak?: number;
  previousItem?: string;
  ivs: Record<Stat, number>;
  evs: Record<Stat, number>;
  boosts: Record<Stat, number>;
  teraType: string;
  hits?: Record<string, number>;
};

export type Battle = {
  entryReport?: { side: 'player' | 'foe'; species: string; events: string[]; warnings: string[] };
  liveInfo?: {
    updating?: boolean;
    readiness?: 'action' | 'moves' | 'bag' | 'party' | 'processing' | 'unknown';
    session: string;
    saveKey?: string;
    observedArea?: string;
    location?: GameLocation;
    sequence: number;
    phase: string;
    unknown: string[];
    warnings: string[];
    trainerCandidates?: string[];
    battleType?: 'wild' | 'trainer' | 'unknown';
    /** Double battles: team/foes index of the second active Pokémon on each side. */
    partners?: { player?: number; foe?: number };
    /** Retained party evidence from the observed battle exit, separate from live opponents. */
    ending?: { battleType: 'wild' | 'trainer' | 'unknown'; team: Mon[]; foes: Mon[] };
  };
  turn?: number;
  effectTurns?: Record<string, number>;
  emptyPlayer?: boolean;
  emptyFoe?: boolean;
  mode: string;
  team: Mon[];
  foes: Mon[];
  box?: Mon[];
  pc?: {
    status: 'complete' | 'unavailable';
    currentBox?: number;
    boxes?: { index: number; name: string; wallpaper: number }[];
    reason?: string;
  };
  trainerName?: string;
  active: number;
  opponent: number;
  weather: string;
  terrain: string;
  doubles: boolean;
  trickRoom: boolean;
  gravity: boolean;
  magicRoom?: boolean;
  wonderRoom?: boolean;
  /** Mud Sport / Water Sport: Electric / Fire moves have about 1/3 power while they last. */
  mudSport?: boolean;
  /** Fairy Lock: nobody can switch out until the end of the next turn. */
  fairyLock?: boolean;
  /** Ion Deluge: Normal-type moves are Electric for the rest of this turn. */
  ionDeluge?: boolean;
  waterSport?: boolean;
  /** The last move anyone used in this battle (Copycat); unknown for positions read from Live. */
  lastMoveUsed?: string;
  playerSide: Record<string, any>;
  foeSide: Record<string, any>;
};
export const id = () => crypto.randomUUID();
export const clone = <T>(x: T): T => structuredClone(x);
export const statTable = (n: number) =>
  Object.fromEntries(STATS.map((s) => [s, n])) as Record<Stat, number>;
export const statWithModifier = (value: number, modifier: number) =>
  Math.max(1, Math.floor(value * (modifier >= 0 ? (2 + modifier) / 2 : 2 / (2 - modifier))));

export function engine(mode: string): any {
  return mode === 'rnb' ? { ...rnb, Generations: RnbGenerations } : standard;
}

export function generation(mode: string): any {
  return engine(mode).Generations.get(mode === 'rnb' ? 8 : Number(mode));
}

export const names = (
  mode: string,
  kind: 'species' | 'moves' | 'items' | 'abilities' | 'natures',
) =>
  [...generation(mode)[kind]]
    .map((x: any) => x.name)
    .sort((a: string, b: string) => a.localeCompare(b));

export function makeMon(species = 'Swampert', mode = 'rnb', overrides: Partial<Mon> = {}): Mon {
  const data = generation(mode).species.get(standard.toID(species));
  return {
    id: id(),
    species,
    nickname: '',
    level: 50,
    ability: data?.abilities?.[0] || '',
    abilityOn: false,
    item: '',
    nature: 'Serious',
    hp: 100,
    status: '',
    moves: ['Tackle', '', '', ''],
    ivs: statTable(31),
    evs: statTable(0),
    boosts: statTable(0),
    teraType: '',
    ...overrides,
  };
}

export function pokemon(mon: Mon, mode: string): any {
  const lib = engine(mode),
    gen = generation(mode);
  if (!gen.species.get(standard.toID(mon.species)))
    throw new Error(`${mon.species} is not available in this ruleset.`);
  const p = new lib.Pokemon(gen, mon.species, {
    level: mon.level,
    ability: mon.ability || undefined,
    abilityOn: mon.abilityOn,
    item: mon.item,
    nature: mon.nature,
    status: mon.status,
    toxicCounter:
      mon.status === 'tox' && mon.toxicCounter !== undefined && mon.ability !== 'Poison Heal'
        ? Math.min(15, mon.toxicCounter + 1)
        : 0,
    ivs: mon.ivs,
    evs: mon.evs,
    boosts: mon.boosts,
    moves: mon.moves.filter(Boolean),
    teraType: mon.teraType || undefined,
    // Unknown gender counts as genderless so Rivalry stays neutral instead of assuming male.
    gender: genderOf(mon) ?? 'N',
    overrides: mon.baseStats ? {baseStats: mon.baseStats} : undefined,
  });
  // Keep authoritative battle types/stats through calculator-internal clones.
  // Editing set inputs explicitly removes these optional live overrides.
  if (mode === 'rnb' && (mon.currentTypes || mon.battleStats || mon.itemSuppressed)) {
    const applyOverrides = (target: any): any => {
      if (mon.currentTypes) {
        target.types = [...mon.currentTypes];
        target.species.types = [...mon.currentTypes];
      }
      if (mon.battleStats) {
        target.rawStats = { ...mon.battleStats };
        target.stats = { ...mon.battleStats };
      }
      if (mon.itemSuppressed) target.item = '';
      const originalClone = target.clone.bind(target);
      target.clone = () => {
        const copy = applyOverrides(originalClone());
        copy.originalCurHP = target.originalCurHP;
        return copy;
      };
      return target;
    };
    applyOverrides(p);
  }
  p.originalCurHP = Math.max(0, Math.round((p.maxHP() * mon.hp) / 100));
  return p;
}

const IDENTIFIED = 1 << 29;
const holds = (m: Mon, item: string) => m.item === item && !m.itemSuppressed && m.ability !== 'Klutz';

/** Magnet Rise or Telekinesis keeps it off the ground (Gravity and an Iron Ball still pull it down). */
export function lifted(b: Battle, m: Mon): boolean {
  return !b.gravity && !holds(m, 'Iron Ball') && !!(m.magnetRiseTurnsRemaining || m.telekinesisTurnsRemaining);
}

/**
 * Type multiplier the damage calculator can't see: Tar Shot doubles Fire damage, and an added
 * third type (Forest's Curse, Trick-or-Treat) counts like any other type.
 */
export function extraEffectiveness(b: Battle, attacker: Mon, defender: Mon, moveType: string): { factor: number; reasons: string[] } {
  let factor = 1;
  const reasons: string[] = [];
  if (defender.tarShot && moveType === 'Fire') {
    factor *= 2;
    reasons.push('Tar Shot doubles Fire damage');
  }
  const chart = generation(b.mode).types.get(standard.toID(moveType));
  for (const type of (defender.currentTypes ?? []).slice(2)) {
    let n = chart?.effectiveness?.[type] ?? 1;
    const seesGhost = attacker.ability === 'Scrappy' || (defender.volatileStatus ?? 0) & IDENTIFIED;
    if (n === 0 && type === 'Ghost' && ['Normal', 'Fighting'].includes(moveType) && seesGhost) n = 1;
    if (n !== 1) {
      factor *= n;
      reasons.push(`added ${type} type: ${n}×`);
    }
  }
  return { factor, reasons };
}

/** Mud Sport weakens Electric moves and Water Sport Fire moves (base power × 1352/4096). */
export function sportWeakens(b: Battle, moveType: string): string | undefined {
  if (b.mudSport && moveType === 'Electric') return 'Mud Sport';
  if (b.waterSport && moveType === 'Fire') return 'Water Sport';
}
const ATE_ABILITIES = ['Aerilate', 'Pixilate', 'Refrigerate', 'Galvanize'];
/** Moves whose power the calculator works out itself, so a base power override does nothing. */
const COMPUTED_POWER = ['Electro Ball', 'Eruption', 'Heat Crash', 'Heavy Slam', 'Low Kick', 'Grass Knot', 'Fling', 'Natural Gift', 'Weather Ball', 'Return', 'Frustration'];

const healingMove = (name: string) =>
  !!(moveCatalog.moves as Record<string, { flags?: Record<string, number> }>)[name.toLowerCase().replace(/[^a-z0-9]/g, '')]?.flags?.heal;

/** Availability annotation; damage calculations stay editable for hypothetical planning. */
export function moveRestriction(
  mon: Mon,
  mode: string,
  name: string,
  slot = mon.moves.indexOf(name),
  opponent?: Mon,
): string | undefined {
  if (slot >= 0 && mon.pp?.[slot] === 0) return 'No PP';
  if (opponent?.imprisoning && name !== 'Struggle' && opponent.moves.includes(name)) return 'Imprisoned';
  if (mon.disableTurnsRemaining && mon.disabledMove === name) return 'Disabled';
  if (mon.encoreTurnsRemaining && mon.encoreMove && mon.encoreMove !== name) return 'Encore';
  if (mon.tormented && name !== 'Struggle' && mon.previousMove === name) return 'Tormented';
  if (mon.healBlockTurnsRemaining && healingMove(name)) return 'Heal Blocked';
  if (
    mon.choiceMove &&
    ['Choice Band', 'Choice Specs', 'Choice Scarf'].includes(mon.item) &&
    mon.ability !== 'Klutz' &&
    mon.choiceMove !== name
  )
    return 'Choice lock';
  if (mon.tauntTurnsRemaining) {
    const lib = engine(mode);
    const move = new lib.Move(generation(mode), name);
    if (move.category === 'Status') return 'Taunted';
  }
}

export type Damage = {
  move: string;
  type: string;
  category: string;
  min: number;
  max: number;
  minPercent: number;
  maxPercent: number;
  rolls: number[];
  description: string;
  ko: string;
  hits?: number;
  note?: string;
  error?: string;
};

export function damage(b: Battle, side: 'player' | 'foe', moveName: string, crit = false): Damage {
  const empty: Damage = {
    move: moveName,
    type: 'Normal',
    category: 'Status',
    min: 0,
    max: 0,
    minPercent: 0,
    maxPercent: 0,
    rolls: [],
    description: '',
    ko: '',
  };
  try {
    if (b.liveInfo?.warnings.length)
      return {
        ...empty,
        category: 'Manual',
        note: 'Live data needs review: ' + b.liveInfo.warnings.join(' '),
      };
    if (b.emptyPlayer || b.emptyFoe)
      return {
        ...empty,
        category: 'Manual',
        note: 'Choose both active Pokémon to calculate this position.',
      };
    const lib = engine(b.mode),
      gen = generation(b.mode);
    if (!gen.moves.get(standard.toID(moveName))) throw new Error(`Unknown move: ${moveName}`);
    const player = pokemon(b.team[b.active], b.mode),
      foe = pokemon(b.foes[b.opponent], b.mode);
    const a = side === 'player' ? player : foe,
      d = side === 'player' ? foe : player;
    if (a.originalCurHP === 0 || d.originalCurHP === 0)
      throw new Error('A Pokémon has fainted. Select a living Pokémon.');
    if (['Bide', 'Counter', 'Mirror Coat', 'Metal Burst'].includes(moveName))
      return {
        ...empty,
        category: 'Manual',
        note: `${moveName} depends on damage received earlier. Record that damage and its conditions in the node notes; no automatic damage is assumed.`,
      };
    const mon = side === 'player' ? b.team[b.active] : b.foes[b.opponent],
      target = side === 'player' ? b.foes[b.opponent] : b.team[b.active];
    // Miracle Eye: a Psychic move hits a Dark type as if it weren't Dark.
    if (target.miracleEyed && !mon.electrified) {
      const type = mon.moveEdits?.[moveName]?.type ?? gen.moves.get(standard.toID(moveName))?.type;
      const types = d.types as string[];
      if (type === 'Psychic' && types.includes('Dark')) {
        const seen = clone(b);
        const t = side === 'player' ? seen.foes[seen.opponent] : seen.team[seen.active];
        const rest = types.filter((x) => x !== 'Dark');
        t.currentTypes = rest.length ? rest : ['Normal'];
        delete t.miracleEyed;
        const r = damage(seen, side, moveName, crit);
        return { ...r, note: [r.note, 'Miracle Eye: Psychic moves hit Dark types.'].filter(Boolean).join(' ') };
      }
    }
    // Lucky Chant on the defender's side stops critical hits.
    // Ion Deluge turns Normal moves Electric (after -ate abilities, which change the type first).
    const deluged =
      b.ionDeluge && gen.moves.get(standard.toID(moveName))?.type === 'Normal' && !ATE_ABILITIES.includes(a.ability as string);
    // Electrify turns the target's move this turn Electric, whatever its type.
    const edits = deluged || mon.electrified ? { ...mon.moveEdits?.[moveName], type: 'Electric' as const } : mon.moveEdits?.[moveName];
    const move = new lib.Move(gen, moveName, {
      isCrit: crit && !(side === 'player' ? b.foeSide : b.playerSide)?.isLuckyChant,
      ability: a.ability,
      item: a.item,
      species: a.name,
      hits: mon.hits?.[moveName],
      overrides: edits,
    });
    const field = new lib.Field({
      gameType: b.doubles ? 'Doubles' : 'Singles',
      weather: b.weather || undefined,
      terrain: b.terrain || undefined,
      isTrickRoom: b.trickRoom,
      isGravity: b.gravity,
      isMagicRoom: b.magicRoom,
      isWonderRoom: b.wonderRoom,
      attackerSide: side === 'player' ? b.playerSide : b.foeSide,
      defenderSide: side === 'player' ? b.foeSide : b.playerSide,
    });
    let result = lib.calculate(gen, a, d, move, field);
    // Mud Sport / Water Sport cut the base power; moves with computed power scale the damage instead.
    const sport = result.move.category !== 'Status' ? sportWeakens(b, result.move.type) : undefined;
    let sportFactor = 1;
    if (sport && !COMPUTED_POWER.includes(moveName) && result.move.bp > 0) {
      const weakened = new lib.Move(gen, moveName, {
        isCrit: move.isCrit,
        ability: a.ability,
        item: a.item,
        species: a.name,
        hits: mon.hits?.[moveName],
        overrides: { ...edits, basePower: Math.max(1, Math.round((result.move.bp * 1352) / 4096)) },
      });
      result = lib.calculate(gen, a, d, weakened, field);
    } else if (sport) sportFactor = 1352 / 4096;
    const resolved = result.move;
    const hits = Math.max(1, resolved.hits || 1);
    // The R&B fork returns per-hit ranges; Smogon 0.10 returns total damage.
    const multiplier = b.mode === 'rnb' ? hits : 1;
    if (resolved.type === 'Ground' && resolved.category !== 'Status' && moveName !== 'Thousand Arrows' && lifted(b, target))
      return {
        ...empty,
        type: resolved.type,
        category: resolved.category,
        hits,
        note: `${target.nickname || target.species} is off the ground (${target.magnetRiseTurnsRemaining ? 'Magnet Rise' : 'Telekinesis'}): Ground moves miss it.`,
      };
    // Tar Shot and an added third type scale the final damage; the calculator only knows two types.
    const extra = extraEffectiveness(b, mon, target, resolved.type);
    if (sportFactor !== 1) extra.factor *= sportFactor;
    if (sport) extra.reasons.push(`${sport}: ${resolved.type} moves have about 1/3 power`);
    const scale = (n: number) => Math.floor(n * extra.factor);
    const [baseMin, baseMax] = result.range().map((n: number) => scale(n));
    const min = baseMin * multiplier,
      max = baseMax * multiplier;
    let rolls: number[] = [];
    if (typeof result.damage === 'number') rolls = [scale(result.damage) * multiplier];
    else if (Array.isArray(result.damage) && typeof result.damage[0] === 'number')
      rolls = result.damage.map((n: number) => scale(n) * multiplier);
    else if (Array.isArray(result.damage)) {
      // Multi-hit rolls are convolutions, not a uniform min/max spread.
      let dist = new Map<number, number>([[0, 1]]);
      for (const hit of result.damage) {
        const next = new Map<number, number>();
        for (const [total, weight] of dist)
          for (const n of hit)
            next.set(total + scale(n), (next.get(total + scale(n)) || 0) + weight / hit.length);
        dist = next;
      }
      rolls = [...dist.keys()].sort((a, b) => a - b);
    }
    let ko = '';
    try {
      // The calculator's KO chance doesn't include the extra multiplier.
      if (extra.factor === 1) ko = result.kochance().text || '';
    } catch {}
    let description = '';
    try {
      description = result.desc();
    } catch {
      description = `${resolved.name}: ${min}–${max} damage.`;
    }
    return {
      ...empty,
      type: resolved.type,
      category: resolved.category,
      min,
      max,
      minPercent: (min / d.maxHP()) * 100,
      maxPercent: (max / d.maxHP()) * 100,
      rolls,
      description,
      ko,
      hits,
      note:
        [
          hits > 1 ? `${hits} hits, assuming all connect. Range bars show total damage bounds, not outcome probabilities.` : '',
          extra.reasons.length ? `${extra.reasons.join(' · ')}.` : '',
        ].filter(Boolean).join(' ') || undefined,
    };
  } catch (e) {
    return { ...empty, error: e instanceof Error ? e.message : String(e) };
  }
}

export function applyDamage(battle: Battle, side: 'player' | 'foe', amount: number): Battle {
  if (battle.emptyPlayer || battle.emptyFoe)
    throw new Error('Choose both active Pokémon before applying damage.');
  const b = clone(battle),
    target = side === 'player' ? b.foes[b.opponent] : b.team[b.active];
  const p = pokemon(target, b.mode),
    remaining = Math.max(0, p.originalCurHP - amount);
  target.hp = (remaining / p.maxHP()) * 100;
  return b;
}

export function battleSpeeds(b: Battle): [number, number] {
  if (b.emptyPlayer || b.emptyFoe) return [NaN, NaN];
  try {
    const lib = engine(b.mode),
      gen = generation(b.mode),
      p = pokemon(b.team[b.active], b.mode),
      f = pokemon(b.foes[b.opponent], b.mode);
    const field = new lib.Field({
      weather: [p.ability, f.ability].some((a) => ['Air Lock', 'Cloud Nine'].includes(a))
        ? undefined
        : b.weather || undefined,
      terrain: b.terrain || undefined,
      attackerSide: b.playerSide,
      defenderSide: b.foeSide,
    });
    const speed = b.mode === 'rnb' ? rnbSpeed : standardSpeed;
    return [speed(gen, p, field, field.attackerSide), speed(gen, f, field, field.defenderSide)];
  } catch {
    return [NaN, NaN];
  }
}

export const MATCHUP_COLORS: Record<string, string> = {
  counter: '#31b6de',
  wall: '#6578e0',
  ohko: '#a5e642',
  maybe: '#e3d951',
  danger: '#efa354',
  dead: '#e66e70',
  both: '#76da55',
  bothMaybe: '#e6be65',
  winRisk: '#b4d855',
  riskWin: '#eea965',
  neutral: '#809390',
  unknown: '#809390',
};

export function matchup(b: Battle) {
  const [ps, fs] = battleSpeeds(b),
    out = b.team[b.active].moves.filter(Boolean).map((m) => damage(b, 'player', m)),
    incoming = b.foes[b.opponent].moves.filter(Boolean).map((m) => damage(b, 'foe', m));
  const speed = ps === fs ? 'tie' : ps > fs !== !!b.trickRoom ? 'fast' : 'slow';
  const uncertain =
    [...out, ...incoming].some((r) => r.error || r.category === 'Manual') ||
    !out.length ||
    !incoming.length;
  const damaging = (r: Damage) => !r.error && r.category !== 'Manual' && r.category !== 'Status';
  const pMax = Math.max(0, ...out.filter(damaging).map((r) => r.max)),
    fMax = Math.max(0, ...incoming.filter(damaging).map((r) => r.max));
  let pHP = 0,
    fHP = 0;
  try {
    pHP = pokemon(b.team[b.active], b.mode).originalCurHP;
    fHP = pokemon(b.foes[b.opponent], b.mode).originalCurHP;
  } catch {}
  const pKO = out.some((r) => damaging(r) && r.min >= fHP && fHP > 0)
    ? 2
    : pMax >= fHP && fHP > 0
      ? 1
      : 0;
  const fKO = incoming.some((r) => damaging(r) && r.min >= pHP && pHP > 0)
    ? 2
    : fMax >= pHP && pHP > 0
      ? 1
      : 0;
  let code = 'neutral',
    label = 'No OHKO shown';
  if (uncertain || !Number.isFinite(ps) || !pHP || !fHP) {
    code = 'unknown';
    label = 'Check matchup';
  } else if (fMax * 3 < pHP && pMax / fHP > fMax / pHP) {
    code = pKO ? 'counter' : 'wall';
    label = pKO ? 'Hard counter' : 'Walls';
  } else if (pKO === 2 && fKO === 2) {
    code = 'both';
    label = 'Both always OHKO';
  } else if (pKO === 1 && fKO === 1) {
    code = 'bothMaybe';
    label = 'Both might OHKO';
  } else if (pKO === 2 && fKO === 1) {
    code = 'winRisk';
    label = 'Always OHKOs · may be OHKO’d';
  } else if (pKO === 1 && fKO === 2) {
    code = 'riskWin';
    label = 'Might OHKO · is always OHKO’d';
  } else if (fKO === 2) {
    code = 'dead';
    label = 'Always gets OHKO’d';
  } else if (fKO === 1) {
    code = 'danger';
    label = 'Might get OHKO’d';
  } else if (pKO === 2) {
    code = 'ohko';
    label = 'Always OHKOs';
  } else if (pKO === 1) {
    code = 'maybe';
    label = 'Might OHKO';
  }
  return { code, label, color: MATCHUP_COLORS[code], speed, playerSpeed: ps, foeSpeed: fs };
}

export function moveOrder(b: Battle, playerMove: string, foeMove: string): string {
  if (b.emptyPlayer || b.emptyFoe) return 'Choose both active Pokémon';
  try {
    const gen = generation(b.mode),
      p = b.team[b.active],
      f = b.foes[b.opponent];
    const priority = (m: Mon, name: string) => {
      const data = gen.moves.get(standard.toID(name));
      if (!data) throw Error();
      let n = data.priority || 0;
      if (m.ability === 'Prankster' && data.category === 'Status') n++;
      if (m.ability === 'Gale Wings' && data.type === 'Flying' && (gen.num === 6 || m.hp === 100))
        n++;
      if (
        m.ability === 'Triage' &&
        [
          'Draining Kiss',
          'Drain Punch',
          'Giga Drain',
          'Recover',
          'Roost',
          'Synthesis',
          'Moonlight',
          'Morning Sun',
          'Life Dew',
        ].includes(name)
      )
        n += 3;
      return n;
    };
    const pp = priority(p, playerMove),
      fp = priority(f, foeMove),
      [ps, fs] = battleSpeeds(b);
    if (!Number.isFinite(ps) || !Number.isFinite(fs)) return 'Check Pokémon stats';
    if (
      [p, f].some(
        (m) =>
          ['Quick Claw', 'Custap Berry', 'Lagging Tail', 'Full Incense'].includes(m.item) ||
          ['Stall', 'Quick Draw'].includes(m.ability),
      )
    )
      return 'Order depends on item / ability activation';
    if (pp !== fp) return `${pp > fp ? p.species : f.species} first · priority ${pp} vs ${fp}`;
    if (ps === fs) return 'Speed tie · either can move first';
    const playerFirst = b.trickRoom ? ps < fs : ps > fs;
    return `${playerFirst ? p.species : f.species} first${b.trickRoom ? ' · Trick Room' : ''} · priority ${pp}`;
  } catch {
    return 'Select both moves to compare order';
  }
}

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
