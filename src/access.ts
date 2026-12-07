// Which encounter methods the player can use yet. Field moves open with the gym badge that allows them
// outside battle (vanilla Emerald rules, which Run & Bun keeps): Rock Smash after Wattson, Surf after Norman.
// Methods without a rule (land, fishing, gifts) are always open. The player can open a method early by hand.

export type MethodRule = { trainerId: string; leader: string };
export const METHOD_RULES: Record<string, MethodRule> = {
  'rock-smash': { trainerId: 'wattson:mauvillegym:leaderwattson', leader: 'Wattson' },
  surf: { trainerId: 'norman:petalburggym:leadernorman', leader: 'Norman' },
};

type RunLike = { cursor: number; wins: Record<string, number>; enabledMethods?: Record<string, boolean> };
export type MethodAccess =
  | { open: true; how: 'always' | 'badge' | 'manual' }
  | { open: false; after: string; trainerId: string };

/** `order` is the progression order of trainer ids; a skipped gym (cursor past it) counts as beaten. */
export function methodAccess(methodId: string, run: RunLike, order: readonly string[]): MethodAccess {
  const rule = METHOD_RULES[methodId];
  if (!rule) return { open: true, how: 'always' };
  const index = order.indexOf(rule.trainerId);
  if (run.wins[rule.trainerId] || (index >= 0 && run.cursor > index)) return { open: true, how: 'badge' };
  if (run.enabledMethods?.[methodId]) return { open: true, how: 'manual' };
  return { open: false, after: rule.leader, trainerId: rule.trainerId };
}

type AreaLike = { methods: { id: string; slots: unknown[] }[]; specials?: unknown[] };
/** True when the area has something the player can encounter right now. */
export function hasOpenEncounters(area: AreaLike, run: RunLike, order: readonly string[]): boolean {
  return Boolean(area.specials?.length) || area.methods.some((m) => m.slots.length && methodAccess(m.id, run, order).open);
}
