// Field and side effects from the reader: weather, terrain, Trick Room, screens, Tailwind and
// hazards. Each value the game reports is removed from the battle's list of unknown fields.
import type { Battle } from './engine';

export const integer = (n: unknown, min: number, max: number) =>
  typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;

const knownFor = (battle: Battle) => (key: string) => {
  battle.liveInfo!.unknown = battle.liveInfo!.unknown.filter((k) => k !== key);
};

/** Weather, terrain and Trick Room with their timers. Throws on malformed data. */
export function applyLiveField(battle: Battle, f: any) {
  const known = knownFor(battle);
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
      known('terrain');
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
      known('trickRoom');
      if (f.trickRoomTurnsRemaining != null)
        battle.effectTurns = { ...battle.effectTurns, trickRoom: f.trickRoomTurnsRemaining };
    }
  } else if (f.trickRoomTurnsRemaining != null)
    throw new Error('Trick Room timer without effect');
  if (f.weather !== null) {
    battle.weather = f.weather;
    known('weather');
    if (f.weatherTurnsRemaining !== null)
      battle.effectTurns = { ...battle.effectTurns, weather: f.weatherTurnsRemaining };
  }
}

/** Screens, Tailwind, hazards and Leech Seed per side. Throws on malformed data. */
export function applyLiveSides(battle: Battle, sides: any) {
  const known = knownFor(battle);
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
        known(target + '.' + key);
      }
    }
    for (const key of ['toxicSpikes', 'isStickyWeb', 'isSeeded']) {
      const value = side[key];
      if (value === undefined || value === null) continue;
      if (key === 'toxicSpikes' ? !integer(value, 0, 2) : typeof value !== 'boolean')
        throw new Error('Invalid live hazard');
      battle[target][key] = value;
      known(target + '.' + key);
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
