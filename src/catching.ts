import { switchEntry, fieldUnknown } from './battleEffects';
import {
  type Battle,
  type Mon,
  clone,
  damage,
  generation,
  pokemon,
  moveRestriction,
} from './engine';
import { statusAction } from './statusActions';
import { moveEffects, secondaryEffects, harmlessCatchStatus } from './moveEffects';
import { resolveTurn, turnInput } from './turns';

const statusMoves: Record<string, string> = { brn: 'Will-O-Wisp', psn: 'Poison Gas', tox: 'Toxic' };
const damageStatuses = (name: string) =>
  secondaryEffects(moveEffects(name)).flatMap((e) =>
    e.status && statusMoves[e.status] ? [e.status] : [],
  );

export function catchOverview(b: Battle) {
  if (b.emptyFoe || b.emptyPlayer || b.doubles) return null;
  b = { ...b, box: [], pc: undefined }; // PC contents cannot affect this turn; avoid cloning them for each projection.
  const target = pokemon(b.foes[b.opponent], b.mode),
    targetHP = target.originalCurHP;
  if (targetHP <= 0) return null;
  return {
    targetHP,
    maxHP: target.maxHP(),
    types: target.types as string[],
    team: b.team.map((mon, index) => {
      const entry =
        index !== b.active && pokemon(mon, b.mode).originalCurHP > 0
          ? switchEntry(b, 'player', index)
          : null;
      const position = entry?.battle ?? { ...b, active: index };
      const hp = pokemon(position.team[index], b.mode).originalCurHP;
      const moves = mon.moves
        .map((name, slot) => {
          if (!name) return null;
          const data = generation(b.mode).moves.get(name.toLowerCase().replace(/[^a-z0-9]/g, ''));
          // For catch risk, always use maximum possible hit count, never the UI's average.
          const hits = data?.multihit;
          const maxHits = typeof hits === 'number' ? hits : hits?.[1];
          const test = maxHits
            ? {
                ...position,
                team: position.team.map((m, i) =>
                  i === index ? { ...m, hits: { ...m.hits, [name]: maxHits } } : m,
                ),
              }
            : position;
          const normal = damage(test, 'player', name),
            crit = damage(test, 'player', name, true);
          const unavailable =
            !!moveRestriction(mon, b.mode, name, slot) || hp <= 0 || !!mon.isEgg || !!mon.dead;
          const unknown = !!(
            normal.error ||
            crit.error ||
            normal.category === 'Manual' ||
            crit.category === 'Manual'
          );
          const worst = Math.max(normal.max, crit.max);
          const leavesOne = ['False Swipe', 'Hold Back'].includes(name);
          const action = turnInput(test);
          action.player.move = name;
          action.player.critical = true;
          action.foe.outcome = 'skip';
          action.first = 'player';
          const projected = hp > 0 ? resolveTurn(test, action) : undefined;
          const noncrit =
            hp > 0
              ? resolveTurn(test, { ...action, player: { ...action.player, critical: false } })
              : undefined;
          const projections = [projected, noncrit];
          const remaining = projections.every((p) => p && !p.error)
            ? Math.min(
                ...projections.map(
                  (p) => pokemon(p!.battle.foes[b.opponent], b.mode).originalCurHP,
                ),
              )
            : undefined;
          const yourRemaining = projections.every((p) => p && !p.error)
            ? Math.min(
                ...projections.map((p) => pokemon(p!.battle.team[index], b.mode).originalCurHP),
              )
            : undefined;
          return {
            name,
            unavailable,
            normal,
            worst,
            remaining,
            yourRemaining,
            warnings: projected?.warnings ?? [],
            status: projected?.battle.foes[b.opponent].status,
            label: unavailable
              ? 'Unavailable'
              : unknown
                ? 'Needs review'
                : remaining === 0 && (leavesOne || worst < targetHP)
                  ? 'Can KO target by end of turn'
                  : normal.category === 'Status'
                    ? 'Check effect'
                    : leavesOne
                      ? 'Direct hit leaves ≥1 HP'
                      : worst >= targetHP
                        ? 'Can KO target'
                        : worst === 0
                          ? 'No direct damage'
                          : 'Below current HP, including crit',
          };
        })
        .filter((m): m is NonNullable<typeof m> => !!m);
      const incoming = b.foes[b.opponent].moves
        .map((name, slot) => {
          if (!name || b.foes[b.opponent].pp?.[slot] === 0) return null;
          const data = generation(b.mode).moves.get(name.toLowerCase().replace(/[^a-z0-9]/g, ''));
          const hits = data?.multihit,
            maxHits = typeof hits === 'number' ? hits : hits?.[1];
          const test = maxHits
            ? {
                ...position,
                foes: position.foes.map((m, i) =>
                  i === b.opponent ? { ...m, hits: { ...m.hits, [name]: maxHits } } : m,
                ),
              }
            : position;
          const normal = damage(test, 'foe', name),
            crit = damage(test, 'foe', name, true);
          const action = turnInput(test);
          action.foe.move = name;
          if (normal.category === 'Status' && harmlessCatchStatus(name))
            action.foe.outcome = 'skip';
          action.foe.critical = true;
          action.player.outcome = 'skip';
          action.first = 'foe';
          const projected = hp > 0 ? resolveTurn(test, action) : undefined;
          const noncrit =
            hp > 0
              ? resolveTurn(test, { ...action, foe: { ...action.foe, critical: false } })
              : undefined;
          const projections = [projected, noncrit];
          let remaining = projections.every((p) => p && !p.error)
            ? Math.min(
                ...projections.map((p) => pokemon(p!.battle.team[index], b.mode).originalCurHP),
              )
            : undefined;
          let statusLoss = 0,
            addedStatus = '';
          for (const status of damageStatuses(name)) {
            const probe = clone(test),
              beforeStatus = probe.team[index].status;
            statusAction(probe, 'foe', statusMoves[status]);
            if (probe.team[index].status === beforeStatus) continue;
            addedStatus = status;
            if (
              mon.ability === 'Magic Guard' ||
              (['psn', 'tox'].includes(status) && mon.ability === 'Poison Heal')
            )
              continue;
            const divisor =
              status === 'psn' ? 8 : status === 'tox' ? 16 : mon.ability === 'Heatproof' ? 32 : 16;
            statusLoss = Math.max(
              statusLoss,
              Math.max(1, Math.floor(pokemon(mon, b.mode).maxHP() / divisor)),
            );
          }
          if (remaining !== undefined) remaining = Math.max(0, remaining - statusLoss);
          return {
            name,
            remaining,
            targetRemaining: projections.every((p) => p && !p.error)
              ? Math.min(
                  ...projections.map(
                    (p) => pokemon(p!.battle.foes[b.opponent], b.mode).originalCurHP,
                  ),
                )
              : undefined,
            worst: Math.max(normal.max, crit.max),
            unknown: !!(
              (addedStatus && ['Guts', 'Toxic Boost', 'Synchronize'].includes(mon.ability)) ||
              normal.error ||
              crit.error ||
              normal.category === 'Manual' ||
              crit.category === 'Manual'
            ),
          };
        })
        .filter((m): m is NonNullable<typeof m> => !!m);
      return {
        index,
        mon: position.team[index],
        hp,
        entry: entry?.report,
        moves,
        incoming,
        worstIncoming: Math.max(0, ...incoming.map((m) => m.worst)),
        worstRemaining:
          incoming.every((m) => m.remaining !== undefined) && incoming.length
            ? Math.min(...incoming.map((m) => m.remaining!))
            : undefined,
        unknown:
          !incoming.length ||
          incoming.some((m) => m.unknown) ||
          !!entry?.report.warnings.some(
            (w) =>
              !w.startsWith('Entry abilities') &&
              !(
                w.startsWith('Gravity unknown') &&
                !b.playerSide.spikes &&
                !b.playerSide.toxicSpikes &&
                !b.playerSide.isStickyWeb
              ),
          ),
      };
    }),
  };
}

/** Conservative one-turn subset driven by sourced effects, not hand-maintained move categories. */
// shortcut: scripted/unsupported interactions stay excluded until their Run & Bun handlers are modeled.
export function catchOptions(b: Battle, overview = catchOverview(b)) {
  if (!overview) return { moves: [], switches: [], review: false };
  if (
    ['weather', 'terrain', 'playerSide.isSeeded', 'foeSide.isSeeded'].some((key) =>
      fieldUnknown(b, key),
    )
  )
    return { moves: [], switches: [], review: true };
  const target = b.foes[b.opponent];
  const reactive = (mon: Mon) =>
    ['Weakness Policy', 'Red Card', 'Eject Button', 'Eject Pack'].includes(mon.item) ||
    [
      'Anger Point',
      'Berserk',
      'Justified',
      'Rattled',
      'Weak Armor',
      'Defiant',
      'Competitive',
      'Stamina',
    ].includes(mon.ability);
  const supportsDamage = (position: Battle, side: 'player' | 'foe', name: string) => {
    const meta = moveEffects(name);
    if (
      !meta ||
      meta.category === 'Status' ||
      (meta.scripted && !['False Swipe', 'Hold Back'].includes(name)) ||
      meta.selfdestruct ||
      meta.selfSwitch ||
      meta.forceSwitch ||
      meta.ohko ||
      meta.volatileStatus ||
      meta.struggleRecoil ||
      meta.mindBlownRecoil ||
      meta.chloroblastRecoil ||
      meta.self?.volatileStatus ||
      Object.entries(meta.self?.boosts ?? {}).some(([k, n]) => ['def', 'spd'].includes(k) && n < 0)
    )
      return false;
    const data = generation(b.mode).moves.get(name.toLowerCase().replace(/[^a-z0-9]/g, ''));
    const defender =
      side === 'player' ? position.foes[position.opponent] : position.team[position.active];
    // Reactive boosts/status can change the later action; independent damage bounds cannot cover them.
    if (reactive(defender)) return false;
    if (
      data?.flags?.contact &&
      [
        'Flame Body',
        'Poison Point',
        'Effect Spore',
        'Mummy',
        'Wandering Spirit',
        'Cute Charm',
      ].includes(defender.ability)
    )
      return false;
    if (
      data?.multihit &&
      data.flags?.contact &&
      (['Rough Skin', 'Iron Barbs'].includes(defender.ability) || defender.item === 'Rocky Helmet')
    )
      return false;
    for (const secondary of secondaryEffects(meta)) {
      if (secondary.volatileStatus && secondary.volatileStatus !== 'flinch') return false;
      if (
        secondary.self?.volatileStatus ||
        Object.entries(secondary.self?.boosts ?? {}).some(
          ([k, n]) => ['def', 'spd'].includes(k) && n < 0,
        )
      )
        return false;
      if (
        side === 'foe' &&
        Object.entries(secondary.boosts ?? {}).some(([k, n]) => ['atk', 'spa'].includes(k) && n > 0)
      )
        return false;
    }
    if (side === 'player')
      for (const status of damageStatuses(name)) {
        const probe = clone(position),
          victim = probe.foes[probe.opponent],
          before = victim.status;
        statusAction(probe, side, statusMoves[status]);
        if (victim.status !== before) return false;
      }
    return true;
  };
  const supportedEnemy = (position: Battle) =>
    target.moves.every(
      (name, slot) =>
        !name ||
        !!moveRestriction(target, b.mode, name, slot) ||
        harmlessCatchStatus(name) ||
        supportsDamage(position, 'foe', name),
    );
  const active = overview.team[b.active];
  const canSurvive = (row: typeof active) =>
    !reactive(row.mon) &&
    !row.mon.dead &&
    !row.mon.isEgg &&
    row.hp > 0 &&
    !row.unknown &&
    row.worstRemaining !== undefined &&
    row.worstRemaining > 0;
  const foeLoss = Math.max(
    0,
    ...active.incoming.map((x) =>
      x.targetRemaining === undefined ? overview.targetHP : overview.targetHP - x.targetRemaining,
    ),
  );
  const moves =
    !supportedEnemy(b) || !canSurvive(active)
      ? []
      : active.moves
          .filter((m) => {
            if (m.unavailable || m.remaining === undefined || m.yourRemaining === undefined)
              return false;
            if (m.normal.category === 'Status') {
              if (!['par', 'slp'].includes(m.status ?? '') || target.status === m.status)
                return false;
            } else if (!supportsDamage(b, 'player', m.name) || m.worst <= 0) return false;
            const ownLoss = active.hp - active.worstRemaining!;
            return m.remaining > foeLoss && Math.min(active.hp, m.yourRemaining) > ownLoss;
          })
          .map((m) => ({ ...m, remaining: m.remaining! - foeLoss }));
  const switches = overview.team.filter(
    (r) =>
      r.index !== b.active &&
      ![
        'Drizzle',
        'Drought',
        'Sand Stream',
        'Snow Warning',
        'Intimidate',
        'Download',
        'Intrepid Sword',
        'Dauntless Shield',
        'Imposter',
        'Trace',
        'Neutralizing Gas',
      ].includes(r.mon.ability) &&
      supportedEnemy({
        ...b,
        active: r.index,
        team: b.team.map((m, i) => (i === r.index ? r.mon : m)),
      }) &&
      canSurvive(r) &&
      r.incoming.every((x) => x.targetRemaining !== undefined && x.targetRemaining > 0),
  );
  return {
    moves,
    switches,
    review:
      !supportedEnemy(b) ||
      active.unknown ||
      active.moves.some(
        (m) =>
          !m.unavailable && m.normal.category !== 'Status' && !supportsDamage(b, 'player', m.name),
      ),
  };
}
