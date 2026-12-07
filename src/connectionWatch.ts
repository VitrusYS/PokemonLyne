// Watches the game feed so a lost connection is noticed without flashing on every short gap.
// idle      – live tracking off, or the game hasn't connected since the page opened
// live      – the game is sending updates
// gap       – updates stopped a moment ago; still shown as connected
// lost      – updates stopped for longer than the grace time; the player is told (and a chime plays once)
// dismissed – the player closed the reminder; it comes back only after the next reconnect + loss

export type WatchPhase = 'idle' | 'live' | 'gap' | 'lost' | 'dismissed';
export type Watch = { phase: WatchPhase; since: number; chime: boolean };

export const LIVE_LABEL = 'Connected';
export const GAP_HOLD_MS = 5000;
export const LOST_AFTER_MS = 20000;

export const initialWatch = (): Watch => ({ phase: 'idle', since: 0, chime: false });

export function stepWatch(
  watch: Watch,
  { label, now, enabled }: { label: string; now: number; enabled: boolean },
): Watch {
  if (!enabled) return watch.phase === 'idle' && !watch.chime ? watch : initialWatch();
  if (label === LIVE_LABEL) return watch.phase === 'live' && !watch.chime ? watch : { phase: 'live', since: now, chime: false };
  switch (watch.phase) {
    case 'live':
      return { phase: 'gap', since: now, chime: false };
    case 'gap':
      return now - watch.since >= LOST_AFTER_MS ? { phase: 'lost', since: watch.since, chime: true } : watch;
    case 'lost':
      return watch.chime ? { ...watch, chime: false } : watch;
    default:
      return watch;
  }
}

export const dismissLost = (watch: Watch): Watch =>
  watch.phase === 'lost' ? { ...watch, phase: 'dismissed', chime: false } : watch;

/** The connection text to show: brief gaps keep showing "Connected" so the status doesn't flicker. */
export const shownLabel = (watch: Watch, label: string, now: number) =>
  watch.phase === 'live' || (watch.phase === 'gap' && now - watch.since < GAP_HOLD_MS) ? LIVE_LABEL : label;
