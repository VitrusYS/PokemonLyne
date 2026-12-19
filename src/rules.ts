// Nuzlocke rule checks. Every profile follows the same rules; the app warns and never blocks.
// Warnings come from rule breaks recorded while the game was watched (a dead Pokémon sent into
// battle; older runs also have warnings for catches in a used area and duplicate catches, which
// now get an Illegal tag instead). The game itself enforces level caps, so there is no cap warning.
// The player can dismiss each warning.
import type { RunEvent } from './runEvents';
import type { RunData } from './workspace';

export type RuleBreak = Extract<RunEvent, { kind: 'rule' }>;
export type RuleWarning = { id: string; kind: RuleBreak['rule']; text: string; at?: number };

/** Names a Pokémon the way the game does: nickname when it has one. */
export const monName = (m: { species: string; nickname?: string }) =>
  m.nickname && m.nickname !== m.species ? `${m.nickname} (${m.species})` : m.species;

/**
 * Open warnings for a run. `areaName` turns a claim key into the area's display name.
 * Dismissed warnings (by id) are left out.
 */
export function ruleWarnings(run: RunData, areaName: (key: string) => string = (k) => k): RuleWarning[] {
  const dismissed = run.dismissedWarnings ?? {};
  const warnings: RuleWarning[] = [];
  for (const event of run.events ?? []) {
    if (event.kind !== 'rule' || event.marked) continue;
    const id = `rule:${event.rule}:${event.at}:${event.monId ?? event.species}`;
    const who = monName(event);
    const where = event.areaKey ? areaName(event.areaKey) : '';
    const text =
      event.rule === 'used-area'
        ? `Caught ${who}${where ? ` on ${where}` : ''}, but the area's encounter was already used`
        : event.rule === 'dupe-catch'
          ? `Caught ${who}${where ? ` on ${where}` : ''}, a family you already own`
          : `${who} died earlier and was used in battle${event.trainerName ? ` against ${event.trainerName}` : ''}`;
    warnings.push({ id, kind: event.rule, text, at: event.at });
  }
  return warnings.filter((w) => !dismissed[w.id]);
}

export function dismissWarning(run: RunData, id: string, now = Date.now()): RunData {
  return { ...run, dismissedWarnings: { ...(run.dismissedWarnings ?? {}), [id]: now } };
}
