import spriteIds from './data/pokemon-sprite-ids.json';
/** The R&B location sheet abbreviates these cosmetic seasons, not regional forms. */
export function seasonalSpecies(name: string) {
  return name.replace(/^(Deerling|Sawsbuck)-(S|A|W)$/i, (_, species: string, season: string) => {
    const base = species.toLowerCase() === 'deerling' ? 'Deerling' : 'Sawsbuck';
    return `${base}-${({ S: 'Summer', A: 'Autumn', W: 'Winter' } as Record<string, string>)[season.toUpperCase()]}`;
  });
}
export function seasonalSprite(name: string): { id: number; season: string } | undefined {
  const match = /^(deerling|sawsbuck)-(spring|summer|autumn|winter)$/i.exec(seasonalSpecies(name));
  return match
    ? { id: match[1].toLowerCase() === 'deerling' ? 585 : 586, season: match[2].toLowerCase() }
    : undefined;
}
export function storageSpriteUrl(name: string): string | undefined {
  const form = seasonalSprite(name),
    id = form?.id ?? storageSpriteId(name);
  return id === undefined
    ? undefined
    : `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-viii/icons/${id}${form ? `-${form.season}` : ''}.png`;
}
// Showdown keeps form separators, but removes the internal hyphen in this species line.
export function pokemonSpriteUrl(name: string) {
  const id = seasonalSpecies(name)
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .replace(/^(jangmo|hakamo|kommo)-o(?=-|$)/, '$1o');
  return `https://play.pokemonshowdown.com/sprites/gen5/${id}.png`;
}

export function storageSpriteId(name: string): number | undefined {
  const seasonal = seasonalSprite(name);
  if (seasonal) return seasonal.id;
  let slug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/♀/g, '-f')
    .replace(/♂/g, '-m')
    .replace(/[.'’]/g, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, '');
  slug =
    (
      {
        'aegislash-both': 'aegislash-shield',
        aegislash: 'aegislash-shield',
        deoxys: 'deoxys-normal',
        wormadam: 'wormadam-plant',
        giratina: 'giratina-altered',
        shaymin: 'shaymin-land',
        basculin: 'basculin-red-striped',
        darmanitan: 'darmanitan-standard',
        keldeo: 'keldeo-ordinary',
        meloetta: 'meloetta-aria',
        meowstic: 'meowstic-male',
        pumpkaboo: 'pumpkaboo-average',
        gourgeist: 'gourgeist-average',
        zygarde: 'zygarde-50',
        oricorio: 'oricorio-baile',
        lycanroc: 'lycanroc-midday',
        wishiwashi: 'wishiwashi-solo',
        minior: 'minior-red-meteor',
        mimikyu: 'mimikyu-disguised',
        toxtricity: 'toxtricity-amped',
        eiscue: 'eiscue-ice',
        indeedee: 'indeedee-male',
        morpeko: 'morpeko-full-belly',
        urshifu: 'urshifu-single-strike',
        basculegion: 'basculegion-male',
        // Spellings used in the Run & Bun trainer data.
        rowlett: 'rowlet',
        cyndaquill: 'cyndaquil',
        'hakomo-o': 'hakamo-o',
        'basculin-bs': 'basculin-blue-striped',
      } as Record<string, string>
    )[slug] ?? slug;
  const ids = spriteIds as Record<string, number>;
  if (ids[slug]) return ids[slug];
  // Names without the default form the sprite list uses (Frillish → frillish-male, Tornadus →
  // tornadus-incarnate, Darmanitan-Galar → darmanitan-galar-standard, Meowstic-F → meowstic-female).
  const female = slug.replace(/-f$/, '-female');
  for (const s of [female, slug + '-male', slug + '-incarnate', slug + '-standard', slug + '-normal']) if (ids[s]) return ids[s];
  return undefined;
}
