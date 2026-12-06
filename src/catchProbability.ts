import { type Battle, pokemon } from './engine';

export const CATCH_BALLS = [
  'Poké Ball',
  'Great Ball',
  'Ultra Ball',
  'Quick Ball',
  'Timer Ball',
  'Dive Ball',
  'Net Ball',
  'Dusk Ball',
  'Nest Ball',
  'Repeat Ball',
  'Dream Ball',
  'Luxury Ball',
  'Premier Ball',
  'Heal Ball',
  'Beast Ball',
  'Master Ball',
] as const;
export type CatchBall = (typeof CATCH_BALLS)[number];

/** Matched ROM 0806D3C8: integer arithmetic and four ordinary shake checks. */
export function ordinaryCatchChance(
  rate: number,
  currentHP: number,
  maxHP: number,
  multiplier: number,
  status: string,
) {
  if (
    !Number.isInteger(rate) ||
    rate < 0 ||
    rate > 255 ||
    maxHP <= 0 ||
    currentHP <= 0 ||
    currentHP > maxHP
  )
    return undefined;
  let value = Math.floor(
    (Math.floor(rate * multiplier) * (3 * maxHP - 2 * currentHP)) / (3 * maxHP),
  );
  if (['slp', 'frz'].includes(status)) value *= 2;
  else if (['psn', 'tox', 'brn', 'par'].includes(status)) value = Math.floor(value * 1.5);
  if (value >= 255) return 1;
  if (value <= 0) return 0;
  const threshold = Math.min(
    65536,
    Math.floor(
      1048560 / Math.floor(Math.sqrt(Math.floor(Math.sqrt(Math.floor(16711680 / value))))),
    ),
  );
  return (threshold / 65536) ** 4;
}

export function catchProbability(battle: Battle, ball: CatchBall) {
  if (battle.emptyFoe || battle.doubles || battle.liveInfo?.battleType === 'trainer')
    return { note: 'Catch probability is available for a living single wild target.' };
  const target = battle.foes[battle.opponent],
    p = pokemon(target, battle.mode);
  if (p.originalCurHP <= 0) return { note: 'A fainted target cannot be caught.' };
  if (ball === 'Master Ball') return { min: 1, max: 1, note: 'Guaranteed ordinary wild capture.' };
  if (target.catchRate === undefined)
    return {
      note: 'Catch rate unknown. Reload the updated Lua reader to import the ROM’s species catch rate.',
    };
  let multipliers = [1],
    condition = '';
  const conditional = (boost: number, label: string) => {
    multipliers = [1, boost];
    condition = label + ' is not detected yet; range shows inactive → active.';
  };
  switch (ball) {
    case 'Great Ball':
      multipliers = [1.5];
      break;
    case 'Ultra Ball':
      multipliers = [2];
      break;
    case 'Quick Ball':
      if (battle.turn === undefined) conditional(5, 'First-turn bonus');
      else multipliers = [battle.turn === 1 ? 5 : 1];
      break;
    case 'Timer Ball':
      if (battle.turn === undefined) {
        multipliers = [1, 4];
        condition = 'Turn count unknown.';
      } else multipliers = [Math.min(4, 1 + 0.3 * (battle.turn - 1))];
      break;
    case 'Net Ball':
      multipliers = [p.types.some((t: string) => ['Water', 'Bug'].includes(t)) ? 3.5 : 1];
      break;
    case 'Dive Ball':
      conditional(3.5, 'Dive/surf/fishing encounter bonus');
      break;
    case 'Dusk Ball':
      conditional(3, 'Darkness/cave bonus');
      break;
    case 'Repeat Ball':
      conditional(3.5, 'Previously caught species bonus');
      break;
    case 'Nest Ball':
      multipliers = [target.level < 30 ? (41 - target.level) / 10 : 1];
      break;
    case 'Dream Ball':
      multipliers = [target.status === 'slp' || target.ability === 'Comatose' ? 4 : 1];
      break;
    case 'Beast Ball':
      multipliers = [target.isUltraBeast ? 5 : 0.1];
      break;
  }
  if (target.isUltraBeast && ball !== 'Beast Ball') multipliers = [0.1];
  const chances = multipliers.map(
    (multiplier) =>
      ordinaryCatchChance(
        target.catchRate!,
        p.originalCurHP,
        p.maxHP(),
        multiplier,
        target.status,
      )!,
  );
  return {
    min: Math.min(...chances),
    max: Math.max(...chances),
    note: [
      condition,
      'Ordinary capture estimate; the Pokédex/critical-capture bonus is not imported yet. Route conditions will be connected later.',
    ]
      .filter(Boolean)
      .join(' '),
  };
}
