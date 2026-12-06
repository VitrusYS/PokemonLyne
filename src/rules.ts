// Nuzlocke rule checks. Every profile follows the same rules; the app warns and never blocks.
// Warnings come from two places: the current state (team above the level cap) and rule breaks
// recorded while the game was watched (a catch in a used area, a duplicate catch, a dead
// Pokémon sent into battle). The player can dismiss each warning.
import type { Mon } from './engine';
import type { RunEvent } from './runEvents';
import type { RunData } from './workspace';

export type RuleBreak = Extract<RunEvent, { kind: 'rule' }>;
export type LevelCap = { cap: number; name: string };
export type RuleWarning = { id: string; kind: 'over-cap' | RuleBreak['rule']; text: string; at?: number };

/** Names a Pokémon the way the game does: nickname when it has one. */
export const monName = (m: { species: string; nickname?: string }) =>
  m.nickname && m.nickname !== m.species ? `${m.nickname} (${m.species})` : m.species;

/** Living team members above the cap of the next fight. */
export function overCap(party: Mon[], cap: LevelCap | undefined, deaths: RunData['deaths'] = {}): Mon[] {
  if (!cap) return [];
  return party.filter((m) => !m.isEgg && !deaths[m.id] && m.level > cap.cap);
}

/**
 * Open warnings for a run. `areaName` turns a claim key into the area's display name.
 * Dismissed warnings (by id) are left out.
 */
export function ruleWarnings(run: RunData, cap: LevelCap | undefined, areaName: (key: string) => string = (k) => k): RuleWarning[] {
  const dismissed = run.dismissedWarnings ?? {};
  const warnings: RuleWarning[] = [];
  const over = overCap(run.party, cap, run.deaths);
  if (over.length && cap) {
    // The id covers who is over which cap, so a new Pokémon going over warns again.
    const id = `cap:${cap.cap}:${over.map((m) => m.id).sort().join(',')}`;
    const list = over.map((m) => `${monName(m)} Lv. ${m.level}`).join(', ');
    warnings.push({ id, kind: 'over-cap', text: `Above the level cap ${cap.cap} for ${cap.name}: ${list}` });
  }
  for (const event of run.events ?? []) {
    if (event.kind !== 'rule') continue;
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
