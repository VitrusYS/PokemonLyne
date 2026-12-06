import progression from './data/progression.json';
import routes from './data/routes.json';
import families from './data/pokemon-families.json';
import {trainerRoster} from './trainers';
import {generation, makeMon, statTable} from './engine';
import {storageSpriteId} from './sprites';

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
export const areaFor = name => areas.find(area => keyOf(area.name) === keyOf(name));
export const rosterFor = trainer => trainer?.calculatorNames.map(trainerRoster).find(Boolean) || trainerRoster(trainer?.name || '') || [];
export const speciesFor = name => gen.species.get(keyOf(name)) || gen.species.get(keyOf(name.replace(/-A$/, '-Alola').replace(/-G$/, '-Galar').replace(/-H$/, '-Hisui')));
export const familyFor = name => families.byPokemonId[storageSpriteId(speciesFor(name)?.name || name)] ?? keyOf(name);
export const claimKey = area => keyOf(area.name.match(/^Route \d+/)?.[0] || area.name);
export const rosterMon = set => {
  const ivs = Object.fromEntries(fields.map((field,index) => [field, set.ivs?.[field] ?? set.ivs?.[['hp','at','df','sa','sd','sp'][index]] ?? 31]));
  return makeMon(set.species.trim(), 'rnb', {...set, species:set.species.trim(), ivs, evs:statTable(0), boosts:statTable(0)});
};
export function nextTrainer(run) {
  return trainers.slice(run.cursor).find(trainer => !trainer.optional && rosterFor(trainer).length);
}
export function slotsByRate(method) {
  const slots = new Map();
  for (const slot of method.slots) {
    const name = speciesFor(slot.species)?.name || slot.species;
    slots.set(name,(slots.get(name) || 0) + (slot.weight || 0));
  }
  return [...slots.entries()].sort((a,b)=>b[1]-a[1]);
}
