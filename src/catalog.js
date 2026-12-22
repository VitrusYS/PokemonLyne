import progression from './data/progression.json';
import routes from './data/routes.json';
import families from './data/pokemon-families.json';
import {trainerRoster} from './trainers';
import {generation, makeMon, statTable} from './engine';
import {storageSpriteId} from './sprites';
import {battleStartSpecies} from './formChanges';

export const trainers = progression.trainers;
export const areas = routes.areas;
export const gen = generation('rnb');
export const keyOf = value => String(value).toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
export const fields = ['hp','atk','def','spa','spd','spe'];
export const statLabels = ['HP','Atk','Def','SpA','SpD','Spe'];
export const weather = ['', 'Sun', 'Rain', 'Sand', 'Hail', 'Snow', 'Harsh Sunshine', 'Heavy Rain', 'Strong Winds'];
export const terrains = ['', 'Electric', 'Grassy', 'Misty', 'Psychic'];
export const types = [...gen.types].map(type => type.name).filter(type => type !== '???');
export const choices = Object.fromEntries(['species','moves','items','abilities','natures'].map(kind =>
  [kind,[...gen[kind]].map(entry => entry.name).sort((a,b) => a.localeCompare(b))]));
/** 'up' / 'down' for the stat a nature raises or lowers; undefined for neutral natures and HP. */
export function natureTone(nature, stat) {
  const n = nature && gen.natures.get(keyOf(nature));
  if (!n || n.plus === n.minus) return undefined;
  return n.plus === stat ? 'up' : n.minus === stat ? 'down' : undefined;
}
/** Hover text that keeps the nature name available without printing it. */
export const natureTitle = (nature, stat) => {
  const tone = natureTone(nature, stat);
  return tone ? `${tone === 'up' ? 'Raised' : 'Lowered'} by ${nature} nature` : undefined;
};
/** Type effectiveness multiplier of a move against defending types, or undefined if unknown. */
export function effectiveness(move, defTypes) {
  const type = gen.moves.get(keyOf(move))?.type, attack = type && gen.types.get(keyOf(type));
  if (!attack || !defTypes?.length) return undefined;
  return defTypes.reduce((n, t) => n * (attack.effectiveness[t] ?? 1), 1);
}
/** Quality band of an IV (0–31) for colouring. */
export const ivTone = v => v >= 30 ? 'top' : v >= 20 ? 'good' : v >= 10 ? 'mid' : 'low';
export const areaFor = name => areas.find(area => keyOf(area.name) === keyOf(name));
export const rosterFor = trainer => trainer?.calculatorNames.map(trainerRoster).find(Boolean) || trainerRoster(trainer?.name || '') || [];
export const speciesFor = name => gen.species.get(keyOf(name)) || gen.species.get(keyOf(name.replace(/-A$/, '-Alola').replace(/-G$/, '-Galar').replace(/-H$/, '-Hisui')));
export const familyFor = name => families.byPokemonId[storageSpriteId(speciesFor(name)?.name || name)] ?? keyOf(name);
export const claimKey = area => keyOf(area.name.match(/^Route \d+/)?.[0] || area.name);
export const rosterMon = set => {
  const ivs = Object.fromEntries(fields.map((field,index) => [field, set.ivs?.[field] ?? set.ivs?.[['hp','at','df','sa','sd','sp'][index]] ?? 31]));
  const species = battleStartSpecies(set.species.trim(), set.ability);
  return makeMon(species, 'rnb', {...set, species, ivs, evs:statTable(0), boosts:statTable(0)});
};
// Run & Bun lets you fight the Elite Four in singles or in doubles; each attempt picks one.
export const isEliteFour = trainer => trainer.id.startsWith('league::elitefour');
const isDoublesLeague = trainer => isEliteFour(trainer) && trainer.id.endsWith(':double');
/** True for the Elite Four version this attempt doesn't use (none hidden until it's chosen). */
export const leagueHidden = (trainer, run) => isEliteFour(trainer) && !!run.league && (run.league === 'doubles') !== isDoublesLeague(trainer);
export function nextTrainer(run) {
  // Until singles or doubles is chosen, the singles Elite Four stands in as "next".
  return trainers.slice(run.cursor).find(trainer => !trainer.optional && rosterFor(trainer).length && !leagueHidden(trainer, run) && !(!run.league && isDoublesLeague(trainer)));
}
export function slotsByRate(method) {
  const slots = new Map();
  for (const slot of method.slots) {
    const name = speciesFor(slot.species)?.name || slot.species;
    slots.set(name,(slots.get(name) || 0) + (slot.weight || 0));
  }
  return [...slots.entries()].sort((a,b)=>b[1]-a[1]);
}
/** Level cap for the next fight: the cap of the split section the next trainer belongs to. */
export function levelCapFor(run) {
  const section = progression.subsplits.find(s => s.id === nextTrainer(run)?.subsplitId);
  return section ? {cap: section.levelCap, name: section.name} : undefined;
}
/** Name of the progression split (gym section) a trainer belongs to. */
export function splitName(trainerId) {
  const splitId = trainers.find(t => t.id === trainerId)?.splitId;
  return progression.splits.find(s => s.id === splitId)?.name;
}
