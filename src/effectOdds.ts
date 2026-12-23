// A damaging move's added-effect chances for the turn it is planned: its own status / stat change (Scald's 30% burn,
// Crunch's 20% Defense drop …) and its flinch chance (the move's own, Stench or King's Rock / Razor Fang). The
// planned turn never assumes them; the player can pick them (`Assume.effect`, `Assume.flinch`). The same rules as
// the turn's notes in turnSteps.afterHit: Serene Grace doubles, Sheer Force removes them, Shield Dust / Covert Cloak
// (and Inner Focus for flinching) block them unless the user has Mold Breaker, a status the target can't get isn't a
// chance at all.
import { generation, type Battle, type Mon } from './engine';
import { moveEffects, secondaryEffects } from './moveEffects';
import { MOLD_BREAKERS } from './abilityTriggers';
import { statusBlocked, STATUS_NAMES } from './statusActions';
import { KINGS_ROCK_CHANCE } from './chanceOdds';

export type EffectOdds = { chance: number; what: string };
const holds = (m: Mon, b: Battle) => !m.itemSuppressed && m.ability !== 'Klutz' && !b.magicRoom;
const name = (m: Mon) => m.nickname || m.species;

/** The chance (0–1) and wording of the move's added effect on the target, or undefined when there is none to pick. */
export function addedEffectOdds(b: Battle, user: Mon, target: Mon, move: string): EffectOdds | undefined {
  if (!user || !target || user.ability === 'Sheer Force' || move === 'Secret Power' || move === 'Tri Attack') return undefined;
  const fx = moveEffects(move);
  const breaks = MOLD_BREAKERS.includes(user.ability);
  const shielded = (target.ability === 'Shield Dust' && !breaks) || (target.item === 'Covert Cloak' && holds(target, b));
  const parts: string[] = [];
  let chance = 0;
  for (const sec of secondaryEffects(fx)) {
    if (sec.volatileStatus === 'flinch' || sec.volatileStatus === 'sparklingaria') continue;
    const c = Math.min(100, (sec.chance ?? 100) * (user.ability === 'Serene Grace' ? 2 : 1));
    if (c >= 100) continue;
    if (!sec.self && shielded) continue;
    if (sec.status && !sec.self && statusBlocked(b, user, target, sec.status, move)) continue;
    const what = sec.status ? `${name(target)} ${sec.status === 'slp' ? 'falls asleep' : 'gets ' + STATUS_NAMES[sec.status]}`
      : sec.boosts ? `${name(target)}'s ${Object.entries(sec.boosts).map(([k, v]) => `${k.toUpperCase()} ${v > 0 ? '+' : ''}${v}`).join(', ')}`
      : sec.self?.boosts ? `${name(user)}'s ${Object.entries(sec.self.boosts).map(([k, v]) => `${k.toUpperCase()} ${v > 0 ? '+' : ''}${v}`).join(', ')}`
      : sec.volatileStatus === 'confusion' ? `${name(target)} gets confused` : '';
    if (!what) continue;
    parts.push(what);
    chance = Math.max(chance, c);
  }
  return parts.length ? { chance: chance / 100, what: parts.join(' and ') } : undefined;
}

/** The chance (0–1) the target flinches from this move, or undefined when it can't (or always does). */
export function flinchOdds(b: Battle, user: Mon, target: Mon, move: string): EffectOdds | undefined {
  if (!user || !target || user.ability === 'Sheer Force') return undefined;
  const data: any = generation(b.mode).moves.get(move.toLowerCase().replace(/[^a-z0-9]/g, '') as any);
  if (!data || data.category === 'Status') return undefined;
  const breaks = MOLD_BREAKERS.includes(user.ability);
  if ((['Inner Focus', 'Shield Dust'].includes(target.ability) && !breaks) || (target.item === 'Covert Cloak' && holds(target, b))) return undefined;
  const own = secondaryEffects(moveEffects(move)).find((e) => e.volatileStatus === 'flinch');
  if (own) {
    const c = Math.min(100, (own.chance ?? 100) * (user.ability === 'Serene Grace' ? 2 : 1));
    return c >= 100 ? undefined : { chance: c / 100, what: `${name(target)} flinches` };
  }
  if (user.ability === 'Stench') return { chance: 0.1, what: `${name(target)} flinches (Stench)` };
  const rock = ["King's Rock", 'Razor Fang'].find((item) => user.item === item && holds(user, b));
  if (rock) return { chance: KINGS_ROCK_CHANCE * (user.ability === 'Serene Grace' ? 2 : 1), what: `${name(target)} flinches (${rock})` };
  return undefined;
}
