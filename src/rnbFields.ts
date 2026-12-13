// Run & Bun's permanent battle fields: the overworld weather and effects a trainer fight starts
// with (Trainer Battles document section notes, Mechanic Changes "Overworld Weather" and "Other
// Unique Overworld Effects"), and the leads' weather/terrain abilities at the start of a battle.
// Areas the documents name without saying which trainers stand in them (Routes 120 and 123 rain,
// Route 130's optional trainer, Sootopolis Gym's underground snow) are left out until confirmed.
import { battleSpeeds, type Battle } from './engine';
import { entryFieldAbility } from './turnSteps';

export type BattleField = {
  weather?: string;
  terrain?: string;
  /** Permanent opponent side conditions, e.g. Tailwind or Aurora Veil. */
  foeSide?: Record<string, boolean>;
  /** Effects the planned turns don't simulate, shown as plain notes. */
  notes?: string[];
};

const RAIN: BattleField = { weather: 'Rain' };
const SUN: BattleField = { weather: 'Sun' };
const SAND: BattleField = { weather: 'Sand' };
const THUNDERSTORM: BattleField = { weather: 'Rain', terrain: 'Electric' };
const TAILWIND: BattleField = { foeSide: { isTailwind: true } };
const AURORA_VEIL: BattleField = { foeSide: { isAuroraVeil: true } };
const MAGMA_STORM: BattleField = {
  notes: ['Magma Storm traps your whole party and costs 1/8 HP each turn here (Run & Bun) · not simulated in planned turns.'],
};

const ids = (prefix: string, names: string[], field: BattleField) => names.map((n) => [prefix + n, field] as const);

/** Trainer id (src/data/progression.json) → the field its battle starts with. */
export const RNB_TRAINER_FIELDS: Record<string, BattleField> = Object.fromEntries([
  // Route 111 (Desert), permanent Sandstorm.
  ...ids('flannery:route111:', ['picnickerirene', 'campertravis', 'ruinmaniacbryanpicnickercelia:double', 'camperbranden', 'collectorjohn', 'camperbeau', 'ninjaboyjinra', 'ruinmaniacrigger', 'camperdrew'], SAND),
  // Route 119 (West), permanent Rain.
  ...ids('winona:route119:', ['bugmaniactaylor', 'bugcatcherdoug', 'fishermanphil', 'rangerlydian', 'bugcatchergreg', 'bugmaniacbrent', 'expertdonald', 'rangercatherine', 'rangerjackson', 'bugcatcherkent', 'ninjaboytakashipsychicdayton:double', 'birdkeeperhugh', 'parasolladykoko'], RAIN),
  // Route 119 (East), permanent Rain and Electric Terrain.
  ...ids('winona:route119:', ['trainerrivalbridgesceptile:double', 'trainerrivalbridgeblaziken:double', 'trainerrivalbridgeswampert:double', 'ninjaboyyasuguitaristfabian:double', 'ninjaboygren'], THUNDERSTORM),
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

/**
 * The battle as it stands when it starts: the trainer's permanent field (no timers), then each
 * lead's weather or terrain ability, the faster lead first so the slower one's wins. Returns the
 * new battle and what happened, in order.
 */
export function startOfBattle(start: Battle, trainerId?: string): { battle: Battle; events: string[] } {
  const b = structuredClone(start);
  const events: string[] = [];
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
    if (field.notes?.length) b.fieldNotes = [...field.notes];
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
  }
  return { battle: b, events };
}
