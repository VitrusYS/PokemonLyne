// Hoenn class sprites and named portraits hosted by Pokémon Showdown.
// These are presentation mappings, not trainer identity or battle-result evidence.
const portraits: Record<string, string> = {
  'leader brawly': 'brawly-gen3',
  'leader roxanne': 'roxanne-gen3',
  'leader wattson': 'wattson-gen3',
  'leader norman': 'norman-gen3',
  'leader flannery': 'flannery-gen3',
  'leader winona': 'winona-gen3',
  'leader tate': 'tate',
  'leader liza': 'liza',
  'leader juan': 'juan-gen3',
  'champion wallace': 'wallace-gen3',
  'elite four sidney': 'sidney-gen3',
  'elite four phoebe': 'phoebe-gen3',
  'elite four glacia': 'glacia-gen3',
  'elite four drake': 'drake-gen3',
  'elite four sidneydouble': 'sidney-gen3',
  'elite four phoebedouble': 'phoebe-gen3',
  'elite four glaciadouble': 'glacia-gen3',
  'elite four drakedouble': 'drake-gen3',
  'trainer steven': 'steven-gen3',
  'trainer wally': 'wally-gen3',
  'aqua leader archie': 'archie-gen3',
  'magma leader maxie': 'maxie-gen3',
  'aqua admin matt': 'matt-gen3',
  'aqua admin shelly': 'shelly-gen3',
  'aqua admin shellyseafloorcavern': 'shelly-gen3',
  'magma admin courtney': 'courtney-gen3',
  'magma admin tabitha': 'tabitha-gen3',
  'winstrate victor': 'pokefan-gen3',
  'winstrate victoria': 'pokefanf-gen3',
  'winstrate vivi': 'lass-gen3rs',
  'winstrate vicky': 'expertf-gen3',
  'winstrate vito': 'acetrainer-gen3rs',
};
const classes: Record<string, string> = {
  youngster: 'youngster-gen3rs',
  'bug catcher': 'bugcatcher-gen3rs',
  lass: 'lass-gen3rs',
  'aroma lady': 'aromalady-gen3rs',
  'battle girl': 'battlegirl-gen3',
  beauty: 'beauty-gen3rs',
  'bird keeper': 'birdkeeper-gen3rs',
  'black belt': 'blackbelt-gen3rs',
  'bug maniac': 'bugmaniac-gen3',
  camper: 'camper-gen3rs',
  collector: 'collector-gen3',
  'dragon tamer': 'dragontamer-gen3',
  fisherman: 'fisherman-gen3rs',
  gentleman: 'gentleman-gen3rs',
  guitarist: 'guitarist-gen3',
  'hex maniac': 'hexmaniac-gen3',
  hiker: 'hiker-gen3rs',
  kindler: 'kindler-gen3',
  lady: 'lady-gen3rs',
  'ninja boy': 'ninjaboy-gen3',
  'old couple': 'oldcouple-gen3',
  'parasol lady': 'parasollady-gen3',
  picnicker: 'picnicker-gen3rs',
  pokemaniac: 'pokemaniac-gen3rs',
  'rich boy': 'richboy-gen3',
  'ruin maniac': 'ruinmaniac-gen3rs',
  sailor: 'sailor-gen3rs',
  'sis and bro': 'sisandbro-gen3rs',
  'sr. and jr.': 'srandjr-gen3',
  twins: 'twins-gen3rs',
  'young couple': 'youngcouple-gen3rs',
  'swimmer♀': 'swimmerf-gen3rs',
  'swimmer♂': 'swimmerm-gen3rs',
  'team aqua grunt': 'teamaquagruntm-gen3',
  'aqua grunt': 'teamaquagruntm-gen3',
  'team magma grunt': 'teammagmagruntm-gen3',
  'magma grunt': 'teammagmagruntm-gen3',
};
// Known female variants follow Emerald's trainer-name data (pret/pokeemerald).
// Unknown/custom variants use a representative class portrait, never a guessed named boss.
const variants: Record<string, { male: string; female: string; names: string[] }> = {
  breeder: {
    male: 'pokemonbreeder-gen3',
    female: 'pokemonbreederf-gen3',
    names: ['gabrielle', 'pat', 'lydia'],
  },
  'cool trainer': {
    male: 'acetrainer-gen3rs',
    female: 'acetrainerf-gen3rs',
    names: [
      'brooke',
      'alexia',
      'caroline',
      'michelle',
      'jody',
      'mary',
      'cristin',
      'shannon',
      'katelynn',
      'halle',
    ],
  },
  pokefan: {
    male: 'pokefan-gen3',
    female: 'pokefanf-gen3',
    names: ['vanessa', 'bethany', 'isabel'],
  },
  psychic: {
    male: 'psychic-gen3rs',
    female: 'psychicf-gen3rs',
    names: [
      'alix',
      'kayla',
      'jacki',
      'marlene',
      'hannah',
      'sylvia',
      'jaclyn',
      'brandi',
      'aisha',
      'maura',
      'kindra',
      'samantha',
    ],
  },
  ranger: {
    male: 'pokemonranger-gen3rs',
    female: 'pokemonrangerf-gen3rs',
    names: ['catherine', 'jenna'],
  },
  'school kid': { male: 'schoolkid-gen3', female: 'schoolkidf-gen3', names: ['karen'] },
  tuber: { male: 'tuber-gen3', female: 'tuberf-gen3rs', names: ['hailey', 'lola'] },
};
const triathletes: Record<string, string> = {
  alyssa: 'triathletebikerf-gen3',
  julio: 'triathletebikerm-gen3',
  anthony: 'triathletebikerm-gen3',
  abigail: 'triathletebikerf-gen3',
  jacob: 'triathletebikerm-gen3',
  benjamin: 'triathletebikerm-gen3',
  jasmine: 'triathletebikerf-gen3',
  dylan: 'triathleterunnerm-gen3',
  maria: 'triathleterunnerf-gen3',
  kyra: 'triathleterunnerf-gen3',
  pablo: 'triathleteswimmerm-gen3',
};
const matches = (name: string, prefix: string) => name === prefix || name.startsWith(prefix + ' ');
export function trainerSpriteId(label: string): string | undefined {
  const name = label
    .replace(/^\s*Fight\s*·\s*/i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
  for (const [prefix, sprite] of Object.entries(portraits))
    if (matches(name, prefix)) return sprite;
  for (const [prefix, sprite] of Object.entries(classes)) if (matches(name, prefix)) return sprite;
  for (const [prefix, variant] of Object.entries(variants))
    if (matches(name, prefix)) {
      const first = name.slice(prefix.length).trim().split(' ')[0];
      return variant.names.includes(first) ? variant.female : variant.male;
    }
  if (matches(name, 'expert')) return 'expert-gen3';
  if (matches(name, 'triathlete'))
    return triathletes[name.split(' ')[1]] ?? 'triathleterunnerm-gen3';
  return undefined;
}
export function trainerSpriteUrl(label: string): string | undefined {
  const sprite = trainerSpriteId(label);
  return sprite ? `https://play.pokemonshowdown.com/sprites/trainers/${sprite}.png` : undefined;
}
