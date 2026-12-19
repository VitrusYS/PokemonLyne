// Field-wide status moves in planned turns: Trick Room, Magic Room and Wonder Room (using one
// again while it is up ends it), Gravity and the four terrains. Durations follow the game:
// 5 turns, terrains 8 with a Terrain Extender. Mud Sport and Water Sport weaken Electric and Fire
// moves for 5 turns. Fairy Lock stops switching next turn; Ion Deluge turns Normal moves Electric
// for the rest of the turn.
import { type Battle, type Mon } from './engine';

type Side = 'player' | 'foe';
const held = (m: Mon, item: string) => m.item === item && !m.itemSuppressed && m.ability !== 'Klutz';

const ROOMS: Record<string, { key: 'trickRoom' | 'magicRoom' | 'wonderRoom'; on: string; off: string }> = {
  'Trick Room': { key: 'trickRoom', on: 'slower Pokémon move first', off: 'the order returns to normal' },
  'Magic Room': { key: 'magicRoom', on: 'held items have no effect', off: 'held items work again' },
  'Wonder Room': { key: 'wonderRoom', on: 'Defense and Sp. Def are swapped', off: 'Defense and Sp. Def are back' },
};
const TERRAINS: Record<string, string> = {
  'Electric Terrain': 'Electric',
  'Grassy Terrain': 'Grassy',
  'Misty Terrain': 'Misty',
  'Psychic Terrain': 'Psychic',
};

const SPORTS: Record<string, { key: 'mudSport' | 'waterSport'; type: string }> = {
  'Mud Sport': { key: 'mudSport', type: 'Electric' },
  'Water Sport': { key: 'waterSport', type: 'Fire' },
};
export function fieldMoveAction(b: Battle, side: Side, move: string): string[] | undefined {
  const own = side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  b.effectTurns = { ...b.effectTurns };
  const room = ROOMS[move];
  if (room) {
    if (b[room.key]) {
      b[room.key] = false;
      delete b.effectTurns[room.key];
      return [`${move} ends · ${room.off}`];
    }
    b[room.key] = true;
    b.effectTurns[room.key] = 5;
    return [`${move}: 5 turns · ${room.on}`];
  }
  if (move === 'Gravity') {
    if (b.gravity) return ['Gravity failed: it is already in effect'];
    b.gravity = true;
    b.effectTurns.gravity = 5;
    return ['Gravity: 5 turns · every Pokémon is grounded and moves are more accurate'];
  }
  const sport = SPORTS[move];
  if (sport) {
    if (b[sport.key]) return [`${move} failed: it is already in effect`];
    b[sport.key] = true;
    b.effectTurns[sport.key] = 5;
    return [`${move}: 5 turns · ${sport.type} moves have about 1/3 power`];
  }
  if (move === 'Fairy Lock') {
    // Nobody can switch out during the next turn (Ghost types and Shed Shell still can).
    if (b.fairyLock) return ['Fairy Lock failed: it is already in effect'];
    b.fairyLock = true;
    b.effectTurns.fairyLock = 2;
    return ["Fairy Lock: no Pokémon can switch out next turn"];
  }
  if (move === 'Ion Deluge') {
    b.ionDeluge = true;
    return ['Ion Deluge: Normal-type moves become Electric type this turn'];
  }
  const terrain = TERRAINS[move];
  if (terrain) {
    if (b.terrain === terrain) return [`${move} failed: it is already in effect`];
    b.terrain = terrain;
    b.effectTurns.terrain = held(own, 'Terrain Extender') ? 8 : 5;
    return [`${move}: ${b.effectTurns.terrain} turns`];
  }
  return undefined;
}

/** Moves that break the target side's screens before they hit (not when the target is immune to them). */
export const SCREEN_BREAKERS = ['Brick Break', 'Psychic Fangs'];
/** Removes Reflect, Light Screen and Aurora Veil from one side; returns the names of the screens broken. */
export function breakScreens(b: Battle, targetSide: Side): string[] {
  const key = targetSide === 'player' ? 'playerSide' : 'foeSide';
  const s = { ...(b as any)[key] };
  const broken: string[] = [];
  for (const [field, label] of [['isReflect', 'Reflect'], ['isLightScreen', 'Light Screen'], ['isAuroraVeil', 'Aurora Veil']]) {
    if (!s[field]) continue;
    s[field] = false;
    if (b.effectTurns) delete b.effectTurns[`${key}.${field}`];
    broken.push(label);
  }
  (b as any)[key] = s;
  return broken;
}
