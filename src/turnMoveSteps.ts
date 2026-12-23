// Steps of a planned turn that several moves share: multi-hit damage, self-KO moves,
// Destiny Bond and Grudge, pivot switches and dragging moves. Used by resolveTurn in turns.ts.
import { moveEffects } from './moveEffects';
import { FOCUS_BAND_CHANCE, pct } from './chanceOdds';
import { resolveHits, splitHits } from './multiHit';
import { applyBaton, batonState, benchOf, dragBlocked } from './switchMoves';
import { bondTriggers, grudgeTriggers } from './faintMoves';
import { switchOut, contactRecoilPerHit, type TurnTools } from './turnSteps';
import type { Battle } from './engine';
import type { TurnAction, TurnSide } from './turns';

/** Shared move steps for one turn. `setB` replaces the battle the turn works on. */
export function turnMoveSteps(getB: () => Battle, setB: (next: Battle) => void, tools: TurnTools, warnings: string[]) {
  const { mon, hp, maxHP, name, setHP, hpText, event, pinchBerry } = tools;
  /** A multi-hit move, one hit at a time (see multiHit.ts). Returns what the hits did. */
  const multiHit = (side: TurnSide, target: TurnSide, a: TurnAction, amount: number, hits: number, minimumHP: number, moveName: string) => {
    const defender = mon(target);
    const before = hp(target);
    const sash = defender.item === 'Focus Sash' && tools.holdsItem(target);
    const sturdy =
      defender.ability === 'Sturdy' &&
      !['Mold Breaker', 'Teravolt', 'Turboblaze'].includes(mon(side).ability);
    const berryItem = defender.item;
    const band = getB().mode === 'rnb' && defender.item === 'Focus Band' && tools.holdsItem(target) && !getB().magicRoom && a.outcome !== 'manual';
    const result = resolveHits({
      focusBand: band && !!a.assume?.focusBand,
      hp: before,
      maxHP: maxHP(target),
      perHit: splitHits(amount, hits),
      endure: getB().mode === 'rnb' ? (sash ? 'Focus Sash' : sturdy ? 'Sturdy' : undefined) : undefined,
      berryHeal: tools.berryHeal(target),
      minimumHP,
      recoil: { hp: hp(side), perHit: contactRecoilPerHit(getB(), tools, side, moveName) },
    });
    setHP(target, result.hp);
    const count =
      result.landed >= hits ? `${hits} hits`
      : result.attackerFainted ? `${result.landed} of ${hits} hits before it faints to contact damage`
      : `${result.landed} of ${hits} hits, the rest not needed`;
    event(
      'action',
      `${name(side)} uses ${moveName}${a.critical ? ' · critical hit' : ''} · ${a.outcome} roll, ${count}: ${result.dealt} HP (${((result.dealt / maxHP(target)) * 100).toFixed(1)}%) to ${name(target)}. ${hpText(target, before, result.hp)}${!result.hp ? ' · fainted' : ''}${a.note ? ` · ${a.note}` : ''}`,
    );
    if (result.banded)
      event('action', `${name(target)} hangs on with its Focus Band through hit ${result.banded} (chosen; ${pct(FOCUS_BAND_CHANCE)} chance)${result.landed > result.banded ? ' · every later hit that would knock it out has its own chance, not assumed' : ''}.`);
    else if (band && !result.hp)
      event('note', `${name(target)}'s Focus Band: ${pct(FOCUS_BAND_CHANCE)} chance it hangs on with 1 HP on the hit that would knock it out · not assumed.`);
    if (result.endured) {
      event('action', `${name(target)} · ${result.endured} holds on through the first hit${result.landed > 1 ? ', not the next one' : ''}.`);
      if (result.endured === 'Focus Sash') {
        defender.previousItem = defender.item;
        defender.item = '';
      }
    }
    if (result.berry) {
      defender.previousItem = berryItem;
      defender.item = '';
      event('recovery', `${name(target)} · ${berryItem} eaten after hit ${result.berry.afterHit}: +${result.berry.gain} HP.`);
    }
    return result;
  };
  /** Explosion-type moves: the user faints ('always' even when it misses; 'ifHit' only when it lands). */
  const selfKO = (side: TurnSide, move: string, landed: boolean) => {
    const kind = moveEffects(move)?.selfdestruct;
    if (!kind || (kind === 'ifHit' && !landed) || !hp(side)) return;
    // Double battles: a spread Explosion faints its user only after every target was hit (see doublesTurn).
    if (getB().holdSelfKO) { getB().heldSelfKO = true; return; }
    const before = hp(side);
    setHP(side, 0);
    event('action', `${name(side)} faints from using ${move}. ${hpText(side, before, 0)}`);
  };
  /** A move just knocked out a Pokémon with Destiny Bond up: its attacker faints too. */
  const destinyBond = (side: TurnSide, targetBefore: number, move: string) => {
    const target: TurnSide = side === 'player' ? 'foe' : 'player';
    if (!targetBefore || hp(target)) return;
    const grudge = grudgeTriggers(mon(target), mon(side), move);
    if (grudge) event('action', grudge + '.');
    if (!hp(side) || !bondTriggers(mon(target), mon(side))) return;
    const before = hp(side);
    setHP(side, 0);
    event('action', `${name(target)} took ${name(side)} down with it · Destiny Bond. ${hpText(side, before, 0)}`);
  };
  /** Pokémon dragged out this turn before they moved, by the side they were on. */
  const dragged = new Map<TurnSide, string>();
  /** The user of a pivot move switches out; Baton Pass hands its stat changes and effects on. */
  const pivot = (side: TurnSide, a: TurnAction) => {
    if (!hp(side) || !benchOf(getB(), side).length) return;
    if (a.switchIndex === undefined) {
      event('note', `${name(side)} switches out after ${a.move} · choose who comes in to plan the rest.`);
      return;
    }
    const passed = a.move === 'Baton Pass' ? batonState(getB(), side) : undefined;
    setB(switchOut(getB(), tools, warnings, side, a, setB));
    if (passed) event('action', applyBaton(getB(), side, passed) + '.');
    pinchBerry(side);
  };
  /** Roar, Whirlwind, Dragon Tail, Circle Throw: the target leaves and a benched Pokémon comes in. */
  const drag = (side: TurnSide, a: TurnAction) => {
    const target: TurnSide = side === 'player' ? 'foe' : 'player';
    if (!hp(target) || !benchOf(getB(), target).length || dragBlocked(getB(), a.move, mon(target))) return;
    if (a.forcedIndex === undefined) {
      event('note', `${name(target)} is dragged out and a random Pokémon comes in · choose which one to plan the rest.`);
      return;
    }
    const out = name(target);
    if (moveEffects(a.move)?.category !== 'Status') event('action', `${out} is dragged out.`);
    setB(switchOut(getB(), tools, warnings, target, { ...a, switchIndex: a.forcedIndex }, setB, 'dragged'));
    dragged.set(target, out);
    pinchBerry(target);
  };
  return { multiHit, selfKO, destinyBond, pivot, drag, dragged };
}
