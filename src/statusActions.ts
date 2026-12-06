import { type Battle, type Mon, pokemon } from './engine';
import { grounded } from './battleEffects';

type Side = 'player' | 'foe';
/** Explicit supported effects. Hit/accuracy is chosen by the turn branch, not guessed here. */
export function statusAction(b: Battle, side: Side, move: string): string[] | undefined {
  const own = side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  const target = side === 'player' ? b.foes[b.opponent] : b.team[b.active];
  const ownSide = side === 'player' ? 'playerSide' : 'foeSide';
  const targetSide = side === 'player' ? 'foeSide' : 'playerSide';
  const events: string[] = [];
  const types = pokemon(target, b.mode).types;
  if (b.mode !== 'rnb') return;
  b.effectTurns ??= {};
  const reflectable = [
    'Toxic',
    'Will-O-Wisp',
    'Thunder Wave',
    'Glare',
    'Poison Powder',
    'Poison Gas',
    'Leech Seed',
    'Spore',
    'Sleep Powder',
    'Hypnosis',
    'Sing',
    'Lovely Kiss',
    'Grass Whistle',
  ];
  if (reflectable.includes(move) && target.ability === 'Magic Bounce') return undefined;
  if (reflectable.includes(move) && b[targetSide].isProtected) return ['Blocked by Protect'];
  if (reflectable.includes(move) && b[targetSide].isSubstitute) return ['Blocked by Substitute'];
  const statuses: Record<string, string> = {
    Toxic: 'tox',
    'Will-O-Wisp': 'brn',
    'Thunder Wave': 'par',
    Glare: 'par',
    'Poison Powder': 'psn',
    'Poison Gas': 'psn',
    Spore: 'slp',
    'Sleep Powder': 'slp',
    Hypnosis: 'slp',
    Sing: 'slp',
    'Lovely Kiss': 'slp',
    'Grass Whistle': 'slp',
  };
  if (statuses[move]) {
    const status = statuses[move];
    const powder = ['Poison Powder', 'Sleep Powder', 'Spore'].includes(move);
    const immune =
      !!target.status ||
      target.ability === 'Comatose' ||
      (own.ability === 'Prankster' && types.includes('Dark')) ||
      (grounded(b, target) && b.terrain === 'Misty') ||
      (target.ability === 'Leaf Guard' && ['Sun', 'Harsh Sunshine'].includes(b.weather)) ||
      (['tox', 'psn'].includes(status) &&
        ((types.some((t: string) => ['Poison', 'Steel'].includes(t)) &&
          own.ability !== 'Corrosion') ||
          ['Immunity', 'Pastel Veil'].includes(target.ability))) ||
      (status === 'brn' &&
        (types.includes('Fire') || ['Water Veil', 'Water Bubble'].includes(target.ability))) ||
      (status === 'par' && (types.includes('Electric') || target.ability === 'Limber')) ||
      (status === 'slp' &&
        (['Insomnia', 'Vital Spirit', 'Sweet Veil'].includes(target.ability) ||
          (grounded(b, target) && b.terrain === 'Electric'))) ||
      (['Sing', 'Grass Whistle'].includes(move) && target.ability === 'Soundproof') ||
      (move === 'Thunder Wave' &&
        (types.includes('Ground') ||
          ['Volt Absorb', 'Lightning Rod', 'Motor Drive'].includes(target.ability))) ||
      (powder &&
        (types.includes('Grass') ||
          target.ability === 'Overcoat' ||
          (target.item === 'Safety Goggles' &&
            !target.itemSuppressed &&
            target.ability !== 'Klutz')));
    if (immune) return ['Status failed: existing status, terrain or immunity'];
    target.status = status;
    if (status === 'tox') target.toxicCounter = 0;
    if (status === 'slp') {
      delete target.sleepTurnsRemaining; // Duration is random; a later branch must supply evidence.
      target.sleepTurnsElapsed = 0;
    }
    return [`${target.species}: ${status}`];
  }
  if (move === 'Leech Seed') {
    if (types.includes('Grass') || b[targetSide].isSeeded) return ['Leech Seed failed'];
    b[targetSide].isSeeded = true;
    return [`${target.species}: Leech Seed`];
  }
  const recovery = ['Recover', 'Soft-Boiled', 'Slack Off', 'Milk Drink'];
  if (recovery.includes(move)) {
    const p = pokemon(own, b.mode),
      before = p.originalCurHP;
    const after = Math.min(p.maxHP(), before + Math.max(1, Math.floor(p.maxHP() / 2)));
    own.hp = (after * 100) / p.maxHP();
    return [`${move}: +${after - before} HP`];
  }
  const weather: Record<string, [string, string]> = {
    'Rain Dance': ['Rain', 'Damp Rock'],
    'Sunny Day': ['Sun', 'Heat Rock'],
    Sandstorm: ['Sand', 'Smooth Rock'],
    Hail: ['Hail', 'Icy Rock'],
  };
  if (weather[move]) {
    if (['Harsh Sunshine', 'Heavy Rain', 'Strong Winds'].includes(b.weather))
      return ['Primal weather prevents this weather change'];
    const [value, rock] = weather[move];
    b.weather = value;
    b.effectTurns.weather =
      own.item === rock && !own.itemSuppressed && own.ability !== 'Klutz' ? 8 : 5;
    return [`${value}: ${b.effectTurns.weather} turns`];
  }
  const screens: Record<string, string> = {
    Reflect: 'isReflect',
    'Light Screen': 'isLightScreen',
    'Aurora Veil': 'isAuroraVeil',
    Tailwind: 'isTailwind',
  };
  if (screens[move]) {
    const key = screens[move];
    if (b[ownSide][key]) return [`${move} already active`];
    if (move === 'Aurora Veil' && b.weather !== 'Hail') return ['Aurora Veil needs Hail'];
    b[ownSide][key] = true;
    b.effectTurns[ownSide + '.' + key] =
      move === 'Tailwind'
        ? 4
        : own.item === 'Light Clay' && !own.itemSuppressed && own.ability !== 'Klutz'
          ? 8
          : 5;
    return [`${move}: ${b.effectTurns[ownSide + '.' + key]} turns`];
  }
  if (['Stealth Rock', 'Sticky Web', 'Spikes', 'Toxic Spikes'].includes(move)) {
    if (target.ability === 'Magic Bounce') return undefined;
    const key = {
      'Stealth Rock': 'isSR',
      'Sticky Web': 'isStickyWeb',
      Spikes: 'spikes',
      'Toxic Spikes': 'toxicSpikes',
    }[move]!;
    b[targetSide][key] = ['spikes', 'toxicSpikes'].includes(key)
      ? Math.min(key === 'spikes' ? 3 : 2, (b[targetSide][key] || 0) + 1)
      : true;
    return [`${move}: ${b[targetSide][key]}`];
  }
  // Damage dex's boost metadata is used only for the explicit pure setup set.
  const boosts: Record<string, Partial<Mon['boosts']>> = {
    'Swords Dance': { atk: 2 },
    'Nasty Plot': { spa: 2 },
    Agility: { spe: 2 },
    'Dragon Dance': { atk: 1, spe: 1 },
    'Calm Mind': { spa: 1, spd: 1 },
    'Bulk Up': { atk: 1, def: 1 },
    'Iron Defense': { def: 2 },
    Amnesia: { spd: 2 },
    'Quiver Dance': { spa: 1, spd: 1, spe: 1 },
    'Shell Smash': { atk: 2, spa: 2, spe: 2, def: -1, spd: -1 },
    'Work Up': { atk: 1, spa: 1 },
    'Hone Claws': { atk: 1 },
  };
  if (boosts[move]) {
    for (const [key, value] of Object.entries(boosts[move])) {
      const stat = key as keyof Mon['boosts'];
      const change = value! * (own.ability === 'Contrary' ? -1 : own.ability === 'Simple' ? 2 : 1);
      own.boosts[stat] = Math.max(-6, Math.min(6, own.boosts[stat] + change));
      events.push(`${stat}: ${own.boosts[stat] >= 0 ? '+' : ''}${own.boosts[stat]}`);
    }
    if (move === 'Hone Claws')
      own.accuracy = Math.max(
        -6,
        Math.min(
          6,
          (own.accuracy || 0) +
            (own.ability === 'Contrary' ? -1 : own.ability === 'Simple' ? 2 : 1),
        ),
      );
    return events;
  }
  return undefined;
}
