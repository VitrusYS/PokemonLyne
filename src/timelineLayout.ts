// Positions for the timeline canvas: entries left to right in story order, split lines after the
// trainer that ends each level-cap section, and where the player is now. Pure, so it can be tested.
export type Entry = { key: string; kind: 'trainer' | 'encounter'; width: number; trainerIndex?: number };
export type Placed = { entry: Entry; x: number };
export type Split = { trainerIndex: number; name: string; cap: number; trainerName: string };

export function layoutEntries(entries: Entry[], gap: number): Placed[] {
  let x = 0;
  return entries.map((entry) => {
    const placed = { entry, x };
    x += entry.width + gap;
    return placed;
  });
}
export const totalWidth = (placed: Placed[]) => (placed.length ? placed[placed.length - 1].x + placed[placed.length - 1].entry.width : 0);

/** One mark per split; a split listed twice (e.g. Elite Four rounds) keeps its last position. */
export function splitMarks(placed: Placed[], splits: Split[], gap = 0): (Split & { x: number })[] {
  const byTrainer = new Map(placed.filter((p) => p.entry.trainerIndex !== undefined).map((p) => [p.entry.trainerIndex!, p]));
  const out = new Map<string, Split & { x: number }>();
  for (const s of splits) {
    const p = byTrainer.get(s.trainerIndex);
    if (!p) continue;
    const key = s.trainerName + '|' + s.cap;
    out.delete(key);
    out.set(key, { ...s, x: p.x + p.entry.width + gap / 2 });
  }
  return [...out.values()].sort((a, b) => a.x - b.x);
}

export function progressX(placed: Placed[], nextTrainerIndex: number): number {
  const p = nextTrainerIndex < 0 ? undefined : placed.find((q) => q.entry.trainerIndex === nextTrainerIndex);
  return p ? p.x + p.entry.width / 2 : totalWidth(placed);
}

export type FieldBand = { x: number; width: number; label: string; kind: string };
/**
 * Background bands behind runs of trainers that fight under the same permanent field (Run & Bun
 * area weather). Encounter cards between two trainers of the same run stay inside the band.
 */
export function fieldBands(
  placed: Placed[],
  fieldOf: (entry: Entry) => { label: string; kind: string } | undefined,
  pad = 0,
): FieldBand[] {
  const bands: FieldBand[] = [];
  let open: { first: Placed; last: Placed; label: string; kind: string } | undefined;
  const close = () => {
    if (open) bands.push({ x: open.first.x - pad, width: open.last.x + open.last.entry.width - open.first.x + 2 * pad, label: open.label, kind: open.kind });
    open = undefined;
  };
  for (const p of placed) {
    if (p.entry.kind !== 'trainer') continue;
    const field = fieldOf(p.entry);
    if (open && field?.label === open.label) open.last = p;
    else {
      close();
      if (field) open = { first: p, last: p, ...field };
    }
  }
  close();
  return bands;
}
