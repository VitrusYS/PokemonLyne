// Run & Bun's permanent battle fields: the overworld weather and effects a trainer fight starts
// with (Trainer Battles document section notes, Mechanic Changes "Overworld Weather" and "Other
// Unique Overworld Effects"), and the leads' weather/terrain abilities at the start of a battle.
// Rainy routes apply to every trainer on them (owner, 2026-12-14: Routes 120 and 123). Left out until
// confirmed: Route 130's optional Swimmer Santiago, Trainer Chelle at Mt. Pyre, and which Sootopolis
// Gym trainers stand in its underground snow.
import { doublesBoard } from './doubles';
import { battleSpeeds, type Battle, type Mon } from './engine';
import { illusion, imposter, leadStatAbility, neutralizingGas, pokemonOut, screenCleaner, trace } from './entryAbilities';
import { entryFieldAbility } from './turnSteps';
import { entryForms } from './formChanges';
import { fieldItems } from './heldItems';

export type BattleField = {
  weather?: string;
  terrain?: string;
  /** Permanent opponent side conditions, e.g. Tailwind or Aurora Veil. */
  foeSide?: Record<string, boolean>;
  /** Effects the planned turns don't simulate, shown as plain notes. */
  notes?: string[];
  /** Permanent Magma Storm on the player's whole party (Mechanic Changes, "Other Unique Overworld Effects"). */
  magmaStorm?: boolean;
};

const RAIN: BattleField = { weather: 'Rain' };
const SUN: BattleField = { weather: 'Sun' };
const SAND: BattleField = { weather: 'Sand' };
const THUNDERSTORM: BattleField = { weather: 'Rain', terrain: 'Electric' };
const TAILWIND: BattleField = { foeSide: { isTailwind: true } };
const AURORA_VEIL: BattleField = { foeSide: { isAuroraVeil: true } };
const MAGMA_STORM: BattleField = { magmaStorm: true };

const ids = (prefix: string, names: string[], field: BattleField) => names.map((n) => [prefix + n, field] as const);

/** Trainer id (src/data/progression.json) → the field its battle starts with. */
export const RNB_TRAINER_FIELDS: Record<string, BattleField> = Object.fromEntries([
  // Route 111 (Desert), permanent Sandstorm.
  ...ids('flannery:route111:', ['picnickerirene', 'campertravis', 'ruinmaniacbryanpicnickercelia:double', 'camperbranden', 'collectorjohn', 'camperbeau', 'ninjaboyjinra', 'ruinmaniacrigger', 'camperdrew'], SAND),
  // Route 119 (West), permanent Rain.
  ...ids('winona:route119:', ['bugmaniactaylor', 'bugcatcherdoug', 'fishermanphil', 'rangerlydian', 'bugcatchergreg', 'bugmaniacbrent', 'expertdonald', 'rangercatherine', 'rangerjackson', 'bugcatcherkent', 'ninjaboytakashipsychicdayton:double', 'birdkeeperhugh', 'parasolladykoko'], RAIN),
  // Route 119 (East), permanent Rain and Electric Terrain.
  ...ids('winona:route119:', ['trainerrivalbridgesceptile:double', 'trainerrivalbridgeblaziken:double', 'trainerrivalbridgeswampert:double', 'ninjaboyyasuguitaristfabian:double', 'ninjaboygren'], THUNDERSTORM),
  // Route 120, permanent Rain (every trainer on the route).
  ...ids('winona:route120:', ['parasolladyclarissa', 'birdkeeperrobert'], RAIN),
  ...ids('tate-liza:route120:', ['birdkeepercolin', 'cooltrainergian', 'cooltrainerjenniferbattlegirlcallie:double', 'parasolladyangelica', 'rangerjenna', 'rangerlorenzo', 'bugmaniacjeffrey', 'ruinmaniacchip', 'ninjaboykeigo', 'ninjaboyriley'], RAIN),
  // Route 123, permanent Rain (every trainer on the route).
  ...ids('victory-road:route123optional:', ['pokemaniachambino', 'cooltrainerwendycooltrainerbraxton:double', 'ninjaboyjonasexpertfredrick:double', 'hexmaniacgongas', 'twinsmiuandyuki:double', 'bugcatcherdavis', 'psychicjackibirdkeeperalberto:double', 'blackbelthawk', 'guitaristfernandocooltrainerjazmyn:double', 'psychiccameronhexmaniackindra:double'], RAIN),
  // Mt. Pyre Summit, permanent Tailwind for the opponent.
  ...ids('tate-liza:mtpyre:', ['teamaquagruntmtpyre3', 'teamaquagruntmtpyre4', 'teamaquagruntmtpyre5teamaquagruntmtpyre6:double', 'aqualeaderarchie'], TAILWIND),
  // Magma Hideout final room, permanent Magma Storm on your party.
  ...ids('tate-liza:magmahideout:', ['teammagmagruntmagmahideout13', 'teammagmagruntmagmahideout14', 'teammagmagruntmagmahideout15', 'magmaadmintabitha', 'magmaleadermaxie'], MAGMA_STORM),
  // Seafloor Cavern, permanent Aurora Veil for the opponent (removed for Archie).
  ...ids('juan:seafloorcavern:', ['teamaquagruntseafloorcavern1', 'teamaquagruntseafloorcavern2', 'teamaquagruntseafloorcavern3', 'teamaquagruntseafloorcavern4', 'teamaquagruntseafloorcavern5', 'aquaadminshelly'], AURORA_VEIL),
  // Route 129, erratic weather: sun, rain or a thunderstorm per trainer.
  ...ids('juan:route129erraticweather:', ['swimmerreed', 'triathletechasetriathleteallison:double'], SUN),
  ...ids('juan:route129erraticweather:', ['swimmertisha'], RAIN),
  ...ids('juan:route129erraticweather:', ['swimmerclarence'], THUNDERSTORM),
  // Route 130, rain.
  ...ids('juan:route130:', ['swimmerrodney', 'swimmerkatie'], RAIN),
  // Route 131: sun, then rain.
  ...ids('juan:route131:', ['swimmerzappator', 'triathletexayah', 'sisandbroreliandian:double'], SUN),
  ...ids('juan:route131:', ['swimmerherman'], RAIN),
]);

/** Short name of a permanent field for the timeline, and a kind for its colour. */
export function fieldSummary(field: BattleField): { label: string; kind: string } {
  const parts: string[] = [];
  if (field.weather === 'Rain' && field.terrain === 'Electric') parts.push('Thunderstorm (rain + Electric Terrain)');
  else {
    if (field.weather) parts.push({ Rain: 'Rain', Sun: 'Harsh sun', Sand: 'Sandstorm', Hail: 'Hail' }[field.weather] ?? field.weather);
    if (field.terrain) parts.push(`${field.terrain} Terrain`);
  }
  if (field.foeSide?.isTailwind) parts.push('Opponent Tailwind');
  if (field.foeSide?.isAuroraVeil) parts.push('Opponent Aurora Veil');
  if (field.magmaStorm) parts.push('Magma Storm on your party');
  const kind = field.weather ? field.weather.toLowerCase() : field.foeSide?.isTailwind ? 'wind' : field.foeSide?.isAuroraVeil ? 'veil' : 'fire';
  return { label: parts.join(' · '), kind };
}

/**
 * The battle as it stands when it starts: the trainer's permanent field (no timers), then each
 * lead's weather or terrain ability, the faster lead first so the slower one's wins. Returns the
 * new battle and what happened, in order.
 */
export function startOfBattle(start: Battle, trainerId?: string): { battle: Battle; events: string[] } {
  const b = structuredClone(start);
  delete b.battleStart;
  const events: string[] = [];
  b.battleStart = startSnapshot(b, trainerId);
  const field = trainerId ? RNB_TRAINER_FIELDS[trainerId] : undefined;
  if (field) {
    if (field.weather) {
      b.weather = field.weather;
      events.push(`${field.weather} for good (this area's weather).`);
    }
    if (field.terrain) {
      b.terrain = field.terrain;
      events.push(`${field.terrain} Terrain for good (this area's weather).`);
    }
    for (const [key, on] of Object.entries(field.foeSide ?? {})) b.foeSide = { ...b.foeSide, [key]: on };
    if (field.foeSide?.isTailwind) events.push('Opponent Tailwind for good (this area).');
    if (field.foeSide?.isAuroraVeil) events.push('Opponent Aurora Veil, until broken or cleared (this area).');
    if (field.magmaStorm) {
      b.playerMagmaStorm = true;
      events.push('Magma Storm on your party for good (this area): your Pokémon out loses 1/8 of its HP at the end of each turn and can\'t switch out (Ghost types and Shed Shell escape).');
    }
    if (field.notes?.length) b.fieldNotes = [...field.notes];
  }
  // Neutralizing Gas works before every other switch-in ability at the start (expansion battle_main
  // ABILITYEFFECT_NEUTRALIZINGGAS runs first), so a gassed lead sets no weather or terrain.
  if (b.mode === 'rnb' && !b.emptyPlayer && !b.emptyFoe) neutralizingGas(b, pokemonOut(b), (text) => events.push(text + '.'));
  if (b.mode === 'rnb' && b.doubles && !b.emptyPlayer && !b.emptyFoe) {
    // Doubles: all four leads, fastest first (the slowest setter's weather or terrain stays).
    const leads = doublesBoard(b).map((r) => ({ mon: r.attacker.mon, speed: r.speed }));
    const setters = leads.filter(({ mon }) => entryFieldAbility(structuredClone(b), mon.ability, mon.item));
    if (setters.length > 1 && new Set(setters.map((x) => x.speed)).size < setters.length)
      b.fieldNotes = [...(b.fieldNotes ?? []), 'Leads that change the field have the same Speed: which one goes last (and wins) is random · the order shown assumes yours first.'];
    for (const { mon } of leads) {
      const text = entryFieldAbility(b, mon.ability, mon.item);
      if (text) events.push(`${mon.nickname || mon.species} · ${text}`);
    }
    leadAbilities(b, leads.map(({ mon }) => mon), events);
    return { battle: b, events };
  }
  const leads = [b.team[b.active], b.foes[b.opponent]];
  if (b.mode === 'rnb' && leads.every(Boolean) && !b.emptyPlayer && !b.emptyFoe) {
    const [ps, fs] = battleSpeeds(b);
    const order = ps >= fs ? leads : [...leads].reverse();
    const setters = order.filter((m) => entryFieldAbility(structuredClone(b), m.ability, m.item));
    if (ps === fs && setters.length === 2)
      b.fieldNotes = [...(b.fieldNotes ?? []), 'Both leads change the field at the start and have the same Speed: which one goes last (and wins) is random · the faster-first order assumes yours first.'];
    for (const m of order) {
      const text = entryFieldAbility(b, m.ability, m.item);
      if (text) events.push(`${m.nickname || m.species} · ${text}`);
    }
    leadAbilities(b, order, events);
  }
  return { battle: b, events };
}

/**
 * The leads' other switch-in abilities, fastest first: Neutralizing Gas (before everything), Illusion, Trace,
 * Imposter, Screen Cleaner. Each runs on a view of the battle where that lead is the one out on its side.
 */
function leadAbilities(b: Battle, order: Mon[], events: string[]) {
  const say = (text: string) => events.push(text + '.');
  neutralizingGas(b, pokemonOut(b), say);
  for (const m of order) {
    const side = b.team.includes(m) ? 'player' : 'foe';
    const key = side === 'player' ? 'active' : 'opponent', key2 = side === 'player' ? 'active2' : 'opponent2';
    const roster = side === 'player' ? b.team : b.foes;
    const second = b.doubles && roster[b[key2] ?? -1] === m;
    const view = (second ? { ...b, [key]: b[key2], [key2]: b[key] } : b) as Battle;
    entryForms(view, m, say);
    illusion(view, side, say);
    trace(view, side, say);
    leadStatAbility(view, side, say);
    imposter(view, side, say);
    screenCleaner(view, side, say);
    if (second) {
      b.playerSide = view.playerSide;
      b.foeSide = view.foeSide;
      b.effectTurns = view.effectTurns;
    }
  }
  fieldItems(b, pokemonOut(b), say);
}

/** What the leads' entry effects can change: the field, and on the Pokémon out these keys. */
const START_FIELD_KEYS = ['weather', 'terrain', 'effectTurns', 'playerSide', 'foeSide', 'fieldNotes', 'trickRoom'] as const;
const START_MON_KEYS = ['boosts', 'item', 'previousItem', 'ability', 'originalAbility', 'gasAbility', 'abilityOn', 'species', 'illusion',
  'transformed', 'currentTypes', 'battleStats', 'accuracy', 'evasion', 'mimicked', 'moves', 'pp', 'ateBerry'] as const;
function startSnapshot(b: Battle, trainerId?: string): NonNullable<Battle['battleStart']> {
  const pick = (o: object, keys: readonly string[]) =>
    Object.fromEntries(keys.filter((k) => (o as Record<string, unknown>)[k] !== undefined).map((k) => [k, structuredClone((o as Record<string, unknown>)[k])]));
  const out = [b.team[b.active], b.foes[b.opponent], b.doubles ? b.team[b.active2 ?? -1] : undefined, b.doubles ? b.foes[b.opponent2 ?? -1] : undefined];
  return {
    trainerId,
    turn: b.turn ?? 1,
    field: pick(b, START_FIELD_KEYS),
    mons: Object.fromEntries(out.filter((m): m is Mon => !!m).map((m) => [m.id, pick(m, START_MON_KEYS)])),
  };
}

/** Keys Imposter's Transform changes: put back only on a transformed Pokémon, so edits to a lead's moves stay. */
const TRANSFORM_KEYS = ['moves', 'pp', 'battleStats', 'currentTypes', 'mimicked', 'transformed', 'species'];

/**
 * The battle before its leads' entry effects (Intimidate, weather, Download, items used up, Trace, Imposter …), as
 * startOfBattle found it. A battle past its first turn (or saved before this existed) is returned as it is.
 */
export function revertStart(b: Battle): Battle {
  const s = b.battleStart;
  if (!s || (b.turn ?? 1) !== s.turn) return b;
  const next = structuredClone(b) as Battle & Record<string, unknown>;
  for (const k of START_FIELD_KEYS) {
    if (k in s.field) next[k] = structuredClone(s.field[k]);
    else delete next[k];
  }
  for (const m of [...next.team, ...next.foes]) {
    const was = s.mons[m.id];
    if (!was) continue;
    const base = (name: unknown) => String(name ?? '').split('-')[0];
    for (const k of START_MON_KEYS) {
      if (TRANSFORM_KEYS.includes(k) && !m.transformed && !(k === 'species' && base(was.species) === base(m.species))) continue;
      if (k in was) (m as unknown as Record<string, unknown>)[k] = structuredClone(was[k]);
      else delete (m as unknown as Record<string, unknown>)[k];
    }
  }
  delete next.battleStart;
  return next;
}

/** Another lead was picked before the first turn: undo the old leads' entry effects and start again with the new ones. */
export function restartLeads(b: Battle): Battle {
  const s = b.battleStart;
  if (!s || (b.turn ?? 1) !== s.turn) return b;
  return startOfBattle(revertStart(b), s.trainerId).battle;
}

/** The start of a battle with another team (the game team): the leads' entry effects are redone for the new lead. */
export function withStartTeam(b: Battle, team: Mon[], box: Mon[]): Battle {
  const s = b.battleStart;
  if (!s || (b.turn ?? 1) !== s.turn) return { ...b, team, box, active: 0 };
  return startOfBattle({ ...revertStart(b), team, box, active: 0 }, s.trainerId).battle;
}
