import * as standard from '@smogon/calc';
import type { GameLocation } from './location';
import { genderOf } from './gender';
import moveCatalog from './data/move-effects.json';
import * as rnb from '../vendor/run-and-bun/src/adaptable';
import { Generations as RnbGenerations } from '../vendor/run-and-bun/src/data';
import { getFinalSpeed as rnbSpeed } from '../vendor/run-and-bun/src/mechanics/util';
import { getFinalSpeed as standardSpeed } from '@smogon/calc/dist/mechanics/util';
import { RNB_RULES } from './rnbRules';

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
  /**
   * Times in a row its last move was used before (expansion sameMoveTurns): what the next use of the same move
   * counts for Echoed Voice and the Metronome item. Planned turns only; Live doesn't read it.
   */
  sameMoveTurns?: number;
  /** Gulp Missile: Cramorant holds an Arrokuda (Gulping, above half HP) or a Pikachu (Gorging) after Surf or Dive. */
  gulp?: 'Gulping' | 'Gorging';
  /** Smack Down / Thousand Arrows knocked it to the ground until it switches out (STATUS3_SMACKED_DOWN). */
  smackedDown?: boolean;
  /** Planned binding of unknown length (4 or 5 turns): planned as 5 until the player picks an early end. */
  trappingUnsure?: boolean;
  /** Binding set in a planned turn: who holds it (it ends when that Pokémon leaves) and whether it has a Binding Band. */
  trappedBy?: { id: string; band: boolean };
  encoreTurnsRemaining?: number;
  encoreMove?: string;
  toxicCounter?: number;
  disableTurnsRemaining?: number;
  disabledMove?: string;
  tauntTurnsRemaining?: number;
  /** Throat Chop: end-of-turn countdown (2 when hit) during which sound moves fail. Planned turns only. */
  throatChopTurns?: number;
  /** Moves used since it came in (Last Resort). Undefined when unknown (Live). Planned turns only. */
  usedMoves?: string[];
  /** Bide: turns left before it unleashes, and the damage stored since it started. Planned turns only. */
  bide?: { turns: number; stored: number };
  /** A stat rose this turn (Burning Jealousy). Planned turns only. */
  statsRose?: boolean;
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
  /** Double battles: Leech Seed on this Pokémon, and the slot (0/1) on the other side its HP goes to. Planned turns only. */
  seededBy?: 0 | 1;
  ingrained?: boolean;
  /** Neutralizing Gas is out: the ability this Pokémon had before it stopped working (it returns when the gas is gone). */
  gasAbility?: string;
  /** Illusion: the species it looks like until a damaging hit breaks it. */
  illusion?: string;
  /** No Retreat: it can't switch out until it faints. Planned turns only. */
  noRetreat?: boolean;
  /** Laser Focus: turns left (2 when used) in which its moves are critical hits. Planned turns only. */
  laserFocusTurns?: number;
  /** Rollout / Ice Ball streak: hits in a row so far (1–4 lock the move). Planned turns only. */
  rollout?: { move: string; count: number };
  /** Outrage / Thrash / Petal Dance lock (see rampageMoves.ts); `left` is unknown right after the first use. Planned turns only. */
  rampage?: { move: string; left?: number };
  /** Its last move failed or didn't affect the target (not a miss or a block): Stomping Tantrum doubles. Planned turns only. */
  lastMoveFailed?: boolean;
  /** Defense Curl was used since it came in: Rollout and Ice Ball have double power. */
  defenseCurl?: boolean;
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
  /** Two-turn move charged last action (Solar Beam, Fly…); it is released on the next one. Planned turns only. */
  chargingMove?: string;
  firstTurn?: boolean;
  previousMove?: string;
  /** The move a calling move (Sleep Talk, Metronome…) turned into, valid while previousMove is `via`. */
  calledBy?: { via: string; move: string };
  protectPreviousTwo?: boolean;
  /** Protecting moves in a row that worked (planned turns); see protect.ts. */
  protectStreak?: number;
  previousItem?: string;
  /** Transient: Sticky Web lowered its Speed as it came in (Eject Pack switches it out right after the switch). */
  entryStatFell?: boolean;
  /**
   * Whether it has eaten a berry this battle, any berry including a resist berry or one taken with
   * Bug Bite/Pluck (Belch needs one; it stays after switching). Unknown in positions read from Live.
   */
  ateBerry?: boolean;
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
    /** Live followed this fight from its first turn, so a Pokémon not marked as having eaten a berry hasn't. */
    berriesTracked?: boolean;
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
  /** Field effects of this battle that planned turns don't simulate (Run & Bun's permanent Magma Storm …). */
  fieldNotes?: string[];
  /** Run & Bun's Groudon room (Magma Hideout): permanent Magma Storm on every Pokémon of the player's side. */
  playerMagmaStorm?: boolean;
  /** Double battles, transient: a move aimed at the user's own partner is being resolved (the partner sits on the foe side of the view). */
  allyView?: boolean;
  /** Double battles, transient: a spread self-KO move is still hitting its targets; `heldSelfKO` marks that its user faints after. */
  holdSelfKO?: boolean;
  heldSelfKO?: boolean;
  /** Double battles, transient: a spread move is still hitting its targets; its once-per-move user effects wait here. */
  /** Double battles, transient: Dragon Darts is hitting each opponent once. */
  dartsSplit?: boolean;
  spreadMove?: { selfBoosts?: Record<string, number>; lifeOrb?: boolean; throatSpray?: boolean };
  /**
   * Set by startOfBattle on the battle as it starts: what the leads' entry effects changed, so picking another lead
   * before the first turn can redo them (restartLeads in rnbFields). Only valid while `turn` is still this one.
   */
  battleStart?: { trainerId?: string; turn: number; field: Record<string, unknown>; mons: Record<string, Record<string, unknown>> };
  active: number;
  opponent: number;
  /** Double battles: team / foes index of the second Pokémon out on each side (none when it fainted with no one left). */
  active2?: number;
  opponent2?: number;
  /** Double battles: the second slot fainted and a replacement has to be chosen. */
  emptyPlayer2?: boolean;
  emptyFoe2?: boolean;
  /** Planned double turns: this hit of a spread move has only one target (no 0.75×). Transient. */
  oneTarget?: boolean;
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


/** Run & Bun's Soul Dew: Latias and Latios get +1 Sp. Atk and Sp. Def stage (Mechanic Changes), not Gen 7's ×1.2. */
function soulDewBoosts(mon: Mon, mode: string): Record<Stat, number> {
  if (mode !== 'rnb' || mon.item !== 'Soul Dew' || mon.itemSuppressed || mon.ability === 'Klutz' || !/^Lati(as|os)\b/.test(mon.species)) return mon.boosts;
  const up = (n = 0) => Math.min(6, n + 1);
  return { ...mon.boosts, spa: up(mon.boosts?.spa), spd: up(mon.boosts?.spd) };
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
    boosts: soulDewBoosts(mon, mode),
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
  return !b.gravity && !holds(m, 'Iron Ball') && !m.smackedDown && !!(m.magnetRiseTurnsRemaining || m.telekinesisTurnsRemaining);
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

const CHOICE_ITEMS = ['Choice Band', 'Choice Specs', 'Choice Scarf'];
/** A Choice item (working: no Klutz or Embargo) or Gorilla Tactics keeps the Pokémon on its first move. */
export function choiceLocks(mon: Mon): boolean {
  if (mon.ability === 'Gorilla Tactics') return true;
  return CHOICE_ITEMS.includes(mon.item) && mon.ability !== 'Klutz' && !mon.embargoTurnsRemaining && !mon.itemSuppressed;
}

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
  if (mon.throatChopTurns && (moveCatalog as any).moves[name.toLowerCase().replace(/[^a-z0-9]/g, '')]?.flags?.sound) return 'Throat Chop';
  if (mon.choiceMove && choiceLocks(mon) && mon.choiceMove !== name) return 'Choice lock';
  const vest = mon.item === 'Assault Vest' && mon.ability !== 'Klutz' && !mon.embargoTurnsRemaining && !mon.itemSuppressed;
  if (mon.tauntTurnsRemaining || (vest && name !== 'Me First')) {
    const lib = engine(mode);
    const move = new lib.Move(generation(mode), name);
    if (move.category === 'Status') return mon.tauntTurnsRemaining ? 'Taunted' : 'Assault Vest';
  }
}

export type Damage = {
  move: string;
  type: string;
  category: string;
  min: number;
  max: number;
  /** The middle (8th of 16) roll; multi-hit: the middle roll of each hit added up. */
  mid?: number;
  /** Each possible damage with its chance (sums to 1): the 16 rolls, or a multi-hit move's totals. */
  rollOdds?: [damage: number, chance: number][];
  minPercent: number;
  maxPercent: number;
  rolls: number[];
  description: string;
  ko: string;
  hits?: number;
  note?: string;
  error?: string;
};

/**
 * `order`: whether the attacker acts before ('first') or after ('last') the target this turn, when a
 * planned turn knows it (Payback, Bolt Beak, Fishious Rend, Analytic); otherwise the calculator guesses from Speed.
 */
/** One-hit KO moves. */
export const OHKO_MOVES = ['Fissure', 'Guillotine', 'Horn Drill', 'Sheer Cold'];
export function damage(b: Battle, side: 'player' | 'foe', moveName: string, crit = false, order?: 'first' | 'last'): Damage {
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
      timesUsedWithMetronome: mon.previousMove === moveName ? mon.sameMoveTurns : undefined,
      overrides: order ? ({ ...edits, turnOrder: order } as any) : edits,
    });
    const field = new lib.Field({
      // A spread move that has only one target left does full damage (no 0.75×).
      gameType: b.doubles && !b.oneTarget ? 'Doubles' : 'Singles',
      weather: b.weather || undefined,
      terrain: b.terrain || undefined,
      isTrickRoom: b.trickRoom,
      // A smacked-down target is grounded: Ground moves hit it as under Gravity (Flying type, Levitate).
      isGravity: b.gravity || (!!target.smackedDown && move.type === 'Ground'),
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
      timesUsedWithMetronome: mon.previousMove === moveName ? mon.sameMoveTurns : undefined,
        overrides: { ...edits, ...(order ? { turnOrder: order } : {}), basePower: Math.max(1, Math.round((result.move.bp * 1352) / 4096)) } as any,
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
    let min = baseMin * multiplier,
      max = baseMax * multiplier;
    let rolls: number[] = [];
    const middle = (list: number[]) => list[Math.floor((list.length - 1) / 2)];
    let mid: number | undefined;
    let weighted: Map<number, number> | undefined;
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
      weighted = new Map([...dist].map(([n, w]) => [n * multiplier, w]));
      mid = (result.damage as number[][]).reduce((sum, hit) => sum + scale(middle([...hit].sort((x, y) => x - y))), 0) * multiplier;
    }
    // Psywave: the calculator deals exactly the user's level, but the game rolls level × (50–150)% —
    // pokeemerald-expansion Cmd_psywavedamageeffect, Gen 6+ formula: level × (random 0–100 + 50) / 100.
    const psywave = resolved.name === 'Psywave' && max > 0;
    if (psywave) {
      rolls = Array.from({ length: 101 }, (_, r) => Math.floor((a.level * (r + 50)) / 100));
      [min, max] = [rolls[0], rolls[100]];
    }
    // One-hit KO moves (expansion Cmd_tryKO, Gen 7+): no effect on a higher-level target, through Sturdy (Mold Breaker
    // ignores it), Sheer Cold on Ice types, or a type / Levitate / Air Balloon immunity; otherwise the hit takes all the
    // target's HP. Accuracy (30% + the level difference) isn't simulated: a planned turn assumes the hit, a miss is a pick.
    let ohkoNote = '';
    if (b.mode === 'rnb' && OHKO_MOVES.includes(resolved.name)) {
      const types = d.types as string[];
      const chart = gen.types.get(standard.toID(resolved.type) as any)?.effectiveness as Record<string, number> | undefined;
      const breaks = ['Mold Breaker', 'Teravolt', 'Turboblaze'].includes(a.ability as string);
      const why =
        types.some((t) => chart?.[t] === 0) ? 'it doesn\'t affect the target'
        : resolved.name === 'Sheer Cold' && types.includes('Ice') ? 'Ice types aren\'t affected by Sheer Cold'
        : resolved.type === 'Ground' && ((d.ability === 'Levitate' && !breaks) || (target.item === 'Air Balloon' && !target.itemSuppressed)) ? 'the target isn\'t on the ground'
        : d.level > a.level ? 'the target is a higher level'
        : d.ability === 'Sturdy' && !breaks ? 'Sturdy stops one-hit KO moves'
        : '';
      if (why) return { ...empty, type: resolved.type, category: resolved.category, hits: 1, note: `${resolved.name} has no effect: ${why}.` };
      min = max = d.originalCurHP;
      rolls = [max];
      weighted = undefined;
      mid = max;
      ohkoNote = `${resolved.name} knocks the target out if it hits (${Math.min(100, 30 + a.level - d.level)}% chance to hit) · planned as a hit.`;
    }
    if (mid === undefined) mid = rolls.length ? middle(rolls) : Math.floor((min + max) / 2);
    const rollOdds: [number, number][] = weighted
      ? [...weighted].sort((x, y) => x[0] - y[0])
      : rolls.length
        ? rolls.map((n) => [n, 1 / rolls.length] as [number, number])
        : [[max, 1]];
    let ko = '';
    try {
      // The calculator's KO chance doesn't include the extra multiplier.
      if (extra.factor === 1 && !psywave && !ohkoNote) ko = result.kochance().text || '';
    } catch {}
    let description = '';
    try {
      description = psywave ? `Psywave: ${min}–${max} damage (random 50–150% of the user's level).` : ohkoNote || result.desc();
    } catch {
      description = `${resolved.name}: ${min}–${max} damage.`;
    }
    return {
      ...empty,
      type: resolved.type,
      category: resolved.category,
      min,
      max,
      mid,
      rollOdds,
      minPercent: (min / d.maxHP()) * 100,
      maxPercent: (max / d.maxHP()) * 100,
      rolls,
      description,
      ko,
      hits,
      note:
        [
          hits > 1 ? `${hits} hits, assuming all connect. Range bars show total damage bounds, not outcome probabilities.` : '',
          ohkoNote,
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
      if (m.ability === 'Gale Wings' && data.type === 'Flying' && (gen.num === 6 || m.hp === 100 || (b.mode === 'rnb' && RNB_RULES.galeWingsAnyHP)))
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
    // Priority brackets come first; items and abilities only reorder within one bracket.
    if (pp !== fp) return `${pp > fp ? p.species : f.species} first · priority ${pp} vs ${fp}`;
    if (
      [p, f].some(
        (m) =>
          ['Quick Claw', 'Custap Berry', 'Lagging Tail', 'Full Incense'].includes(m.item) ||
          ['Stall', 'Quick Draw'].includes(m.ability),
      )
    )
      return 'Order depends on item / ability activation';
    if (ps === fs) return 'Speed tie · either can move first';
    const playerFirst = b.trickRoom ? ps < fs : ps > fs;
    return `${playerFirst ? p.species : f.species} first${b.trickRoom ? ' · Trick Room' : ''} · priority ${pp}`;
  } catch {
    return 'Select both moves to compare order';
  }
}

// Showdown-style team text import/export lives in teamText.ts.
export { parseTeam, exportTeam } from './teamText';
