// Run & Bun's own rule changes on top of Gen 8 mechanics, from R&B's "Mechanic Changes" document
// ("For any mechanic that's not described in here, assume Generation 8 mechanics"). General code
// reads these values instead of hard-coding R&B behaviour, so another game can bring its own set.
export const RNB_RULES = {
  /** "Weather abilities: Will set Weather permanently." (Drizzle, Drought, Sand Stream, Snow Warning) */
  permanentAbilityWeather: true,
  /** "Terrain abilities: Will set Terrain permanently." (Electric/Grassy/Misty/Psychic Surge) */
  permanentAbilityTerrain: true,
  /** "Confuse inducing berries: Restore half HP, triggering at 1/4 HP." (Figy, Wiki, Mago, Aguav, Iapapa) */
  confusionBerryHeal: 1 / 2,
  /**
   * "Infatuation: Status condition not limited by gender." (Attract, Cute Charm, Destiny Knot; the
   * owner confirmed Captivate works the same, 2026-12-14)
   */
  infatuationIgnoresGender: true,
  /** "Gale Wings: Will always boost the priority of Flying-type moves, regardless of HP." */
  galeWingsAnyHP: true,
  /** Move Changes sheet: "Destiny Bond: Can be used multiple times without fail." */
  destinyBondRepeats: true,
  /**
   * "Critical hit chance: 1/16." — the base rate of expansion's Gen 6 table, so each crit stage gives
   * 1/16, 1/8, 1/2, then always (sCriticalHitChance {16, 8, 2, 1, 1}).
   */
  critChanceByStage: [1 / 16, 1 / 8, 1 / 2, 1, 1],
  /** "Magma Armor: Prevents critical-hits on top of it's existing effects." */
  critBlockers: ['Battle Armor', 'Shell Armor', 'Magma Armor'],
} as const;

/** Move Changes sheet: secondary-effect chances (%) that differ from Gen 8, by move id. */
export const RNB_SECONDARY_CHANCE: Record<string, number> = {
  chargebeam: 100,
  leaftornado: 30,
  mirrorshot: 20,
  mudbomb: 20,
  nightdaze: 30,
  octazooka: 30,
  rocksmash: 100,
  smog: 100,
};

/** Terrain set by each terrain ability. */
export const SURGE_TERRAIN: Record<string, string> = {
  'Electric Surge': 'Electric',
  'Grassy Surge': 'Grassy',
  'Misty Surge': 'Misty',
  'Psychic Surge': 'Psychic',
};
