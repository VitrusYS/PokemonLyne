import { importLiveSnapshot, type LiveState } from './live';

/** Bounded transport journal. Legacy producers still supply their current snapshot. */
function observationItems(snapshot: any): any[] {
  if (
    !snapshot ||
    snapshot.schemaVersion !== 1 ||
    !['party', 'error'].includes(snapshot.kind) ||
    typeof snapshot.sessionId !== 'string' ||
    !snapshot.sessionId ||
    !Number.isSafeInteger(snapshot.sequence) ||
    snapshot.sequence < 1 ||
    ((snapshot.kind === 'error' || snapshot.observations !== undefined) &&
      (typeof snapshot.profile !== 'string' ||
        !Number.isSafeInteger(snapshot.capturedAt) ||
        snapshot.capturedAt < 0))
  )
    throw new Error('Invalid observation snapshot header');
  const items = snapshot.observations === undefined ? [] : snapshot.observations;
  if (!Array.isArray(items) || items.length > 32)
    throw new Error('Invalid battle observation buffer');
  let sequence = 0;
  for (const item of items) {
    if (
      !item ||
      item.observations !== undefined ||
      item.kind === 'error' ||
      item.sessionId !== snapshot.sessionId ||
      item.profile !== snapshot.profile ||
      !Number.isSafeInteger(item.sequence) ||
      item.sequence <= sequence ||
      item.sequence > snapshot.sequence ||
      !Number.isSafeInteger(item.capturedAt) ||
      item.capturedAt < 0 ||
      item.capturedAt > snapshot.capturedAt ||
      (item.saveIdentity?.key &&
        snapshot.saveIdentity?.key &&
        item.saveIdentity.key !== snapshot.saveIdentity.key)
    )
      throw new Error('Invalid battle observation order or identity');
    sequence = item.sequence;
  }
  // Prefer the current record when it is also the final buffered observation (it has PC data).
  if (snapshot.kind === 'error') return items;
  return [...(sequence === snapshot.sequence ? items.slice(0, -1) : items), snapshot];
}
export function decodeObservations(snapshot: any): LiveState[] {
  return observationItems(snapshot).map((item) => importLiveSnapshot(item));
}
/** Consume every received position once, even when React batches several feed updates. */
export class LiveObservationQueue {
  private session = '';
  private sequence = 0;
  private pending: LiveState[] = [];
  /** Observations that could not be read and were left out. */
  skipped = 0;
  push(snapshot: any) {
    const items = observationItems(snapshot);
    const last = snapshot.sessionId === this.session ? this.sequence : 0;
    const fresh = items.filter((item) => item.sequence > last);
    // A record the app can't read is skipped (a gap) instead of refusing the whole buffer: it stays
    // in the reader's buffer for many updates and would otherwise drop every observation around it.
    for (const item of fresh) {
      try {
        this.pending.push(importLiveSnapshot(item));
      } catch {
        this.skipped++;
      }
    }
    this.session = snapshot.sessionId;
    this.sequence = fresh.length ? fresh.at(-1).sequence : last;
    // A suspended tab cannot accumulate unbounded memory. Turn gaps remain explicit.
    if (this.pending.length > 256) this.pending = this.pending.slice(-256);
  }
  drain() {
    const pending = this.pending;
    this.pending = [];
    return pending;
  }
}
