// Which damage roll planned turns use when the player didn't pick one for a move.
// Never a critical hit (that's the separate "Critical hits" toggle).
export type DamageMode = 'high' | 'average' | 'low' | 'worst';
export type Roll = 'min' | 'mid' | 'max';

export const DAMAGE_MODES: { value: DamageMode; label: string; title: string }[] = [
  { value: 'high', label: 'High', title: 'Every attack uses its highest roll; 2–5 hit moves hit 5 times.' },
  { value: 'average', label: 'Average', title: 'Every attack uses its middle roll (8th of 16); 2–5 hit moves hit 3 times.' },
  { value: 'low', label: 'Low', title: 'Every attack uses its lowest roll; 2–5 hit moves hit 2 times.' },
  { value: 'worst', label: 'Worst case', title: 'Your attacks use their lowest roll (2 hits), the opponent’s their highest (5 hits).' },
];

export const isDamageMode = (v: unknown): v is DamageMode => DAMAGE_MODES.some((m) => m.value === v);

/** The roll a side's attacks use under a mode. No mode = 'high', how planned turns always worked. */
export function rollFor(mode: DamageMode | undefined, side: 'player' | 'foe'): Roll {
  if (mode === 'average') return 'mid';
  if (mode === 'low') return 'min';
  if (mode === 'worst') return side === 'player' ? 'min' : 'max';
  return 'max';
}

/** Hit count a roll picks from the possible counts (2–5: highest 5, middle 3, lowest 2). */
export function hitsForRoll(choices: number[], roll: string): number {
  if (roll === 'min') return choices[0];
  if (roll === 'mid') return choices[Math.floor((choices.length - 1) / 2)];
  return choices[choices.length - 1];
}

export const rollName: Record<string, string> = { min: 'lowest', mid: 'middle', max: 'highest' };
