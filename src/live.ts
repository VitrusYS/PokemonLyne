import { parseSaveIdentity, type SaveIdentity } from './saveIdentity';
import { parseGameLocation } from './location';
import { generation } from './engine';
import { type Battle, type Mon, makeMon, names, pokemon, STATS, statTable } from './engine';
import { recognizeTrainer } from './trainerRecognition';
import { SUBSTITUTE_BIT } from './volatileEffects';

// ROM IDs are deliberately not used as calculator/PokeAPI IDs.
const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/♀/g, 'f')
    .replace(/♂/g, 'm')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
const dictionaries = new Map<string, Map<string, string>>();
function canonical(
  value: unknown,
  kind: 'species' | 'moves' | 'abilities' | 'items' | 'natures',
  optional = false,
) {
  if (optional && value === '') return '';
  if (typeof value !== 'string') throw new Error(`Missing ${kind} name in feed`);
  if (!dictionaries.has(kind))
    dictionaries.set(kind, new Map(names('rnb', kind).map((n) => [normalize(n), n])));
  const found = dictionaries.get(kind)!.get(normalize(value));
  if (!found) throw new Error(`Unsupported ${kind} name: ${value}. No substitute was imported.`);
  return found;
}
const integer = (n: unknown, min: number, max: number) =>
  typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;
export type LiveRecord = {
  id: string;
  slot: number;
  speciesName: string;
  level: number;
  hp: number;
  maxHP: number;
  heldItem: number;
  itemName: string;
  abilityName: string;
  natureName: string;
  statusName: string;
  moveNames: string[];
  pp: number[];
  ivs: Record<string, number>;
  evs: Record<string, number>;
  boosts?: Record<string, number>;
  types?: string[];
  side?: string;
  position?: number;
  [key: string]: any;
};
export type LiveState = {
  saveIdentity?: SaveIdentity;
  battle: Battle;
  player: LiveRecord[];
  enemy: LiveRecord[];
  phase: string;
  warnings: string[];
  session: string;
  sequence: number;
};

function convert(record: LiveRecord, side: string): Mon {
  if (
    !record ||
    typeof record.id !== 'string' ||
    !integer(record.slot, 1, 6) ||
    !integer(record.level, 1, 100) ||
    !integer(record.maxHP, 1, 65535) ||
    !integer(record.hp, 0, record.maxHP)
  )
    throw new Error('Invalid Pokémon identity or HP');
  if (
    !Array.isArray(record.moveNames) ||
    record.moveNames.length !== 4 ||
    !Array.isArray(record.pp) ||
    record.pp.length !== 4 ||
    record.pp.some((p) => !integer(p, 0, 255))
  )
    throw new Error('Invalid moves or PP');
  if (!['', 'slp', 'psn', 'tox', 'brn', 'frz', 'par'].includes(record.statusName))
    throw new Error('Unsupported status');
  for (const s of STATS) {
    if (!integer(record.ivs?.[s], 0, 31) || !integer(record.evs?.[s], 0, 252))
      throw new Error('Unsupported IV/EV values');
    if (s !== 'hp' && record.boosts && !integer(record.boosts[s], -6, 6))
      throw new Error('Invalid stat stage');
  }
  if (!integer(record.heldItem, 0, 65535)) throw new Error('Invalid held item');
  if (record.isEgg !== undefined && typeof record.isEgg !== 'boolean')
    throw new Error('Invalid egg flag');
  if (
    record.nickname !== undefined &&
    (typeof record.nickname !== 'string' || record.nickname.length > 32)
  )
    throw new Error('Invalid nickname');
  for (const key of ['accuracy', 'evasion'])
    if (record.boosts && !integer(record.boosts[key], -6, 6))
      throw new Error('Invalid accuracy/evasion modifier');
  for (const [key, min] of [
    ['sleepTurnsElapsed', 0],
    ['sleepTurnsRemaining', 1],
  ] as const) {
    if (record[key] != null && (!integer(record[key], min, 7) || record.statusName !== 'slp'))
      throw new Error('Invalid live sleep counter');
  }
  for (const [key, max] of [
    ['confusionTurnsRemaining', 5],
    ['trappingTurnsRemaining', 8],
    ['encoreTurnsRemaining', 3],
  ] as const) {
    if (record[key] != null && !integer(record[key], 0, max))
      throw new Error('Invalid live volatile effect');
  }
  if (
    record.toxicCounter != null &&
    (!integer(record.toxicCounter, 0, 15) || record.statusName !== 'tox')
  )
    throw new Error('Invalid live restriction');
  for (const key of ['disableTurnsRemaining', 'tauntTurnsRemaining'])
    if (record[key] != null && !integer(record[key], 0, 4))
      throw new Error('Invalid live restriction');
  if (
    record.disableTurnsRemaining != null &&
    (typeof record.disabledMoveName !== 'string' ||
      Boolean(record.disabledMoveName) !== record.disableTurnsRemaining > 0)
  )
    throw new Error('Invalid live restriction');
  for (const key of ['firstTurn', 'protectPreviousTwo'])
    if (record[key] != null && typeof record[key] !== 'boolean')
      throw new Error('Invalid live AI history');
  if (
    record.trappingTurnsRemaining != null &&
    (typeof record.trappingMoveName !== 'string' ||
      Boolean(record.trappingMoveName) !== record.trappingTurnsRemaining > 0)
  )
    throw new Error('Invalid live trapping move');
  if (record.trappingMoveName != null && typeof record.trappingMoveName !== 'string')
    throw new Error('Invalid live trapping move');
  if (record.previousMoveName != null && typeof record.previousMoveName !== 'string')
    throw new Error('Invalid live AI history');
  if (record.choiceMoveName != null && typeof record.choiceMoveName !== 'string')
    throw new Error('Invalid live restriction');
  if (
    record.encoreTurnsRemaining != null &&
    (typeof record.encoreMoveName !== 'string' ||
      Boolean(record.encoreMoveName) !== record.encoreTurnsRemaining > 0)
  )
    throw new Error('Invalid live volatile effect');
  if (
    record.types !== undefined &&
    (!Array.isArray(record.types) ||
      !record.types.length ||
      record.types.length > 3 ||
      record.types.some(
        (t: unknown) => typeof t !== 'string' || !generation('rnb').types.get(t.toLowerCase()),
      ))
  )
    throw new Error('Invalid live battle types');
  if (record.catchRate != null && !integer(record.catchRate, 0, 255))
    throw new Error('Invalid catch rate');
  if (record.isUltraBeast != null && typeof record.isUltraBeast !== 'boolean')
    throw new Error('Invalid capture species flag');
  if (record.itemSuppressed != null && typeof record.itemSuppressed !== 'boolean')
    throw new Error('Invalid item suppression');
  const stats = {
    hp: record.maxHP,
    atk: record.attack,
    def: record.defense,
    spa: record.spAttack,
    spd: record.spDefense,
    spe: record.speed,
  };
  const hasStats = ['atk', 'def', 'spa', 'spd', 'spe'].every(
    (k) => (stats as any)[k] !== undefined,
  );
  if (hasStats && !Object.values(stats).every((n) => integer(n, 1, 65535)))
    throw new Error('Invalid live battle stats');
  return makeMon(canonical(record.speciesName, 'species'), 'rnb', {
    id: side === 'player' ? `live-owned-${record.id}` : `live-${side}-${record.slot}-${record.id}`,
    sourceId: record.id,
    nickname: typeof record.nickname === 'string' ? record.nickname.trim() : '',
    isEgg: record.isEgg === true,
    level: record.level,
    item: record.heldItem === 0 ? '' : canonical(record.itemName, 'items'),
    ability: canonical(record.abilityName, 'abilities'),
    nature: canonical(record.natureName, 'natures'),
    status: record.statusName,
    hp: (record.hp / record.maxHP) * 100,
    ivs: { ...record.ivs } as Mon['ivs'],
    evs: { ...record.evs } as Mon['evs'],
    boosts: {
      ...statTable(0),
      ...Object.fromEntries(
        STATS.filter((s) => s !== 'hp').map((s) => [s, record.boosts?.[s] ?? 0]),
      ),
    },
    moves: record.moveNames.map((m) => canonical(m, 'moves', true)),
    pp: [...record.pp],
    accuracy: record.boosts?.accuracy ?? 0,
    evasion: record.boosts?.evasion ?? 0,
    volatileStatus: record.volatileStatus,
    currentTypes: record.types ? [...record.types] : undefined,
    battleStats: hasStats ? (stats as Mon['battleStats']) : undefined,
    itemSuppressed: record.itemSuppressed ?? undefined,
    catchRate: record.catchRate ?? undefined,
    isUltraBeast: record.isUltraBeast ?? undefined,
    trappingTurnsRemaining: record.trappingTurnsRemaining ?? undefined,
    trappingMove: record.trappingMoveName ?? undefined,
    firstTurn: record.firstTurn ?? undefined,
    previousMove:
      record.previousMoveName == null
        ? undefined
        : canonical(record.previousMoveName, 'moves', true),
    protectPreviousTwo: record.protectPreviousTwo ?? undefined,
    toxicCounter: record.toxicCounter ?? undefined,
    disableTurnsRemaining: record.disableTurnsRemaining ?? undefined,
    tauntTurnsRemaining: record.tauntTurnsRemaining ?? undefined,
    disabledMove:
      record.disabledMoveName == null
        ? undefined
        : canonical(record.disabledMoveName, 'moves', true),
    choiceMove:
      record.choiceMoveName == null ? undefined : canonical(record.choiceMoveName, 'moves', true),
    sleepTurnsElapsed: record.sleepTurnsElapsed ?? undefined,
    sleepTurnsRemaining: record.sleepTurnsRemaining ?? undefined,
    confusionTurnsRemaining: record.confusionTurnsRemaining ?? undefined,
    encoreTurnsRemaining: record.encoreTurnsRemaining ?? undefined,
    encoreMove:
      record.encoreMoveName == null ? undefined : canonical(record.encoreMoveName, 'moves', true),
  });
}

export function importLiveSnapshot(s: any): LiveState {
  if (
    !s ||
    s.schemaVersion !== 1 ||
    s.kind !== 'party' ||
    typeof s.sessionId !== 'string' ||
    !integer(s.sequence, 1, Number.MAX_SAFE_INTEGER)
  )
    throw new Error('Unsupported live snapshot');
  const saveIdentity = parseSaveIdentity(s.saveIdentity, s.profile);
  let observedArea: string | undefined;
  const location = parseGameLocation(s.location);
  if (s.location != null) {
    if (typeof s.profile !== 'string' || !/^[a-z0-9-]{1,64}$/.test(s.profile))
      throw new Error('Invalid live location');
    observedArea = `rnb:${s.profile}:area:${location!.areaId}`;
  }
  const b = s.battle;
  if (b?.type !== undefined && !['wild', 'trainer', 'unknown'].includes(b.type))
    throw new Error('Invalid live battle type');
  if (b?.turnCounter !== undefined && !integer(b.turnCounter, 0, 255))
    throw new Error('Invalid battle turn counter');
  if (
    b?.readiness !== undefined &&
    !['action', 'moves', 'bag', 'party', 'processing', 'unknown'].includes(b.readiness)
  )
    throw new Error('Invalid battle readiness');
  if (b?.type && b.type !== 'unknown' && b.phase !== 'active')
    throw new Error('Battle type outside active battle');
  if (
    b?.typeFlags !== undefined &&
    (!integer(b.typeFlags, 0, 0xffffffff) ||
      (b.type &&
        b.type !== 'unknown' &&
        ((b.typeFlags & ~13) !== 0 || b.type !== (b.typeFlags & 8 ? 'trainer' : 'wild'))))
  )
    throw new Error('Invalid or contradictory battle type flags');
  if (
    !b ||
    typeof b.inBattle !== 'boolean' ||
    !['outside', 'transition', 'active'].includes(b.phase) ||
    !Array.isArray(b.battlers) ||
    b.battlers.length > 4
  )
    throw new Error('Invalid battle state');
  if ((!b.inBattle && b.phase !== 'outside') || (b.inBattle && b.phase === 'outside'))
    throw new Error('Inconsistent battle phase');
  if (
    b.phase === 'active' &&
    (![2, 4].includes(b.battlerCount) || b.battlers.length !== b.battlerCount)
  )
    throw new Error('Incomplete active battle');
  if (b.phase !== 'active' && b.battlers.length) throw new Error('Unexpected active records');
  const roster = (list: any): LiveRecord[] => {
    if (
      !Array.isArray(list) ||
      list.length > 6 ||
      list.some((m) => !m || !integer(m.slot, 1, 6)) ||
      new Set(list.map((m) => m.slot)).size !== list.length
    )
      throw new Error('Invalid party roster');
    return list;
  };
  const player = roster(s.party),
    enemy = b.phase === 'active' ? roster(b.enemyParty) : [];
  let ending: NonNullable<Battle['liveInfo']>['ending'];
  if (b.endedBattle !== undefined) {
    if (b.phase !== 'outside' || !['wild', 'trainer', 'unknown'].includes(b.endedBattle?.type))
      throw new Error('Invalid ended battle evidence');
    const team = roster(b.endedBattle.playerParty).map((m) => convert(m, 'player'));
    const foes = roster(b.endedBattle.enemyParty).map((m) => convert(m, 'enemy'));
    if (
      !team.length ||
      !foes.length ||
      new Set(team.map((m) => m.sourceId)).size !== team.length ||
      new Set(foes.map((m) => m.sourceId)).size !== foes.length
    )
      throw new Error('Incomplete ended battle evidence');
    ending = { battleType: b.endedBattle.type, team, foes };
  }
  const seen = new Set<number>();
  for (const a of b.battlers) {
    if (
      !['player', 'enemy'].includes(a.side) ||
      !integer(a.position, 0, 3) ||
      seen.has(a.position) ||
      (a.position % 2 === 0 ? 'player' : 'enemy') !== a.side ||
      !(a.side === 'player' ? player : enemy).some((m) => m.id === a.id && m.slot === a.slot)
    )
      throw new Error('Active battler identity mismatch');
    seen.add(a.position);
  }
  const overlay = (list: LiveRecord[], side: string) =>
    list.map(
      (m) =>
        b.battlers.find((a: LiveRecord) => a.side === side && a.id === m.id && a.slot === m.slot) ??
        m,
    );
  const own = overlay(player, 'player'),
    foes = overlay(enemy, 'enemy');
  const team = own.map((m) => convert(m, 'player')),
    opposition = foes.map((m) => convert(m, 'enemy'));
  team.forEach((m, i) => {
    if (own[i].heldItem === 0 && player[i].heldItem) m.previousItem = player[i].itemName;
  });
  opposition.forEach((m, i) => {
    if (foes[i].heldItem === 0 && enemy[i].heldItem) m.previousItem = enemy[i].itemName;
  });
  const first = (side: string, list: LiveRecord[]) => {
    const active = [...b.battlers]
      .filter((a) => a.side === side)
      .sort((a, c) => a.position - c.position)[0];
    return active ? list.findIndex((m) => m.id === active.id && m.slot === active.slot) : 0;
  };
  // The existing saved-project format requires nonempty rosters. Empty flags hide these placeholders.
  const battle: Battle = {
    mode: 'rnb',
    turn: b.turnCounter === undefined ? undefined : b.turnCounter + 1,
    team: team.length ? team : [makeMon('Chimchar', 'rnb')],
    foes: opposition.length ? opposition : [makeMon('Ekans', 'rnb')],
    box: [],
    active: first('player', own),
    opponent: first('enemy', foes),
    emptyPlayer: !team.length,
    emptyFoe: !opposition.length,
    weather: '',
    terrain: '',
    trickRoom: false,
    gravity: false,
    doubles: b.battlerCount === 4,
    playerSide: {},
    foeSide: {},
  };
  // Data the calculator would get wrong; these hold back damage and AI odds.
  const warnings: string[] = [];
  // Information that doesn't affect the shown matchup (PC read problems, doubles partners).
  const notices: string[] = [];
  if (s.storage != null) {
    const pc = s.storage;
    try {
      if (pc.status === 'unavailable') {
        if (typeof pc.reason !== 'string' || pc.reason.length > 300 || pc.boxes !== undefined)
          throw new Error('Invalid unavailable PC state');
        battle.pc = { status: 'unavailable', reason: pc.reason };
      } else {
        if (
          pc.status !== 'complete' ||
          !integer(pc.currentBox, 1, 14) ||
          !Array.isArray(pc.boxes) ||
          pc.boxes.length !== 14
        )
          throw new Error('Invalid PC boxes');
        const ids = new Set(player.map((m) => m.id));
        battle.pc = { status: 'complete', currentBox: pc.currentBox, boxes: [] };
        pc.boxes.forEach((box: any, i: number) => {
          if (
            box?.index !== i + 1 ||
            typeof box.name !== 'string' ||
            box.name.length > 32 ||
            !integer(box.wallpaper, 0, 255) ||
            !Array.isArray(box.pokemon) ||
            box.pokemon.length > 30
          )
            throw new Error('Invalid PC box');
          battle.pc!.boxes!.push({ index: box.index, name: box.name, wallpaper: box.wallpaper });
          const slots = new Set<number>();
          for (const record of box.pokemon) {
            if (
              !record ||
              !integer(record.slot, 1, 30) ||
              slots.has(record.slot) ||
              ids.has(record.id) ||
              !integer(record.experience, 0, 0xffffffff) ||
              typeof record.isEgg !== 'boolean' ||
              typeof record.nickname !== 'string' ||
              record.nickname.length > 32 ||
              ['hp', 'maxHP', 'status', 'statusName'].some((k) => record[k] !== undefined)
            )
              throw new Error('Invalid boxed Pokémon');
            // Box records do not contain current HP/status/stats. Prepare a healed set for
            // calculations, using the normal engine, never an invented memory HP value.
            const mon = convert({ ...record, slot: 1, hp: 1, maxHP: 1, statusName: '' }, 'player');
            mon.hp = 100;
            delete mon.battleStats;
            mon.pcSlot = { box: box.index, slot: record.slot };
            battle.box!.push(mon);
            slots.add(record.slot);
            ids.add(record.id);
          }
        });
      }
    } catch (error) {
      battle.box = [];
      battle.pc = { status: 'unavailable', reason: (error as Error).message };
      notices.push(`PC data unavailable: ${(error as Error).message}`);
    }
  }
  if (battle.doubles)
    notices.push(
      'Double battles: all Pokémon are imported, but this calculator shows one matchup. Partner effects are not modeled.',
    );
  for (const [records, mons] of [
    [own, team],
    [foes, opposition],
  ] as const)
    records.forEach((m, i) => {
      const p = pokemon(mons[i], 'rnb');
      if (p.maxHP() !== m.maxHP)
        warnings.push(
          `${m.speciesName}: calculator max HP (${p.maxHP()}) differs from game (${m.maxHP}).`,
        );
      if (
        m.types &&
        normalize([...m.types].sort().join()) !== normalize([...p.types].sort().join())
      )
        warnings.push(`${m.speciesName}: current types differ from calculator types.`);
      if (
        m.side &&
        Object.entries({
          attack: 'atk',
          defense: 'def',
          speed: 'spe',
          spAttack: 'spa',
          spDefense: 'spd',
        }).some(([field, stat]) => m[field] !== p.rawStats[stat])
      )
        warnings.push(
          `${m.speciesName}: live stats differ from calculator stats; transformed or modified stats need manual handling.`,
        );
    });
  // Party records preserve identity when an active battler transforms. Never replace
  // live Pokémon with database sets merely because their roster matches a trainer.
  const trainerCandidates =
    b.phase === 'active' && b.type !== 'wild'
      ? recognizeTrainer(enemy.map((m) => ({ species: m.speciesName, level: m.level })))
      : [];
  if (trainerCandidates.length === 1) battle.trainerName = trainerCandidates[0];
  // Doubles: the matchup shows the first active Pokémon of each side; the second one is the partner.
  const partner = (side: string, list: LiveRecord[]) => {
    const second = b.battlers
      .filter((a: LiveRecord & { side: string; position: number }) => a.side === side)
      .sort((a: any, c: any) => a.position - c.position)[1];
    const index = second
      ? list.findIndex((m) => m.id === second.id && m.slot === second.slot)
      : -1;
    return index < 0 ? undefined : index;
  };
  const partners = battle.doubles
    ? { player: partner('player', own), foe: partner('enemy', foes) }
    : undefined;
  battle.liveInfo = {
    session: s.sessionId,
    saveKey: saveIdentity?.key,
    ...(observedArea ? { observedArea } : {}),
    ...(location ? { location } : {}),
    sequence: s.sequence,
    phase: b.phase,
    battleType: b.type ?? 'unknown',
    readiness: b.readiness,
    ...(b.phase !== 'outside' && ['bag', 'party', 'processing'].includes(b.readiness)
      ? { updating: true }
      : {}),
    trainerCandidates,
    ...(partners ? { partners } : {}),
    ...(ending ? { ending } : {}),
    warnings: [...warnings],
    unknown: [
      'weather',
      'terrain',
      'trickRoom',
      'gravity',
      ...['playerSide', 'foeSide'].flatMap((side) =>
        [
          'isReflect',
          'isLightScreen',
          'isAuroraVeil',
          'isTailwind',
          'isSR',
          'spikes',
          'toxicSpikes',
          'isStickyWeb',
          'isProtected',
          'isHelpingHand',
          'isSeeded',
        ].map((key) => side + '.' + key),
      ),
      'volatileEffects',
      'remainingTurns',
      'enemyChoice',
    ],
  };
  if (b.phase === 'active' && s.field != null) {
    const f = s.field;
    if (
      typeof f !== 'object' ||
      Array.isArray(f) ||
      ![null, '', 'Rain', 'Sun', 'Sand', 'Hail'].includes(f.weather) ||
      (f.weatherTurnsRemaining !== null && !integer(f.weatherTurnsRemaining, 1, 8)) ||
      (!['Rain', 'Sun', 'Sand', 'Hail'].includes(f.weather) && f.weatherTurnsRemaining !== null)
    )
      throw new Error('Invalid live weather');
    if (f.terrain !== undefined) {
      if (
        ![null, '', 'Electric', 'Psychic', 'Misty', 'Grassy'].includes(f.terrain) ||
        (f.terrainTurnsRemaining != null && (!integer(f.terrainTurnsRemaining, 1, 8) || !f.terrain))
      )
        throw new Error('Invalid live terrain');
      if (f.terrain !== null) {
        battle.terrain = f.terrain;
        battle.liveInfo.unknown = battle.liveInfo.unknown.filter((k) => k !== 'terrain');
        if (f.terrainTurnsRemaining != null)
          battle.effectTurns = { ...battle.effectTurns, terrain: f.terrainTurnsRemaining };
      }
    } else if (f.terrainTurnsRemaining != null) throw new Error('Terrain timer without terrain');
    if (f.trickRoom !== undefined) {
      if (
        (f.trickRoom !== null && typeof f.trickRoom !== 'boolean') ||
        (f.trickRoomTurnsRemaining != null &&
          (!integer(f.trickRoomTurnsRemaining, 1, 5) || f.trickRoom !== true))
      )
        throw new Error('Invalid live Trick Room');
      if (f.trickRoom !== null) {
        battle.trickRoom = f.trickRoom;
        battle.liveInfo.unknown = battle.liveInfo.unknown.filter((k) => k !== 'trickRoom');
        if (f.trickRoomTurnsRemaining != null)
          battle.effectTurns = { ...battle.effectTurns, trickRoom: f.trickRoomTurnsRemaining };
      }
    } else if (f.trickRoomTurnsRemaining != null)
      throw new Error('Trick Room timer without effect');
    if (f.weather !== null) {
      battle.weather = f.weather;
      battle.liveInfo.unknown = battle.liveInfo.unknown.filter((k) => k !== 'weather');
      if (f.weatherTurnsRemaining !== null)
        battle.effectTurns = { ...battle.effectTurns, weather: f.weatherTurnsRemaining };
    }
  }
  if (b.phase === 'active' && s.field?.sides != null) {
    const sides = s.field.sides;
    if (typeof sides !== 'object' || Array.isArray(sides)) throw new Error('Invalid live sides');
    for (const [source, target] of [
      ['player', 'playerSide'],
      ['enemy', 'foeSide'],
    ] as const) {
      const side = sides[source];
      if (
        !side ||
        typeof side !== 'object' ||
        Array.isArray(side) ||
        !side.turns ||
        typeof side.turns !== 'object' ||
        Array.isArray(side.turns)
      )
        throw new Error('Invalid live side effects');
      for (const key of [
        'isReflect',
        'isLightScreen',
        'isAuroraVeil',
        'isTailwind',
        'isSR',
        'spikes',
      ]) {
        const value = side[key];
        if (
          value !== null &&
          (key === 'spikes' ? !integer(value, 0, 3) : typeof value !== 'boolean')
        )
          throw new Error('Invalid live side effect');
        if (value !== null) {
          battle[target][key] = value;
          battle.liveInfo.unknown = battle.liveInfo.unknown.filter((k) => k !== target + '.' + key);
        }
      }
      for (const key of ['toxicSpikes', 'isStickyWeb', 'isSeeded']) {
        const value = side[key];
        if (value === undefined || value === null) continue;
        if (key === 'toxicSpikes' ? !integer(value, 0, 2) : typeof value !== 'boolean')
          throw new Error('Invalid live hazard');
        battle[target][key] = value;
        battle.liveInfo.unknown = battle.liveInfo.unknown.filter((k) => k !== target + '.' + key);
      }
      for (const key of ['isReflect', 'isLightScreen', 'isAuroraVeil', 'isTailwind']) {
        const turns = side.turns[key];
        if (turns !== null && (!integer(turns, 1, 8) || side[key] !== true))
          throw new Error('Invalid live side duration');
        if (turns !== null)
          battle.effectTurns = { ...battle.effectTurns, [target + '.' + key]: turns };
      }
    }
  }
  // Substitute is a status2 bit on the active battler; singles only (doubles have two per side).
  if (b.phase === 'active' && !battle.doubles)
    for (const [source, target] of [
      ['player', 'playerSide'],
      ['enemy', 'foeSide'],
    ] as const) {
      const bits = b.battlers.find((a: LiveRecord) => a.side === source)?.volatileStatus;
      if (Number.isInteger(bits)) battle[target].isSubstitute = (bits & SUBSTITUTE_BIT) !== 0;
    }
  return {
    saveIdentity,
    battle,
    player: own,
    enemy: foes,
    phase: b.phase,
    warnings: [...warnings, ...notices],
    session: s.sessionId,
    sequence: s.sequence,
  };
}

export function knownField(battle: Battle, key: string): Battle {
  return battle.liveInfo
    ? {
        ...battle,
        liveInfo: { ...battle.liveInfo, unknown: battle.liveInfo.unknown.filter((k) => k !== key) },
      }
    : battle;
}

export function bridgeAddress(input: string) {
  const u = new URL(input);
  if (
    u.protocol !== 'http:' ||
    !['127.0.0.1', 'localhost'].includes(u.hostname) ||
    u.username ||
    u.password ||
    u.pathname !== '/' ||
    u.search ||
    u.hash
  )
    throw new Error('Use a local bridge address such as http://127.0.0.1:55641');
  return u.origin;
}
