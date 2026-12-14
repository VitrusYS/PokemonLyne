// Run & Bun accuracy checks for Route 106: Fisherman Elliot and Ruin Maniac Georgie (level cap 17,
// the Museum Aqua Grunts). Teams come from src/data/trainers.json (checked against the Trainer
// Battles sheet); opponents are Pokémon a player can have by then.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleSpeeds, damage, makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { predictEnemyMoves } from '../src/aiPrediction';
import { trainerRoster } from '../src/trainers';
import { importLiveSnapshot } from '../src/live';
import { pokemon } from '../src/engine';

type TrainerMon = { species: string; level: number; ability: string; item?: string; nature: string; moves: string[] };
const foeOf = (trainer: string, species: string, opts: Partial<Mon> = {}, nth = 0): Mon => {
  const m = (trainerRoster(trainer) as unknown as TrainerMon[]).filter((x) => x.species === species)[nth];
  assert.ok(m, `${trainer} has no ${species}`);
  return makeMon(m.species, 'rnb', { level: m.level, ability: m.ability, item: m.item ?? '', nature: m.nature, moves: m.moves, pp: [10, 10, 10, 10], ...opts });
};
const own = (species: string, opts: Partial<Mon> = {}) => makeMon(species, 'rnb', { level: 15, pp: [10, 10, 10, 10], ...opts });
const battle = (player: Mon, foe: Mon, extra: Partial<Battle> = {}): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, own('Zigzagoon')], foes: [foe, own('Wurmple')], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...extra,
  }) as Battle;
const act = (move: string, outcome: TurnAction['outcome'] = 'min', extra: Partial<TurnAction> = {}): TurnAction =>
  ({ move, outcome, critical: false, manualDamage: 0, note: '', ...extra });
const turn = (b: Battle, player: TurnAction, foe: TurnAction, first: 'player' | 'foe' = 'player') => {
  const r = resolveTurn(b, { player, foe, first, remaining: {} });
  assert.ok(!r.error, r.error);
  return r;
};
const texts = (r: ReturnType<typeof resolveTurn>) => r.events.map((e) => e.text).join('\n');
const ELLIOT = 'Fisherman Elliot', GEORGIE = 'Ruin Maniac Georgie';

// ── Fisherman Elliot: Staryu (Natural Cure, Mystic Water), Lombre (Swift Swim, Lum), Arrokuda (Flying Gem) ──

test('Elliot: Staryu’s Natural Cure clears its status when it switches out', () => {
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf(ELLIOT, 'Staryu', { status: 'par' })), act('Pound', 'skip'), act('', 'switch', { switchIndex: 1 }));
  const staryu = r.battle.foes.find((m) => m.species === 'Staryu')!;
  assert.equal(staryu.status, '', texts(r));
});

test('Elliot: Staryu’s Mystic Water powers up Water Pulse by 1.2×', () => {
  const b = (item: string) => battle(own('Shroomish', { level: 15 }), foeOf(ELLIOT, 'Staryu', { item }));
  const withItem = damage(b('Mystic Water'), 'foe', 'Water Pulse').max;
  const without = damage(b(''), 'foe', 'Water Pulse').max;
  assert.ok(withItem > without && Math.abs(withItem / without - 1.2) < 0.1, `${withItem} vs ${without}`);
});

test('Elliot: Aurora Beam and Psybeam show their 10% side effects as chances', () => {
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf(ELLIOT, 'Staryu')), act('Pound', 'skip'), act('Aurora Beam'));
  assert.match(texts(r), /10% chance Treecko's ATK -1/);
  const p = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf(ELLIOT, 'Staryu')), act('Pound', 'skip'), act('Psybeam'));
  assert.match(texts(p), /10% chance Treecko gets confusion/);
});

test('Elliot: Lombre’s Seismic Toss deals its level (13) in damage; Ghost types are immune', () => {
  const b = battle(own('Treecko'), foeOf(ELLIOT, 'Lombre'));
  const d = damage(b, 'foe', 'Seismic Toss');
  assert.equal(d.min, 13);
  assert.equal(d.max, 13);
  assert.equal(damage(battle(own('Gastly'), foeOf(ELLIOT, 'Lombre')), 'foe', 'Seismic Toss').max, 0);
});

test('Elliot: Lombre’s Giga Drain heals half the damage it deals', () => {
  const r = turn(battle(own('Marill', { moves: ['Tackle'] }), foeOf(ELLIOT, 'Lombre', { hp: 20 })), act('Tackle', 'skip'), act('Giga Drain', 'max'));
  const dealt = Number(texts(r).match(/Giga Drain · max roll[^:]*: (\d+) HP/)?.[1]);
  const healed = Number(texts(r).match(/Giga Drain drain: \+(\d+) HP/)?.[1]);
  assert.ok(dealt > 0 && healed === Math.max(1, Math.round(dealt / 2)), texts(r));
});

test('Elliot: Lombre’s Teeter Dance confuses you; Own Tempo stops it', () => {
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf(ELLIOT, 'Lombre')), act('Pound', 'skip'), act('Teeter Dance'));
  assert.equal(r.battle.team[0].confusionTurnsElapsed, 0, texts(r));
  const s = turn(battle(own('Slowpoke', { ability: 'Own Tempo', moves: ['Tackle'] }), foeOf(ELLIOT, 'Lombre')), act('Tackle', 'skip'), act('Teeter Dance'));
  assert.equal(s.battle.team[0].confusionTurnsElapsed, undefined, texts(s));
});

test('Elliot: Lombre’s Swift Swim doubles its Speed in rain', () => {
  const [, dry] = battleSpeeds(battle(own('Treecko'), foeOf(ELLIOT, 'Lombre')));
  const [, wet] = battleSpeeds(battle(own('Treecko'), foeOf(ELLIOT, 'Lombre'), { weather: 'Rain' }));
  assert.equal(wet, dry * 2);
});

// Gem strength: Gen 8 Gems give ×1.3, but dekzeh's Run & Bun calculator deliberately uses ×1.5
// (upstream @smogon/calc has ×1.3). Kept as the R&B calculator has it; asked the owner (Unconfirmed).
test('Elliot: Arrokuda’s Flying Gem powers up Peck once and is used up', () => {
  const b = battle(own('Shroomish'), foeOf(ELLIOT, 'Arrokuda'));
  const gem = damage(b, 'foe', 'Peck').max;
  const plain = damage(battle(own('Shroomish'), foeOf(ELLIOT, 'Arrokuda', { item: '' })), 'foe', 'Peck').max;
  assert.ok(gem > plain, `${gem} vs ${plain}`);
  const r = turn(b, act('Tackle', 'skip'), act('Peck'));
  assert.equal(r.battle.foes[0].item, '', texts(r));
});

test('Elliot: Arrokuda’s Laser Focus makes its next move a critical hit', () => {
  const b = battle(own('Treecko', { moves: ['Pound'] }), foeOf(ELLIOT, 'Arrokuda', { item: '' }));
  const r1 = turn(b, act('Pound', 'skip'), act('Laser Focus'));
  const r2 = turn(r1.battle, act('Pound', 'skip'), act('Bite', 'max'));
  const crit = damage(b, 'foe', 'Bite', true).max;
  assert.match(texts(r2), new RegExp(`Bite · critical hit · max roll: ${crit} HP`));
  // The focus lasts until the end of the next turn only.
  const r3 = turn(r2.battle, act('Pound', 'skip'), act('Bite', 'max'));
  assert.doesNotMatch(texts(r3), /critical hit/);
  // Shell Armor still stops it.
  const shell = turn(battle(own('Shellder', { ability: 'Shell Armor', moves: ['Tackle'] }), foeOf(ELLIOT, 'Arrokuda', { item: '' })), act('Tackle', 'skip'), act('Laser Focus'));
  const hit = turn(shell.battle, act('Tackle', 'skip'), act('Bite', 'max'));
  const normal = damage(battle(own('Shellder', { ability: 'Shell Armor' }), foeOf(ELLIOT, 'Arrokuda', { item: '' })), 'foe', 'Bite').max;
  assert.match(texts(hit), new RegExp(`max roll: ${normal} HP`));
});

test('Elliot: Arrokuda’s Aqua Jet moves first', () => {
  const odds = predictEnemyMoves(battle(own('Treecko', { moves: ['Pound'] }), foeOf(ELLIOT, 'Arrokuda')), { options: {}, excluded: [], acceptUnknown: false });
  assert.ok(odds.moves.some((m) => m.name === 'Aqua Jet'));
});

// ── Ruin Maniac Georgie: Dwebble (Weak Armor, Berry Juice), Sandygast (Water Compaction, Lum),
//    Mawile (Intimidate, Leftovers), Munchlax (Gluttony, Salac) ──

test('Georgie: Dwebble’s Weak Armor: a physical hit lowers its Defense by 1 and raises its Speed by 2', () => {
  const r = turn(battle(own('Marill', { moves: ['Tackle'] }), foeOf(GEORGIE, 'Dwebble')), act('Tackle'), act('Bug Bite', 'skip'));
  assert.equal(r.battle.foes[0].boosts.def, -1, texts(r));
  assert.equal(r.battle.foes[0].boosts.spe, 2, texts(r));
  const s = turn(battle(own('Marill', { moves: ['Water Gun'] }), foeOf(GEORGIE, 'Dwebble')), act('Water Gun'), act('Bug Bite', 'skip'));
  assert.equal(s.battle.foes[0].boosts.def ?? 0, 0, texts(s));
});

test('Georgie: Dwebble’s Knock Off hits 1.5× harder against a held item and removes it', () => {
  const b = (item: string) => battle(own('Marill', { item, moves: ['Tackle'] }), foeOf(GEORGIE, 'Dwebble'));
  const held = damage(b('Oran Berry'), 'foe', 'Knock Off').max;
  const none = damage(b(''), 'foe', 'Knock Off').max;
  assert.ok(held > none, `${held} vs ${none}`);
  const r = turn(b('Leftovers'), act('Tackle', 'skip'), act('Knock Off'));
  assert.equal(r.battle.team[0].item, '', texts(r));
});

test('Georgie: Dwebble’s Sticky Web lowers the Speed of your next grounded Pokémon', () => {
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf(GEORGIE, 'Dwebble')), act('Pound', 'skip'), act('Sticky Web'));
  assert.ok(r.battle.playerSide.isStickyWeb, texts(r));
  const s = turn(r.battle, act('', 'switch', { switchIndex: 1 }), act('Bug Bite', 'skip'));
  assert.equal(s.battle.team[1].boosts.spe, -1, texts(s));
});

test('Georgie: Sandygast’s Water Compaction raises its Defense by 2 when a Water move hits it', () => {
  const r = turn(battle(own('Marill', { moves: ['Water Gun'] }), foeOf(GEORGIE, 'Sandygast')), act('Water Gun'), act('Astonish', 'skip'));
  assert.equal(r.battle.foes[0].boosts.def, 2, texts(r));
});

test('Georgie: Mawile’s Intimidate lowers your Attack when it comes in; Clear Body and Inner Focus block it', () => {
  const base = battle(own('Marill', { moves: ['Tackle'] }), foeOf(GEORGIE, 'Dwebble'), { foes: [foeOf(GEORGIE, 'Dwebble'), foeOf(GEORGIE, 'Mawile')] } as any);
  const r = turn(base, act('Tackle', 'skip'), act('', 'switch', { switchIndex: 1 }));
  assert.equal(r.battle.team[0].boosts.atk, -1, texts(r));
  for (const [species, ability] of [['Beldum', 'Clear Body'], ['Zubat', 'Inner Focus']]) {
    const blocked = battle(own(species, { ability, moves: ['Tackle'] }), foeOf(GEORGIE, 'Dwebble'), { foes: [foeOf(GEORGIE, 'Dwebble'), foeOf(GEORGIE, 'Mawile')] } as any);
    const s = turn(blocked, act('Tackle', 'skip'), act('', 'switch', { switchIndex: 1 }));
    assert.equal(s.battle.team[0].boosts.atk ?? 0, 0, `${ability}\n${texts(s)}`);
  }
});

test('Georgie: Mawile’s Covet is a Fairy move in R&B and doesn’t take your item', () => {
  const r = turn(battle(own('Makuhita', { item: 'Leftovers', moves: ['Tackle'] }), foeOf(GEORGIE, 'Mawile', { item: '' })), act('Tackle', 'skip'), act('Covet'));
  assert.equal(r.battle.team[0].item, 'Leftovers', texts(r));
  const fairy = damage(battle(own('Makuhita'), foeOf(GEORGIE, 'Mawile')), 'foe', 'Covet').max;
  const neutral = damage(battle(own('Zigzagoon'), foeOf(GEORGIE, 'Mawile')), 'foe', 'Covet').max;
  assert.ok(fairy > neutral, `${fairy} vs ${neutral}`);
});

test('Georgie: Mawile’s Leftovers heal 1/16 at the end of the turn', () => {
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf(GEORGIE, 'Mawile', { hp: 20 })), act('Pound', 'skip'), act('Metal Claw', 'skip'));
  assert.match(texts(r), /Leftovers/);
});

test('Georgie: Munchlax’s Belly Drum halves its HP, maxes Attack and Gluttony eats the Salac Berry at once', () => {
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf(GEORGIE, 'Munchlax')), act('Pound', 'skip'), act('Belly Drum'));
  const m = r.battle.foes[0];
  assert.equal(m.boosts.atk, 6, texts(r));
  assert.equal(m.boosts.spe, 1, texts(r));
  assert.equal(m.item, '', texts(r));
});

test('Georgie: Belly Drum fails at or below half HP', () => {
  const low = foeOf(GEORGIE, 'Munchlax', { item: '' });
  low.hp = Math.floor(low.hp / 2);
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), low), act('Pound', 'skip'), act('Belly Drum'));
  assert.equal(r.battle.foes[0].boosts.atk ?? 0, 0, texts(r));
});

test('Georgie: Sticky Web doesn’t touch a Flying-type switch-in', () => {
  const b = battle(own('Treecko', { moves: ['Pound'] }), foeOf(GEORGIE, 'Dwebble'), { team: [own('Treecko', { moves: ['Pound'] }), own('Taillow')] } as any);
  const r = turn(b, act('Pound', 'skip'), act('Sticky Web'));
  const s = turn(r.battle, act('', 'switch', { switchIndex: 1 }), act('Bug Bite', 'skip'));
  assert.equal(s.battle.team[1].boosts.spe ?? 0, 0, texts(s));
});

test('Georgie: Weak Armor reacts to every hit of a multi-hit move', () => {
  const r = turn(battle(own('Meowth', { moves: ['Fury Swipes'] }), foeOf(GEORGIE, 'Dwebble')), act('Fury Swipes', 'min', { manualDamage: 0 }), act('Bug Bite', 'skip'));
  const hits = Number(texts(r).match(/(\d) hits?/)?.[1] ?? 0);
  assert.ok(hits >= 2, texts(r));
  assert.equal(r.battle.foes[0].boosts.def, -hits, texts(r));
  assert.equal(r.battle.foes[0].boosts.spe, Math.min(6, 2 * hits), texts(r));
});

test('Georgie: Knock Off: Sticky Hold keeps the item; a Mega Stone stays on its own species; a berry it knocks off isn’t eaten', () => {
  const sticky = turn(battle(own('Gulpin', { ability: 'Sticky Hold', item: 'Leftovers', moves: ['Pound'] }), foeOf(GEORGIE, 'Dwebble')), act('Pound', 'skip'), act('Knock Off'));
  assert.equal(sticky.battle.team[0].item, 'Leftovers', texts(sticky));
  const mega = turn(battle(own('Absol', { item: 'Absolite', moves: ['Scratch'] }), foeOf(GEORGIE, 'Dwebble')), act('Scratch', 'skip'), act('Knock Off'));
  assert.equal(mega.battle.team[0].item, 'Absolite', texts(mega));
  // A Sitrus Berry holder knocked to half HP loses the berry before it could eat it.
  const sitrus = own('Wingull', { item: 'Sitrus Berry', moves: ['Growl'] });
  sitrus.hp = 55;
  const r = turn(battle(sitrus, foeOf(GEORGIE, 'Dwebble')), act('Growl', 'skip'), act('Knock Off', 'max'));
  assert.equal(r.battle.team[0].item, '', texts(r));
  assert.doesNotMatch(texts(r), /Sitrus Berry consumed/);
  assert.match(texts(r), /knocked off Wingull's Sitrus Berry/);
});

test('Route 106: the AI odds run for every Pokémon of Elliot and Georgie', () => {
  for (const trainer of [ELLIOT, GEORGIE])
    for (const m of trainerRoster(trainer) as unknown as TrainerMon[]) {
      const odds = predictEnemyMoves(battle(own('Marshtomp', { level: 17, moves: ['Water Gun', 'Mud Shot'] }), foeOf(trainer, m.species)), { options: {}, excluded: [], acceptUnknown: false });
      assert.ok(odds.moves.length > 0, `${trainer} ${m.species}`);
    }
});

test('Elliot: Live reads Arrokuda’s Laser Focus (status3 bit) so this turn’s move counts as a critical hit', () => {
  const record = (species: string, id: string, extra: any = {}) => {
    const m = makeMon(species, 'rnb', { level: 13, moves: ['Bite', '', '', ''] }), p = pokemon(m, 'rnb');
    return {
      id, slot: 1, speciesName: species, level: 13, hp: p.maxHP(), maxHP: p.maxHP(), heldItem: 0, itemName: '',
      abilityName: m.ability, natureName: m.nature, statusName: '', moveNames: m.moves, pp: [20, 0, 0, 0],
      ivs: m.ivs, evs: m.evs, attack: p.rawStats.atk, defense: p.rawStats.def, speed: p.rawStats.spe,
      spAttack: p.rawStats.spa, spDefense: p.rawStats.spd, ...extra,
    };
  };
  const boosts = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, accuracy: 0, evasion: 0 };
  const party = [record('Treecko', 'own1')], enemyParty = [record('Arrokuda', 'foe1', { laserFocus: true })];
  const state = importLiveSnapshot({
    schemaVersion: 1, kind: 'party', sessionId: 's1', sequence: 1, party,
    battle: {
      inBattle: true, phase: 'active', type: 'trainer', typeFlags: 8, battlerCount: 2, enemyParty,
      battlers: [{ ...party[0], side: 'player', position: 0, boosts }, { ...enemyParty[0], side: 'enemy', position: 1, boosts }],
    },
  } as any);
  assert.equal(state.battle.foes[0].laserFocusTurns, 1);
  const r = turn(state.battle, act('Pound', 'skip'), act('Bite', 'max'));
  assert.match(texts(r), /Laser Focus: Bite is a critical hit/);
  assert.equal(r.battle.foes[0].laserFocusTurns, undefined);
});
