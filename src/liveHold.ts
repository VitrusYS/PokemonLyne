// Keeps Live steady while the game animates or the player is in the bag or party menu: the
// reader marks those updates as in progress, and Live keeps showing the last settled turn of
// the same fight until the game is back at a decision.
import type { Battle } from './engine';

type FeedState = { phase?: string; battle?: Battle } | undefined;
export type Held = {
  /** The last settled battle, remembered for the next update. */
  settled: Battle | null;
  /** The battle to show. */
  battle: Battle | undefined;
  /** True while an in-progress update is replaced by the settled one. */
  holding: boolean;
};

/** Same game session and the same opposing party. */
export function sameFight(a: Battle | null | undefined, b: Battle | null | undefined): boolean {
  if (!a || !b) return false;
  return (
    a.liveInfo?.session === b.liveInfo?.session &&
    a.foes.map((f) => f.id).join() === b.foes.map((f) => f.id).join()
  );
}

const settledTurn = (b: Battle) => !b.liveInfo?.updating && !b.emptyFoe && !b.emptyPlayer;

/** What Live shows for this feed update, given the last settled battle. */
export function holdSettled(previous: Battle | null, state: FeedState): Held {
  const incoming = state?.battle;
  let settled = previous;
  if (state?.phase !== 'active') settled = null;
  else if (incoming && settledTurn(incoming)) settled = incoming;
  const holding = !!(incoming?.liveInfo?.updating && sameFight(settled, incoming));
  return { settled, battle: holding ? settled! : incoming, holding };
}
