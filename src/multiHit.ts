/**
 * Multi-hit moves hit one at a time: Focus Sash and Sturdy only save the holder from the first
 * hit (it is no longer at full HP for the second), a Sitrus or Oran Berry is eaten right after the
 * hit that drops the holder to half HP or less, and the move stops once the target faints, or once
 * the attacker faints to Rough Skin, Iron Barbs or Rocky Helmet.
 * The calculator only gives the total, so it is split evenly over the hits.
 */
export function splitHits(total: number, hits: number): number[] {
  const n = Math.max(1, Math.floor(hits));
  const base = Math.floor(total / n),
    extra = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
}

export interface HitSequence {
  hp: number;
  maxHP: number;
  perHit: number[];
  /** Focus Sash or Sturdy, when it can work against this move. */
  endure?: string;
  /** HP a Sitrus or Oran Berry would give back, when the holder can eat it. */
  berryHeal?: number;
  /** False Swipe and Hold Back leave at least this much HP. */
  minimumHP?: number;
  /** The player picked that the Focus Band holds: once, on the first hit that would knock the holder out. */
  focusBand?: boolean;
  /** The attacker's HP and what Rough Skin, Iron Barbs and Rocky Helmet take from it per hit. */
  recoil?: { hp: number; perHit: number };
}

export interface HitResult {
  hp: number;
  /** Hits that connected before the target fainted. */
  landed: number;
  /** HP taken by the hits, not counting the berry. */
  dealt: number;
  /** HP taken by the first hit (Innards Out uses it). */
  firstDealt?: number;
  /** Set when Focus Sash or Sturdy held on the first hit. */
  endured?: string;
  /** The hit (1-based) the Focus Band held on. */
  banded?: number;
  /** The hit after which the berry was eaten (1-based), and the HP it gave. */
  berry?: { afterHit: number; gain: number };
  /** True when the attacker fainted to contact damage before all hits were used. */
  attackerFainted?: boolean;
}

export function resolveHits(s: HitSequence): HitResult {
  let hp = s.hp,
    landed = 0,
    dealt = 0;
  let firstDealt: number | undefined;
  let endured: string | undefined;
  let banded: number | undefined;
  let berry: HitResult['berry'];
  let attackerHP = s.recoil?.hp ?? Infinity;
  let attackerFainted = false;
  for (const [i, damage] of s.perHit.entries()) {
    if (hp <= 0) break;
    if (attackerHP <= 0) {
      attackerFainted = true;
      break;
    }
    let after = Math.max(s.minimumHP ?? 0, hp - damage);
    // Focus Band is checked before Focus Sash and Sturdy (expansion), each hit on its own.
    if (after === 0 && s.focusBand && banded === undefined) {
      after = 1;
      banded = i + 1;
    } else if (i === 0 && s.endure && hp === s.maxHP && after === 0) {
      after = 1;
      endured = s.endure;
    }
    dealt += hp - after;
    if (i === 0) firstDealt = hp - after;
    hp = after;
    landed++;
    if (s.berryHeal && !berry && hp > 0 && hp <= s.maxHP / 2) {
      const gain = Math.min(s.maxHP - hp, s.berryHeal);
      hp += gain;
      berry = { afterHit: landed, gain };
    }
    if (s.recoil?.perHit) attackerHP -= s.recoil.perHit;
  }
  const out: HitResult = { hp, landed, dealt, endured, berry };
  if (banded !== undefined) out.banded = banded;
  if (firstDealt !== undefined) out.firstDealt = firstDealt;
  if (attackerFainted) out.attackerFainted = true;
  return out;
}
