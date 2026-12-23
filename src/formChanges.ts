// Abilities that change a Pokémon's form in battle (pokeemerald-expansion 1.6.0 form change tables, Gen 8 rules
// where Run & Bun's Mechanic Changes says nothing): Disguise, Ice Face, Shields Down, Power Construct and
// Hunger Switch, Forecast. Each one changes `species`, so stats and types follow from the new form.
import { type Battle, type Mon, pokemon } from './engine';

const name = (m: Mon) => m.nickname || m.species;
const MOLD_BREAKERS = ['Mold Breaker', 'Teravolt', 'Turboblaze'];
const HAIL = ['Hail'];

/** Its HP as the game compares it with a form-change threshold: hp × 10000 / maxHP (expansion FORM_CHANGE_BATTLE_HP_PERCENT). */
function hpCheck(b: Battle, m: Mon) {
  const p = pokemon(m, b.mode);
  return Math.floor((p.originalCurHP * 10000) / p.maxHP());
}

/** Changes the form and keeps the HP it lost: a higher max HP adds the difference (Gen 7+ CalculateMonStats). */
function changeForm(b: Battle, m: Mon, species: string) {
  const before = pokemon(m, b.mode);
  const lost = before.maxHP() - before.originalCurHP;
  m.species = species;
  delete m.battleStats;
  if (m.hp > 0) {
    const max = pokemon(m, b.mode).maxHP();
    m.hp = (Math.max(1, max - lost) * 100) / max;
  }
}

/** The form a trainer's Pokémon is in when the battle starts at full HP: Shields Down Minior is in its Meteor Form. */
export function battleStartSpecies(species: string, ability: string) {
  return species === 'Minior' && ability === 'Shields Down' ? 'Minior-Meteor' : species;
}

/**
 * Disguise and Ice Face take a hit instead of the Pokémon (no damage) and break: Disguise any damaging move
 * (Run & Bun: no damage when it breaks), Ice Face a physical one. Mold Breaker and its variants ignore both.
 * Returns the ability that took the hit, after changing the form.
 */
export function formTakesHit(target: Mon, attacker: Mon, category: string | undefined): string | undefined {
  const shield = formShield(target, attacker, category);
  if (shield === 'Disguise') target.species = 'Mimikyu-Busted';
  if (shield === 'Ice Face') {
    target.species = 'Eiscue-Noice';
    delete target.battleStats;
  }
  return shield;
}

/** The form that would take this hit (Disguise or Ice Face), without breaking it; for damage shown before a turn. */
export function formShield(target: Mon, attacker: Mon, category: string | undefined): 'Disguise' | 'Ice Face' | undefined {
  if (!target || !attacker || target.transformed || MOLD_BREAKERS.includes(attacker.ability) || !category || category === 'Status') return;
  if (target.species === 'Mimikyu' && target.ability === 'Disguise') return 'Disguise';
  if (target.species === 'Eiscue' && target.ability === 'Ice Face' && category === 'Physical') return 'Ice Face';
}

/**
 * Damage shown before a turn against an unbroken Disguise / Ice Face: the first hit does nothing (Run & Bun: no
 * damage when Disguise breaks), later hits of a multi-hit move land. Returns the row unchanged otherwise.
 */
export function shieldedRow<R extends { min: number; max: number; mid?: number; minPercent?: number; maxPercent?: number; hits?: number; category?: string; note?: string }>(row: R, target: Mon, attacker: Mon, move: string): R {
  const shield = row && !('error' in row && (row as any).error) && formShield(target, attacker, row.category);
  if (!shield || !(row.max > 0)) return row;
  const hits = Math.max(1, row.hits ?? 1);
  // Share of the damage the later hits deal: Triple Axel 20+40+60, Triple Kick 10+20+30, others equal hits.
  const later = hits <= 1 ? 0 : move === 'Triple Axel' || move === 'Triple Kick' ? (hits === 2 ? 2 / 3 : 5 / 6) : (hits - 1) / hits;
  const f = (n?: number) => (n === undefined ? n : Math.floor(n * later));
  const note = `${shield} takes ${hits > 1 ? 'the first hit' : 'the hit'}${shield === 'Disguise' ? ' (no damage in Run & Bun)' : ''}`;
  return { ...row, min: f(row.min)!, max: f(row.max)!, mid: f(row.mid), minPercent: (row.minPercent ?? 0) * later, maxPercent: (row.maxPercent ?? 0) * later, note: row.note ? `${note} · ${row.note}` : note, shield };
}

/** Shields Down: Meteor Form above half HP, Core Form at half or below (on entry and at the end of each turn). */
function shieldsDown(b: Battle, m: Mon, say: (text: string) => void) {
  if (m.ability !== 'Shields Down' || m.transformed || !m.species.startsWith('Minior') || m.hp <= 0) return;
  const meteor = hpCheck(b, m) > 5000;
  if (meteor && m.species !== 'Minior-Meteor') {
    changeForm(b, m, 'Minior-Meteor');
    say(`${name(m)}'s Shields Down: Meteor Form (no status conditions while above half HP)`);
  } else if (!meteor && m.species === 'Minior-Meteor') {
    changeForm(b, m, 'Minior');
    say(`${name(m)}'s Shields Down: its shell breaks · Core Form`);
  }
}

/** Ice Face comes back when Eiscue enters while it hails (Gen 8). */
function iceFaceEntry(b: Battle, m: Mon, say: (text: string) => void) {
  if (m.ability !== 'Ice Face' || m.transformed || m.species !== 'Eiscue-Noice' || m.hp <= 0 || !HAIL.includes(b.weather)) return;
  changeForm(b, m, 'Eiscue');
  say(`${name(m)}'s Ice Face is restored by the hail`);
}

/** Form changes when a Pokémon enters the battle (switch-in, replacement, lead). */
export function entryForms(b: Battle, m: Mon, say: (text: string) => void) {
  shieldsDown(b, m, say);
  iceFaceEntry(b, m, say);
  forecastOne(b, m, say, out(b));
}

const FORECAST: Record<string, string> = { Sun: 'Castform-Sunny', 'Harsh Sunshine': 'Castform-Sunny', Rain: 'Castform-Rainy', 'Heavy Rain': 'Castform-Rainy', Hail: 'Castform-Snowy' };
const FORECAST_TYPE: Record<string, string> = { 'Castform-Sunny': 'Fire', 'Castform-Rainy': 'Water', 'Castform-Snowy': 'Ice', Castform: 'Normal' };
function out(b: Battle): Mon[] {
  return [
    b.emptyPlayer ? undefined : b.team[b.active], b.emptyFoe ? undefined : b.foes[b.opponent],
    b.doubles && !b.emptyPlayer2 ? b.team[b.active2 ?? -1] : undefined, b.doubles && !b.emptyFoe2 ? b.foes[b.opponent2 ?? -1] : undefined,
  ].filter((m): m is Mon => !!m && m.hp > 0);
}
function forecastOne(b: Battle, m: Mon, say: (text: string) => void, field: Mon[]) {
  if (m.ability !== 'Forecast' || m.transformed || !m.species.startsWith('Castform') || m.hp <= 0) return;
  // Cloud Nine and Air Lock: the weather has no effect, so Castform keeps its Normal form.
  const weather = field.some((x) => ['Cloud Nine', 'Air Lock'].includes(x.ability)) ? '' : b.weather;
  const form = FORECAST[weather] ?? 'Castform';
  if (form === m.species) return;
  m.species = form;
  delete m.battleStats;
  delete m.currentTypes;
  say(`${name(m)}'s Forecast: it becomes ${FORECAST_TYPE[form]} type`);
}
/** Forecast: Castform's form (and type) follows the weather; checked after every action and when weather ends. */
export function forecast(b: Battle, say: (text: string) => void) {
  const field = out(b);
  for (const m of field) forecastOne(b, m, say, field);
}

/** Leaving the field: Hunger Switch and Shields Down go back to their base form (expansion FORM_CHANGE_BATTLE_SWITCH). */
export function leaveForms(m: Mon) {
  if (m.species === 'Morpeko-Hangry') m.species = 'Morpeko';
  if (m.species === 'Minior-Meteor' && m.ability === 'Shields Down') m.species = 'Minior';
  if (m.species.startsWith('Castform-') && m.ability === 'Forecast') m.species = 'Castform';
}

/**
 * The end-of-turn form changes of one Pokémon (expansion ABILITYEFFECT_ENDTURN): Shields Down, Power Construct
 * (Zygarde becomes Complete at half HP or below, its extra max HP added to its HP) and Hunger Switch (Morpeko
 * switches between Full Belly and Hangry every turn).
 */
export function endTurnForms(b: Battle, m: Mon, say: (text: string) => void) {
  if (m.hp <= 0 || m.transformed) return;
  shieldsDown(b, m, say);
  if (m.ability === 'Power Construct' && ['Zygarde', 'Zygarde-10%'].includes(m.species) && hpCheck(b, m) <= 5000) {
    const before = pokemon(m, b.mode);
    changeForm(b, m, 'Zygarde-Complete');
    const after = pokemon(m, b.mode);
    say(`${name(m)}'s Power Construct: Complete Forme · max HP ${before.maxHP()} → ${after.maxHP()}, HP ${before.originalCurHP} → ${after.originalCurHP}`);
  }
  if (m.ability === 'Hunger Switch' && m.species.startsWith('Morpeko')) {
    m.species = m.species === 'Morpeko' ? 'Morpeko-Hangry' : 'Morpeko';
    say(`${name(m)}'s Hunger Switch: ${m.species === 'Morpeko' ? 'Full Belly Mode (Aura Wheel is Electric)' : 'Hangry Mode (Aura Wheel is Dark)'}`);
  }
}

/** Ice Face comes back on every Eiscue out when hail begins (Gen 8). Returns what happened. */
export function iceFaceInHail(b: Battle): string[] {
  const texts: string[] = [];
  for (const m of out(b)) iceFaceEntry(b, m, (text) => texts.push(text));
  return texts;
}

/** Shields Down in Meteor Form blocks every status condition (expansion IsShieldsDownProtected). */
export const shieldsUp = (m: Mon) => m.ability === 'Shields Down' && m.species === 'Minior-Meteor';
