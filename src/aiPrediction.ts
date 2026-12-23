import { ESCAPE_BIT } from './faintMoves';
import { FOCUS_ENERGY_BIT } from './changeMoves';
import { CURSED_BIT } from './statusActions';
import { moveRestriction } from './engine';
import { chargingOf } from './chargeMoves';
import { lockedRampage } from './rampageMoves';
import { lockedRollout } from './rolloutMoves';
import { isConfused, INFATUATION_BITS, UPROAR_BITS } from './actionChance';
import { oppositeGenders } from './gender';
import { RNB_RULES } from './rnbRules';
import { belchUnusable } from './berryMoves';
import { generateMoveDist } from '../vendor/run-and-bun/src/ai';
import { type Battle, engine, generation, pokemon } from './engine';
import { assistChoices, copycatChoices, instructFails, mirrorMoveChoices } from './callMoves';
import { MUST_RECHARGE } from './activation';

export const AI_OPTIONS = {
  firstTurnOutAiOpt: 'Enemy is on its first turn out',
  playerFirstTurnOutAiOpt: 'Your Pokémon is on its first turn out',
  suckerPunchAiOpt: 'Enemy used Sucker Punch last turn',
  lastMonAiOpt: 'Enemy has only one Pokémon remaining',
  playerLastMonAiOpt: 'You have only one Pokémon remaining',
  playerCharmedOrConfusedAiOpt: 'Your Pokémon is infatuated or confused',
  tauntAiOpt: 'Your Pokémon is taunted',
  imprisonAiOpt: 'Your Pokémon is affected by Imprison',
  encoreAiOpt: 'Enemy has an incentive to use Encore',
  magnetRiseAiOpt: 'Enemy has Magnet Rise active',
  playerGroundedAiOpt: 'Your Pokémon was grounded by a move',
  protectIncentiveAiOpt: 'Enemy has an incentive to use Protect',
  protectDisincentiveAiOpt: 'Enemy has a disincentive to use Protect',
  protectLastAiOpt: 'Enemy used Protect last turn',
  protectLastTwoAiOpt: 'Enemy used Protect on the last two turns',
} as const;
const PROTECT_MOVES = ['Protect', 'Detect', "King's Shield", 'Spiky Shield', 'Baneful Bunker', 'Obstruct'];
/** Cursed, infatuated, under Perish Song, Leech Seeded or drowsy (Yawn): the conditions the AI's Protect scoring checks. */
const afflicted = (m: Battle['team'][number], side: Battle['playerSide']) =>
  !!((m.volatileStatus ?? 0) & (CURSED_BIT | INFATUATION_BITS)) || m.perishCount !== undefined || !!side?.isSeeded || !!m.yawnTurnsRemaining;
// Only derive options supported by the current roster or observed conditions.
export function automaticAIOptions(b: Battle): Record<string, boolean> {
  const own = b.team[b.active],
    enemy = b.foes[b.opponent];
  return {
    ...(own?.firstTurn !== undefined ? { playerFirstTurnOutAiOpt: own.firstTurn } : {}),
    ...(enemy?.firstTurn !== undefined ? { firstTurnOutAiOpt: enemy.firstTurn } : {}),
    ...(enemy?.previousMove !== undefined
      ? {
          suckerPunchAiOpt: enemy.previousMove === 'Sucker Punch',
          protectLastAiOpt: PROTECT_MOVES.includes(enemy.previousMove),
        }
      : {}),
    ...(enemy?.protectPreviousTwo !== undefined
      ? { protectLastTwoAiOpt: enemy.protectPreviousTwo }
      : {}),
    lastMonAiOpt: b.foes.filter((m) => m.hp > 0).length === 1,
    playerLastMonAiOpt: b.team.filter((m) => m.hp > 0).length === 1,
    ...(own?.tauntTurnsRemaining !== undefined ? { tauntAiOpt: !!own.tauntTurnsRemaining } : {}),
    // Only planned turns know about Magnet Rise; the reader doesn't, so it is never assumed off.
    ...(enemy?.magnetRiseTurnsRemaining ? { magnetRiseAiOpt: true } : {}),
    // Protect (AI Document 1.07): −2 when the AI is cursed, infatuated, under Perish Song, seeded or drowsy
    // (poison and burn are read by the model), +1 when your Pokémon is.
    ...(enemy && afflicted(enemy, b.foeSide) ? { protectDisincentiveAiOpt: true } : {}),
    ...(own && afflicted(own, b.playerSide) ? { protectIncentiveAiOpt: true } : {}),
    // Confusion from the decoded counter or the raw status2 bits; infatuation only from the bits.
    ...(own && (isConfused(own) || ((own.volatileStatus ?? 0) & INFATUATION_BITS))
      ? { playerCharmedOrConfusedAiOpt: true }
      : {}),
  };
}
export type PredictionSettings = {
  options: Record<string, boolean>;
  excluded: number[];
  acceptUnknown: boolean;
};
export type Prediction = {
  pending?: boolean;
  moves: { slot: number; name: string; probability: number; unavailable: boolean }[];
  warnings: string[];
};

// Known duplicate effects are scored as ineffective, not removed from the legal move list.
// Damaging secondary effects and refreshable/toggling mechanics are deliberately excluded.
export function repeatEffectOptions(b: Battle): Record<string, boolean> {
  const target = b.team[b.active];
  const failed: string[] = [];
  const known = (key: string) => !b.liveInfo?.unknown.includes(key);
  const side = b.playerSide,
    enemySide = b.foeSide;
  if (known('playerSide.isSR') && side.isSR) failed.push('Stealth Rock');
  if (known('playerSide.spikes') && side.spikes >= 3) failed.push('Spikes');
  if (known('playerSide.toxicSpikes') && side.toxicSpikes >= 2) failed.push('Toxic Spikes');
  if (known('playerSide.isStickyWeb') && side.isStickyWeb) failed.push('Sticky Web');
  for (const [key, move] of [
    ['isReflect', 'Reflect'],
    ['isLightScreen', 'Light Screen'],
    ['isAuroraVeil', 'Aurora Veil'],
    ['isTailwind', 'Tailwind'],
    ['isSafeguard', 'Safeguard'],
    ['isMist', 'Mist'],
    ['isLuckyChant', 'Lucky Chant'],
  ] as const)
    if (known('foeSide.' + key) && enemySide[key]) failed.push(move);
  if (target?.tauntTurnsRemaining) failed.push('Taunt');
  if (target?.encoreTurnsRemaining) failed.push('Encore');
  if (target?.disableTurnsRemaining) failed.push('Disable');
  if (target?.tormented) failed.push('Torment');
  if (target?.healBlockTurnsRemaining) failed.push('Heal Block');
  if (target?.yawnTurnsRemaining) failed.push('Yawn');
  if (target?.embargoTurnsRemaining) failed.push('Embargo');
  if (target?.telekinesisTurnsRemaining) failed.push('Telekinesis');
  if (target?.octolocked) failed.push('Octolock');
  if (target && isConfused(target))
    failed.push('Confuse Ray', 'Supersonic', 'Sweet Kiss', 'Teeter Dance');
  const user = b.foes[b.opponent];
  if (user?.aquaRing) failed.push('Aqua Ring');
  if (user?.noRetreat) failed.push('No Retreat');
  if (user?.moves.includes('Stuff Cheeks') && !/ Berry$/.test(user.item)) failed.push('Stuff Cheeks');
  if (user?.stockpile?.count === 3) failed.push('Stockpile');
  if (user?.moves.includes('Swallow') && !user.stockpile?.count && !b.liveInfo) failed.push('Swallow');
  if (user?.moves.includes('Nightmare') && target && target.status !== 'slp' && target.ability !== 'Comatose') failed.push('Nightmare');
  if (user?.moves.includes('Belly Drum') && (user.boosts.atk === 6 || user.hp <= 50)) failed.push('Belly Drum');
  if (known('gravity') && b.gravity) failed.push('Gravity');
  if (known('terrain') && b.terrain) failed.push(`${b.terrain} Terrain`);
  if (user?.ingrained) failed.push('Ingrain');
  if (enemySide?.wishTurns) failed.push('Wish');
  if (user?.previousMove === 'Destiny Bond' && !(b.mode === 'rnb' && RNB_RULES.destinyBondRepeats)) failed.push('Destiny Bond');
  if (user?.imprisoning) failed.push('Imprison');
  if (user?.moves.includes('Burn Up') && !((user.currentTypes ?? pokemon(user, b.mode).types) as string[]).includes('Fire')) failed.push('Burn Up');
  if (user?.transformed || target?.transformed) failed.push('Transform');
  if (user?.moves.includes('Mirror Move') && !mirrorMoveChoices(b, 'foe').length) failed.push('Mirror Move');
  if (user?.moves.includes('Assist') && !assistChoices(b, 'foe').length) failed.push('Assist');
  if (user?.moves.includes('Copycat') && !copycatChoices(b, 'foe').length) failed.push('Copycat');
  if (user && (user.volatileStatus ?? 0) & FOCUS_ENERGY_BIT) failed.push('Focus Energy');
  // Moves that do nothing in this position: single-battle-only failures and missing targets.
  // Only listed when the enemy knows them, so the option list stays short.
  const knows = (move: string) => !!user?.moves.includes(move);
  const fails = (move: string, why: boolean) => {
    if (why && knows(move)) failed.push(move);
  };
  for (const move of ['After You', 'Quash', 'Ally Switch', 'Helping Hand', 'Follow Me', 'Rage Powder', 'Spotlight', 'Aromatic Mist', 'Coaching']) fails(move, true);
  fails('Fairy Lock', known('fairyLock') && !!b.fairyLock);
  fails('Purify', !!target && !target.status);
  fails('Corrosive Gas', !!target && !target.item);
  for (const move of ['Gear Up', 'Magnetic Flux']) fails(move, !!user && !['Plus', 'Minus'].includes(user.ability));
  fails('Magic Powder', !!target && (pokemon(target, b.mode).types as string[]).join() === 'Psychic');
  const grass = !!target && !!user && [user, target].some((m) => (pokemon(m, b.mode).types as string[]).includes('Grass'));
  for (const move of ['Flower Shield', 'Rototiller']) fails(move, !!target && !!user && !grass);
  fails('Conversion 2', !!target && !target.previousMove);
  fails('Instruct', !!target && !!instructFails(target, !!((target.volatileStatus ?? 0) & MUST_RECHARGE)));
  if (target && (target.volatileStatus ?? 0) & ESCAPE_BIT) failed.push('Mean Look', 'Block', 'Spider Web');
  if (target?.perishCount !== undefined && user?.perishCount !== undefined) failed.push('Perish Song');
  if (target && user) {
    // Gen 8: Attract and Captivate need known opposite genders (unknown isn't counted as failure).
    // Run & Bun: both ignore gender; only Oblivious stops them.
    const notOpposite = oppositeGenders(user, target) === false || target.ability === 'Oblivious';
    const blocked = RNB_RULES.infatuationIgnoresGender ? target.ability === 'Oblivious' : notOpposite;
    if (blocked || (target.volatileStatus ?? 0) & INFATUATION_BITS) failed.push('Attract');
    if (blocked) failed.push('Captivate');
  }
  if (known('playerSide.isSeeded') && side.isSeeded) failed.push('Leech Seed');
  if (known('foeSide.isSubstitute') && enemySide.isSubstitute) failed.push('Substitute');
  if (target && user && ((target.volatileStatus ?? 0) & UPROAR_BITS || (user.volatileStatus ?? 0) & UPROAR_BITS))
    failed.push('Spore', 'Sleep Powder', 'Hypnosis', 'Sing', 'Grass Whistle', 'Lovely Kiss', 'Dark Void', 'Yawn');
  if (target?.status)
    failed.push(
      'Thunder Wave',
      'Stun Spore',
      'Glare',
      'Will-O-Wisp',
      'Toxic',
      'Poison Powder',
      'Poison Gas',
      'Spore',
      'Sleep Powder',
      'Hypnosis',
      'Sing',
      'Grass Whistle',
      'Lovely Kiss',
      'Dark Void',
      'Yawn',
    );
  // Rest cures the user's status; Protect can repeat, and Trick Room toggles.
  return Object.fromEntries(failed.map((move) => ['knownFailure:' + move, true]));
}

// Include meaningful battle state, but not the continuously incrementing feed sequence.
export function predictionKey(b: Battle) {
  const { liveInfo, ...state } = b;
  return JSON.stringify({
    ...state,
    liveInfo: liveInfo && {
      session: liveInfo.session,
      phase: liveInfo.phase,
      battleType: liveInfo.battleType,
      unknown: liveInfo.unknown,
      warnings: liveInfo.warnings,
    },
  });
}

/** The inputs of the AI model for the Pokémon out (the enemy's moves against your Pokémon and back). */
export function aiInputs(b: Battle, settings: PredictionSettings, gameType: 'Singles' | 'Doubles' = 'Singles') {
  if (b.mode !== 'rnb') throw new Error('Enemy AI estimates are only available for Run & Bun.');
  if (b.liveInfo?.battleType === 'wild')
    throw new Error('Trainer AI predictions do not apply to wild encounters.');
  if (b.emptyPlayer || b.emptyFoe || !b.team[b.active] || !b.foes[b.opponent])
    throw new Error('Select both active Pokémon.');
  if (b.liveInfo?.warnings.length) throw new Error(b.liveInfo.warnings.join(' '));
  const unknown = b.liveInfo?.unknown.filter((k) => k !== 'enemyChoice') ?? [];
  if (unknown.length && !settings.acceptUnknown)
    throw new Error('Confirm the assumptions for unknown live conditions first.');
  const own = b.team[b.active],
    enemy = b.foes[b.opponent];
  if (own.hp <= 0 || enemy.hp <= 0) throw new Error('Choose living active Pokémon.');
  // A charged two-turn move is released without a choice; a rampage or Rollout streak repeats its move.
  const charging = chargingOf(enemy) ?? lockedRampage(enemy)?.move ?? lockedRollout(enemy);
  const slots = enemy.moves
    .map((name, slot) => ({
      name,
      slot,
      unavailable:
        (!!charging && name !== charging) ||
        (enemy.pp?.[slot] === 0 && name !== charging) ||
        settings.excluded.includes(slot) ||
        !!moveRestriction(enemy, b.mode, name, slot, own) ||
        (name === 'Belch' && belchUnusable(b, enemy)),
    }))
    .filter((m) => m.name);
  const available = slots.filter((m) => !m.unavailable);
  if (!available.length)
    throw new Error('No usable enemy moves. Struggle and forced actions are not predicted.');
  if (new Set(available.map((m) => m.name)).size !== available.length)
    throw new Error('Duplicate enemy moves are not supported by the upstream predictor.');
  const lib = engine('rnb'),
    gen = generation('rnb');
  const buildMon = (mon: typeof own) => {
    const p = pokemon(mon, 'rnb');
    // Upstream AI expects Move objects on Pokémon, unlike the regular damage API.
    p.moves = mon.moves
      .filter(Boolean)
      .map(
        (name) =>
          new lib.Move(gen, name, { ability: p.ability, item: p.item, species: mon.species }),
      );
    return p;
  };
  const results = (side: 'player' | 'foe', moves: string[]) =>
    moves.map((name) => {
      const attacker = buildMon(side === 'player' ? own : enemy),
        defender = buildMon(side === 'player' ? enemy : own);
      const move = new lib.Move(gen, name, {
        ability: attacker.ability,
        item: attacker.item,
        species: attacker.name,
      });
      const field = new lib.Field({
        gameType,
        weather: b.weather || undefined,
        terrain: b.terrain || undefined,
        isTrickRoom: b.trickRoom,
        isGravity: b.gravity,
        attackerSide: {
          ...(side === 'player' ? b.playerSide : b.foeSide),
          tspikes: (side === 'player' ? b.playerSide : b.foeSide).toxicSpikes || 0,
        },
        defenderSide: {
          ...(side === 'player' ? b.foeSide : b.playerSide),
          tspikes: (side === 'player' ? b.foeSide : b.playerSide).toxicSpikes || 0,
        },
      });
      return lib.calculate(gen, attacker, defender, move, field);
    });
  if (!own.moves.some(Boolean))
    throw new Error('Add your Pokémon’s moves so the AI can evaluate its threats.');
  return {
    unknown,
    slots,
    available,
    damageResults: [results('player', own.moves.filter(Boolean)), results('foe', available.map((m) => m.name))],
    options: { ...settings.options, ...automaticAIOptions(b), ...repeatEffectOptions(b) } as Record<string, any>,
  };
}

export function predictEnemyMoves(b: Battle, settings: PredictionSettings): Prediction {
  if (b.doubles) throw new Error('This is a double battle: doubles odds come from predictDoublesEnemyMoves.');
  const { unknown, slots, available, damageResults, options } = aiInputs(b, settings);
  const dist = generateMoveDist(damageResults, options);
  const sum = dist.reduce((a, n) => a + n, 0);
  // Some unsupported upstream cases lose probability mass. Do not disguise this by normalizing.
  if (
    dist.length !== available.length ||
    dist.some((n) => !Number.isFinite(n) || n < 0 || n > 1.00001) ||
    Math.abs(sum - 1) > 0.0001
  ) {
    throw new Error(
      'The upstream predictor could not produce a complete distribution for this position. No percentages are shown.',
    );
  }
  return {
    moves: slots.map((m) => ({
      ...m,
      probability: m.unavailable ? 0 : dist[available.findIndex((a) => a.slot === m.slot)],
    })),
    warnings: [
      'Estimate conditional on the enemy choosing a move. Switching, forced actions and hidden RNG are not predicted.',
      'Uses the bundled SylmarDev model. Its move-specific rules and multi-hit handling have known gaps; compatibility with this ROM’s exact AI is unverified.',
      'Unchecked history options are assumed false. Known move locks, duplicate effects, roster counts and player confusion are applied automatically. Other restrictions and history remain manual.',
      ...(unknown.length
        ? [
            'Some live field effects, temporary conditions or turn durations are unknown. This estimate uses the calculator values and manual history assumptions for them.',
          ]
        : []),
    ],
  };
}
