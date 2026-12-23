import catalog from './data/move-effects.json';
import { generation } from './engine';
import { RNB_SECONDARY_CHANCE } from './rnbRules';

export type MoveEffect = {
  category?: string;
  target?: string;
  status?: string;
  volatileStatus?: string;
  boosts?: Record<string, number>;
  self?: MoveEffect;
  secondary?: MoveEffect | null;
  secondaries?: MoveEffect[];
  chance?: number;
  /** Showdown crit ratio: 2 = one stage higher (expansion highCritRatio). */
  critRatio?: number;
  recoil?: number[];
  drain?: number[];
  heal?: number[];
  multihit?: number | number[];
  flags?: Record<string, number>;
  selfdestruct?: string;
  selfSwitch?: boolean | string;
  forceSwitch?: boolean;
  struggleRecoil?: boolean;
  mindBlownRecoil?: boolean;
  chloroblastRecoil?: boolean;
  sideCondition?: string;
  slotCondition?: string;
  pseudoWeather?: string;
  weather?: string;
  terrain?: string;
  ohko?: boolean | string;
  scripted?: boolean;
};
const records: Record<string, MoveEffect> = { ...(catalog.moves as Record<string, MoveEffect>) };
// Run & Bun's changed secondary-effect chances (Move Changes sheet).
for (const [id, chance] of Object.entries(RNB_SECONDARY_CHANCE))
  if (records[id]?.secondary) records[id] = { ...records[id], secondary: { ...records[id].secondary, chance } };
// The move data keeps these user stat changes outside `self` (Showdown selfBoost / onAfterMoveSecondarySelf): Clanging
// Scales −1 Defense and Scale Shot +1 Speed −1 Defense once the move is over (Gen 8, expansion).
records.clangingscales = { ...records.clangingscales, self: { boosts: { def: -1 } } };
records.scaleshot = { ...records.scaleshot, self: { boosts: { spe: 1, def: -1 } } };
export const moveEffects = (name: string) => records[name.toLowerCase().replace(/[^a-z0-9]/g, '')];
export const secondaryEffects = (effect?: MoveEffect) =>
  effect?.secondaries ?? (effect?.secondary ? [effect.secondary] : []);

/** Classification only: Sylmar's Run & Bun values stay authoritative for damage mechanics. */
export function moveCategories(name: string, mode = 'rnb') {
  const effect = moveEffects(name);
  if (!effect) return ['unknown'];
  const actual = generation(mode).moves.get(name.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const tags = new Set<string>();
  if (actual?.recoil || effect.recoil) tags.add('recoil');
  if (actual?.drain || effect.drain) tags.add('drain');
  if (effect.heal) tags.add('healing');
  if (actual?.multihit || effect.multihit) tags.add('multi-hit');
  if (effect.status) tags.add('status');
  if (effect.boosts || effect.self?.boosts) tags.add('stat-change');
  if (effect.volatileStatus) tags.add('volatile');
  if (
    effect.selfdestruct ||
    effect.struggleRecoil ||
    effect.mindBlownRecoil ||
    effect.chloroblastRecoil
  )
    tags.add('self-damage');
  if (effect.selfSwitch || effect.forceSwitch) tags.add('switch');
  for (const secondary of secondaryEffects(effect)) {
    tags.add('secondary');
    if (secondary.status) tags.add('secondary-status');
    if (secondary.volatileStatus) tags.add('secondary-volatile');
    if (secondary.boosts || secondary.self?.boosts) tags.add('secondary-stat-change');
  }
  if (effect.scripted) tags.add('scripted');
  return [...tags];
}

/** This status cannot increase damage to the wild target before our action. */
export function harmlessCatchStatus(name: string) {
  const m = moveEffects(name);
  return (
    !!m &&
    m.category === 'Status' &&
    (!m.scripted || name === 'Splash') &&
    !m.status &&
    !m.volatileStatus &&
    !m.heal &&
    !m.selfdestruct &&
    !m.selfSwitch &&
    !m.forceSwitch &&
    !m.sideCondition &&
    !m.slotCondition &&
    !m.pseudoWeather &&
    !m.weather &&
    !m.terrain &&
    (m.target === 'self'
      ? !Object.entries(m.boosts ?? {}).some(([k, n]) => ['def', 'spd'].includes(k) && n < 0)
      : !Object.entries(m.boosts ?? {}).some(([k, n]) => ['atk', 'spa'].includes(k) && n > 0))
  );
}
