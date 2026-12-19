export function validateSnapshot(s) {
  const fail = (message) => {
    throw new Error(message);
  };
  const int = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
  if (!s || s.schemaVersion !== 1) fail('Unsupported schemaVersion');
  if (
    typeof s.sessionId !== 'string' ||
    !s.sessionId ||
    !int(s.sequence, 1, Number.MAX_SAFE_INTEGER) ||
    !int(s.capturedAt, 0, Number.MAX_SAFE_INTEGER)
  )
    fail('Invalid snapshot identity/timestamp');
  if (typeof s.profile !== 'string') fail('Missing profile');
  if (s.observations !== undefined) {
    if (!Array.isArray(s.observations) || s.observations.length > 32)
      fail('Invalid observation buffer');
    let sequence = 0;
    for (const item of s.observations) {
      if (
        !item ||
        item.observations !== undefined ||
        item.kind === 'error' ||
        item.sessionId !== s.sessionId ||
        item.profile !== s.profile ||
        !int(item.sequence, sequence + 1, s.sequence) ||
        !int(item.capturedAt, 0, s.capturedAt) ||
        (item.saveIdentity?.key &&
          s.saveIdentity?.key &&
          item.saveIdentity.key !== s.saveIdentity.key)
      )
        fail('Invalid observation order or identity');
      validateSnapshot(item);
      sequence = item.sequence;
    }
  }
  if (s.kind === 'error') {
    if (typeof s.error?.code !== 'string' || typeof s.error?.message !== 'string')
      fail('Invalid reader error');
    return s;
  }
  if (s.saveIdentity != null) {
    const v = s.saveIdentity;
    if (
      v.version !== 1 ||
      v.profile !== s.profile ||
      typeof v.profile !== 'string' ||
      !/^[a-z0-9-]{1,64}$/.test(v.profile) ||
      !int(v.trainerId, 0, 0xffffffff) ||
      !int(v.gender, 0, 1) ||
      typeof v.nameBytes !== 'string' ||
      !/^[0-9a-f]{16}$/.test(v.nameBytes) ||
      typeof v.playerName !== 'string' ||
      !v.playerName.trim() ||
      v.playerName.length > 32 ||
      v.key !==
        `rnb:v1:${v.profile}:${v.trainerId.toString(16).padStart(8, '0')}:${v.gender}:${v.nameBytes}`
    )
      fail('Invalid persistent save identity');
    const bytes = v.nameBytes.match(/../g).map((x) => parseInt(x, 16)),
      end = bytes.indexOf(255);
    if (
      end < 1 ||
      bytes.slice(0, end).some((x) => x >= 240) ||
      bytes.slice(end).some((x) => x !== 255)
    )
      fail('Invalid persistent save name');
  }
  if (s.kind !== 'party' || !int(s.frame, 0, 0xffffffff)) fail('Invalid state header');
  if (s.location != null) {
    const v = s.location;
    if (
      typeof v !== 'object' ||
      Array.isArray(v) ||
      !int(v.mapGroup, 0, 255) ||
      !int(v.mapNumber, 0, 255) ||
      !int(v.areaId, 0, 255) ||
      typeof v.areaName !== 'string' ||
      !v.areaName.trim() ||
      v.areaName.length > 64 ||
      /[\u0000-\u001f\u007f]/.test(v.areaName)
    )
      fail('Invalid location');
  }
  const mon = (m) => {
    if (
      !m ||
      typeof m.id !== 'string' ||
      typeof m.speciesName !== 'string' ||
      !int(m.slot, 1, 6) ||
      !int(m.species, 1, 65535)
    )
      fail('Invalid Pokemon identity');
    if (!int(m.level, 1, 100) || !int(m.maxHP, 1, 65535) || !int(m.hp, 0, m.maxHP))
      fail('Invalid Pokemon HP/level');
    if (!int(m.heldItem, 0, 65535) || !int(m.abilityId, 0, 65535) || !int(m.status, 0, 0xffffffff))
      fail('Invalid item/ability/status');
    for (const [key, min] of [
      ['sleepTurnsElapsed', 0],
      ['sleepTurnsRemaining', 1],
    ]) {
      if (m[key] != null && (!int(m[key], min, 7) || m.statusName !== 'slp'))
        fail('Invalid sleep counter');
    }
    for (const [key, max] of [
      ['confusionTurnsRemaining', 5],
      ['trappingTurnsRemaining', 8],
      ['encoreTurnsRemaining', 3],
    ]) {
      if (m[key] != null && !int(m[key], 0, max)) fail('Invalid volatile effect');
    }
    if (m.toxicCounter != null && (!int(m.toxicCounter, 0, 15) || m.statusName !== 'tox'))
      fail('Invalid live restriction');
    for (const key of ['disableTurnsRemaining', 'tauntTurnsRemaining'])
      if (m[key] != null && !int(m[key], 0, 4)) fail('Invalid live restriction');
    if (
      m.disableTurnsRemaining != null &&
      (typeof m.disabledMoveName !== 'string' ||
        Boolean(m.disabledMoveName) !== m.disableTurnsRemaining > 0)
    )
      fail('Invalid live restriction');
    if (
      m.catchRate != null &&
      (!Number.isInteger(m.catchRate) || m.catchRate < 0 || m.catchRate > 255)
    )
      throw new Error('Invalid catch rate');
    if (m.isUltraBeast != null && typeof m.isUltraBeast !== 'boolean')
      throw new Error('Invalid capture species flag');
    if (m.itemSuppressed != null && typeof m.itemSuppressed !== 'boolean')
      fail('Invalid item suppression');
    if (m.laserFocus != null && typeof m.laserFocus !== 'boolean')
      fail('Invalid Laser Focus flag');
    for (const key of ['firstTurn', 'protectPreviousTwo'])
      if (m[key] != null && typeof m[key] !== 'boolean') fail('Invalid AI history');
    if (
      m.trappingTurnsRemaining != null &&
      (typeof m.trappingMoveName !== 'string' ||
        Boolean(m.trappingMoveName) !== m.trappingTurnsRemaining > 0)
    )
      fail('Invalid trapping move');
    if (m.trappingMoveName != null && typeof m.trappingMoveName !== 'string')
      fail('Invalid trapping move');
    if (m.previousMoveName != null && typeof m.previousMoveName !== 'string')
      fail('Invalid AI history');
    if (m.choiceMoveName != null && typeof m.choiceMoveName !== 'string')
      fail('Invalid live restriction');
    if (
      m.encoreTurnsRemaining != null &&
      (typeof m.encoreMoveName !== 'string' ||
        Boolean(m.encoreMoveName) !== m.encoreTurnsRemaining > 0)
    )
      fail('Invalid volatile effect');
    for (const key of ['moves', 'moveNames', 'pp'])
      if (!Array.isArray(m[key]) || m[key].length !== 4) fail('Expected four ' + key);
    if (
      m.moves.some((x) => !int(x, 0, 65535)) ||
      m.pp.some((x) => !int(x, 0, 255)) ||
      m.moveNames.some((x) => typeof x !== 'string')
    )
      fail('Invalid moves/PP');
  };
  const roster = (list) => {
    if (!Array.isArray(list) || list.length > 6) fail('Expected party array');
    list.forEach(mon);
    if (new Set(list.map((m) => m.slot)).size !== list.length) fail('Duplicate party slot');
  };
  roster(s.party);
  if (s.storage != null) {
    const pc = s.storage;
    if (pc.status === 'unavailable') {
      if (typeof pc.reason !== 'string' || pc.reason.length > 300 || pc.boxes !== undefined)
        fail('Invalid unavailable PC state');
    } else if (pc.status === 'complete') {
      if (!int(pc.currentBox, 1, 14) || !Array.isArray(pc.boxes) || pc.boxes.length !== 14)
        fail('Invalid PC boxes');
      const ids = new Set(s.party.map((m) => m.id));
      pc.boxes.forEach((box, i) => {
        if (
          box?.index !== i + 1 ||
          typeof box.name !== 'string' ||
          box.name.length > 32 ||
          !int(box.wallpaper, 0, 255) ||
          !Array.isArray(box.pokemon) ||
          box.pokemon.length > 30
        )
          fail('Invalid PC box');
        const slots = new Set();
        for (const m of box.pokemon) {
          if (
            !int(m?.slot, 1, 30) ||
            slots.has(m.slot) ||
            ids.has(m.id) ||
            !int(m.experience, 0, 0xffffffff) ||
            typeof m.isEgg !== 'boolean' ||
            typeof m.nickname !== 'string' ||
            m.nickname.length > 32 ||
            ['hp', 'maxHP', 'status', 'statusName'].some((k) => m[k] !== undefined) ||
            !['abilityName', 'natureName', 'itemName'].every((k) => typeof m[k] === 'string')
          )
            fail('Invalid boxed Pokemon');
          for (const stat of ['hp', 'atk', 'def', 'spe', 'spa', 'spd'])
            if (!int(m.ivs?.[stat], 0, 31) || !int(m.evs?.[stat], 0, 252))
              fail('Invalid boxed stats');
          mon({ ...m, slot: 1, hp: 1, maxHP: 1, status: 0 });
          slots.add(m.slot);
          ids.add(m.id);
        }
      });
    } else fail('Invalid PC status');
  }
  const b = s.battle;
  if (
    !b ||
    typeof b.inBattle !== 'boolean' ||
    !['outside', 'transition', 'active'].includes(b.phase) ||
    ![0, 2, 4].includes(b.battlerCount)
  )
    fail('Invalid battle phase');
  if (
    b.readiness !== undefined &&
    !['action', 'moves', 'bag', 'party', 'processing', 'unknown'].includes(b.readiness)
  )
    fail('Invalid battle readiness');
  if (b.turnCounter !== undefined && !int(b.turnCounter, 0, 255)) fail('Invalid turn counter');
  if (b.inBattle && b.phase === 'outside') fail('Outside phase during battle');
  if (b.type !== undefined && !['wild', 'trainer', 'unknown'].includes(b.type))
    fail('Invalid battle type');
  if (b.type && b.type !== 'unknown' && b.phase !== 'active')
    fail('Battle type outside active battle');
  if (b.typeFlags !== undefined && !int(b.typeFlags, 0, 0xffffffff)) fail('Invalid battle flags');
  if (
    b.typeFlags !== undefined &&
    b.type &&
    b.type !== 'unknown' &&
    ((b.typeFlags & ~13) !== 0 || b.type !== (b.typeFlags & 8 ? 'trainer' : 'wild'))
  )
    fail('Contradictory battle type flags');
  roster(b.enemyParty);
  if (b.endedBattle !== undefined) {
    const ended = b.endedBattle;
    if (b.phase !== 'outside' || !ended || !['wild', 'trainer', 'unknown'].includes(ended.type))
      fail('Invalid ended battle evidence');
    roster(ended.playerParty);
    roster(ended.enemyParty);
    if (
      !ended.playerParty.length ||
      !ended.enemyParty.length ||
      new Set(ended.playerParty.map((m) => m.id)).size !== ended.playerParty.length ||
      new Set(ended.enemyParty.map((m) => m.id)).size !== ended.enemyParty.length
    )
      fail('Incomplete ended battle evidence');
  }
  if (!Array.isArray(b.battlers) || b.battlers.length > 4) fail('Expected battler array');
  b.battlers.forEach((m) => {
    mon(m);
    if (
      !['player', 'enemy'].includes(m.side) ||
      !int(m.battlerId, 0, 3) ||
      !int(m.position, 0, 3) ||
      !Array.isArray(m.types)
    )
      fail('Invalid active battler');
    if (
      (m.position % 2 === 0 ? 'player' : 'enemy') !== m.side ||
      m.types.length > 3 ||
      m.types.some((t) => typeof t !== 'string')
    )
      fail('Invalid battler side/types');
    for (const k of ['atk', 'def', 'spe', 'spa', 'spd', 'accuracy', 'evasion'])
      if (!int(m.boosts?.[k], -6, 6)) fail('Invalid boosts');
    const party = m.side === 'player' ? s.party : b.enemyParty;
    if (!party.some((p) => p.id === m.id && p.slot === m.slot)) fail('Battler not in roster');
  });
  if (
    b.phase === 'active' &&
    (!b.inBattle || ![2, 4].includes(b.battlerCount) || b.battlers.length !== b.battlerCount)
  )
    fail('Incomplete active battle');
  if (b.phase !== 'active' && b.battlers.length) fail('Inactive phase includes battlers');
  if (!b.inBattle && (b.phase !== 'outside' || b.enemyParty.length))
    fail('Stale enemy outside battle');
  if (new Set(b.battlers.map((m) => m.position)).size !== b.battlers.length)
    fail('Duplicate battle position');
  if (new Set(b.battlers.map((m) => m.battlerId)).size !== b.battlers.length)
    fail('Duplicate battler ID');
  if (s.field != null) {
    const f = s.field;
    if (
      b.phase !== 'active' ||
      typeof f !== 'object' ||
      Array.isArray(f) ||
      ![null, '', 'Rain', 'Sun', 'Sand', 'Hail'].includes(f.weather) ||
      (f.weatherTurnsRemaining !== null && !int(f.weatherTurnsRemaining, 1, 8)) ||
      (!['Rain', 'Sun', 'Sand', 'Hail'].includes(f.weather) && f.weatherTurnsRemaining !== null)
    )
      fail('Invalid weather state');
  }
  if (s.field != null) {
    const f = s.field;
    if (
      (f.terrain !== undefined &&
        ![null, '', 'Electric', 'Psychic', 'Misty', 'Grassy'].includes(f.terrain)) ||
      (f.terrainTurnsRemaining != null && (!int(f.terrainTurnsRemaining, 1, 8) || !f.terrain))
    )
      fail('Invalid terrain');
    if (
      (f.trickRoom !== undefined && f.trickRoom !== null && typeof f.trickRoom !== 'boolean') ||
      (f.trickRoomTurnsRemaining != null &&
        (!int(f.trickRoomTurnsRemaining, 1, 5) || f.trickRoom !== true))
    )
      fail('Invalid Trick Room');
  }
  if (s.field?.sides != null) {
    const sides = s.field.sides;
    if (typeof sides !== 'object' || Array.isArray(sides)) fail('Invalid side effects');
    for (const name of ['player', 'enemy']) {
      const side = sides[name];
      if (
        !side ||
        typeof side !== 'object' ||
        Array.isArray(side) ||
        !side.turns ||
        typeof side.turns !== 'object' ||
        Array.isArray(side.turns)
      )
        fail('Invalid side effects');
      for (const key of [
        'isReflect',
        'isLightScreen',
        'isAuroraVeil',
        'isTailwind',
        'isSR',
        'spikes',
      ]) {
        if (
          side[key] !== null &&
          (key === 'spikes' ? !int(side[key], 0, 3) : typeof side[key] !== 'boolean')
        )
          fail('Invalid side effect');
      }
      for (const key of ['toxicSpikes', 'isStickyWeb', 'isSeeded']) {
        const value = side[key];
        if (value === undefined || value === null) continue;
        if (key === 'toxicSpikes' ? !int(value, 0, 2) : typeof value !== 'boolean')
          fail('Invalid hazard');
      }
      for (const key of ['isReflect', 'isLightScreen', 'isAuroraVeil', 'isTailwind']) {
        const turns = side.turns[key];
        if (turns !== null && (!int(turns, 1, 8) || side[key] !== true))
          fail('Invalid side duration');
      }
    }
  }
  return s;
}
