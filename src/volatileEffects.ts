// Badges for the game's status2 bits (pokeemerald-expansion layout, the same one actionChance.ts
// and activation.ts read for recharge, infatuation and Nightmare). Confusion and trapping have
// decoded counters with their own badges, so they are skipped here. Bits whose position differs
// between expansion versions (Torment) are left out.
export type EffectBadge = { text: string; tone?: 'good' | 'bad' };

export const SUBSTITUTE_BIT = 1 << 24;
const UPROAR = 0x70;
const BIDE = 0x300;
const RAMPAGE = 0xc00;
const MULTI_TURN = 0x1000;

const FLAGS: [number, string, EffectBadge['tone']?][] = [
  [SUBSTITUTE_BIT, 'Substitute', 'good'],
  [1 << 20, 'Focus Energy', 'good'],
  [0x400000, 'Must recharge', 'bad'],
  [0xf0000, 'Infatuated', 'bad'],
  [1 << 27, 'Nightmare', 'bad'],
  [1 << 28, 'Cursed', 'bad'],
  [1 << 26, "Can't escape", 'bad'],
  [1 << 29, 'Identified', 'bad'],
  [1 << 25, 'Destiny Bond'],
  [1 << 23, 'Rage'],
  [1 << 21, 'Transformed'],
];

export function volatileEffects(bits: number | undefined): EffectBadge[] {
  const raw = (bits ?? 0) >>> 0;
  if (!raw) return [];
  const out: EffectBadge[] = [];
  for (const [mask, text, tone] of FLAGS) if (raw & mask) out.push(tone ? { text, tone } : { text });
  const rampage = (raw & RAMPAGE) >> 10,
    uproar = (raw & UPROAR) >> 4,
    bide = (raw & BIDE) >> 8;
  if (rampage) out.push({ text: `Rampaging · ${rampage}` });
  else if (uproar) out.push({ text: `Uproar · ${uproar}` });
  else if (bide) out.push({ text: `Bide · ${bide}` });
  else if (raw & MULTI_TURN) out.push({ text: 'Locked into a move' });
  return out;
}
