// Run & Bun accuracy checks for the Dewford Gym (Laura, Brenden, Lilith, Cristian, Takao, Jocelyn and
// Leader Brawly, level cap 21). Teams come from src/data/trainers.json (checked against the Trainer
// Battles sheet); opponents are Pokémon a player can have by then. Rules follow pokeemerald-expansion
// (R&B's base) where R&B's Mechanic Changes says nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { damage, makeMon, type Battle, type Mon } from '../src/engine';
import { priorityFor } from '../src/turnOrder';
import { resolveTurn, type TurnAction } from '../src/turns';
import { predictEnemyMoves } from '../src/aiPrediction';
import { trainerRoster } from '../src/trainers';

type TrainerMon = { species: string; level: number; ability: string; item?: string; nature: string; moves: string[] };
const foeOf = (trainer: string, species: string, opts: Partial<Mon> = {}): Mon => {
  const m = (trainerRoster(trainer) as unknown as TrainerMon[]).find((x) => x.species === species);
  assert.ok(m, `${trainer} has no ${species}`);
  return makeMon(m.species, 'rnb', { level: m.level, ability: m.ability, item: m.item ?? '', nature: m.nature, moves: m.moves, pp: [10, 10, 10, 10], ...opts });
};
const own = (species: string, opts: Partial<Mon> = {}) => makeMon(species, 'rnb', { level: 21, pp: [10, 10, 10, 10], ...opts });
const battle = (player: Mon, foe: Mon, extra: Partial<Battle> = {}): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, own('Zigzagoon')], foes: [foe, own('Wurmple')], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...extra,
  }) as Battle;
const act = (move: string, outcome: TurnAction['outcome'] = 'min', extra: Partial<TurnAction> = {}): TurnAction =>
  ({ move, outcome, critical: false, manualDamage: 0, note: '', ...extra });
const turn = (b: Battle, player: TurnAction, foe: TurnAction, first: 'player' | 'foe' | 'auto' = 'player') => {
  const r = resolveTurn(b, { player, foe, first: first as 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  return r;
};
const texts = (r: ReturnType<typeof resolveTurn>) => r.events.map((e) => e.text).join('\n');
const LAURA = 'Battle Girl Laura', BRENDEN = 'Sailor Brenden', LILITH = 'Battle Girl Lilith', CRISTIAN = 'Black Belt Cristian';
const TAKAO = 'Black Belt Takao', JOCELYN = 'Battle Girl Jocelyn', BRAWLY = 'Leader Brawly';
export const DEWFORD_GYM = [LAURA, BRENDEN, LILITH, CRISTIAN, TAKAO, JOCELYN, BRAWLY];

// ── Battle Girl Laura: Riolu (Inner Focus, Eviolite), Stufful (Fluffy, Sitrus), Mankey (Defiant, Lum) ──

test('Laura: Mankey’s Outrage locks it in, spends PP once, and ends in fatigue confusion that its Lum Berry cures', () => {
  let b = battle(own('Marshtomp', { moves: ['Water Gun'] }), foeOf(LAURA, 'Mankey'));
  const t1 = turn(b, act('Water Gun', 'skip'), act('Outrage'));
  assert.match(texts(t1), /locked into Outrage for 2 or 3 turns/);
  assert.equal(t1.battle.foes[0].pp![0], 9);
  // Choosing another move is overridden by the lock; no PP is spent on the locked turns.
  const t2 = turn(t1.battle, act('Water Gun', 'skip'), act('Thrash'));
  assert.match(texts(t2), /must use Outrage again/);
  assert.match(texts(t2), /Mankey uses Outrage/);
  assert.match(texts(t2), /may end now \(1 in 2\)/);
  assert.equal(t2.battle.foes[0].pp![0], 9);
  b = turn(t2.battle, act('Water Gun', 'skip'), act('Outrage')).battle;
  assert.equal(b.foes[0].rampage, undefined);
  assert.equal(b.foes[0].item, '');
  assert.equal(b.foes[0].ateBerry, true, 'a Lum Berry eaten for confusion counts for Belch');
});

test('Laura: an Outrage that can’t touch a Fairy type sets no lock, and Stomping Tantrum then doubles (a miss doesn’t)', () => {
  const r = turn(battle(own('Ralts', { moves: ['Growl'] }), foeOf(LAURA, 'Mankey')), act('Growl', 'skip'), act('Outrage'));
  assert.equal(r.battle.foes[0].rampage, undefined);
  assert.equal(r.battle.foes[0].lastMoveFailed, true);
  const plain = damage(r.battle, 'foe', 'Stomping Tantrum').max;
  const t = turn(r.battle, act('Growl', 'skip'), act('Stomping Tantrum', 'max'));
  assert.match(texts(t), /Stomping Tantrum doubles/);
  assert.ok(r.battle.team[0].hp - t.battle.team[0].hp > 0);
  assert.ok(!texts(t).includes(`: ${plain} HP (`), texts(t));
  // A miss is not a failure in pokeemerald-expansion (only MOVE_RESULT_FAILED / DOESNT_AFFECT_FOE).
  const miss = turn(battle(own('Marshtomp', { moves: ['Water Gun'] }), foeOf(LAURA, 'Mankey')), act('Water Gun', 'skip'), act('Outrage', 'miss'));
  assert.notEqual(miss.battle.foes[0].lastMoveFailed, true);
  assert.equal(miss.battle.foes[0].rampage, undefined);
});

test('Laura: Protect on a rampage turn stops it; Live’s lock counter ends it with confusion on its last turn', () => {
  const t1 = turn(battle(own('Marshtomp', { moves: ['Protect'] }), foeOf(LAURA, 'Mankey')), act('Protect', 'skip'), act('Outrage'));
  const t2 = turn(t1.battle, act('Protect'), act('Outrage'));
  assert.match(texts(t2), /had no effect and stops/);
  assert.equal(t2.battle.foes[0].rampage, undefined);
  // From the game: STATUS2_LOCK_CONFUSE counter 1 (bits 10–11) with Outrage as the last move.
  const live = foeOf(LAURA, 'Mankey', { previousMove: 'Outrage', volatileStatus: 0x1000 | (1 << 10), item: '' });
  const r = turn(battle(own('Marshtomp', { moves: ['Water Gun'] }), live), act('Water Gun', 'skip'), act('Smelling Salts'));
  assert.match(texts(r), /must use Outrage again/);
  assert.match(texts(r), /Outrage ends · confused from fatigue/);
  assert.equal(r.battle.foes[0].confusionTurnsElapsed, 0);
});

test('Laura: a locked rampage leaves only Outrage in the AI odds', () => {
  const t1 = turn(battle(own('Marshtomp', { moves: ['Water Gun'] }), foeOf(LAURA, 'Mankey')), act('Water Gun', 'skip'), act('Outrage'));
  const odds = predictEnemyMoves(t1.battle, { options: {}, excluded: [], acceptUnknown: false });
  assert.deepEqual(odds.moves.filter((m) => !m.unavailable).map((m) => m.name), ['Outrage']);
  assert.equal(odds.moves.find((m) => m.name === 'Outrage')!.probability, 1);
});

test('Laura: Smelling Salts doubles against a paralyzed target and cures it', () => {
  const para = battle(own('Marshtomp', { status: 'par', moves: ['Tackle'] }), foeOf(LAURA, 'Mankey'));
  assert.ok(damage(para, 'foe', 'Smelling Salts').max > 1.8 * damage(battle(own('Marshtomp'), foeOf(LAURA, 'Mankey')), 'foe', 'Smelling Salts').max);
  const r = turn(para, act('Tackle', 'skip'), act('Smelling Salts'));
  assert.match(texts(r), /cured of its paralysis/);
  assert.equal(r.battle.team[0].status, '');
});

test('Laura: Stufful’s Fluffy halves contact moves and doubles Fire; Riolu’s Eviolite', () => {
  const fluffy = (species: string, move: string, ability: string) => damage(battle(own(species), foeOf(LAURA, 'Stufful', { ability })), 'player', move).max;
  assert.ok(fluffy('Marshtomp', 'Tackle', 'Fluffy') < 0.6 * fluffy('Marshtomp', 'Tackle', 'Klutz'));
  assert.ok(fluffy('Torchic', 'Ember', 'Fluffy') > 1.8 * fluffy('Torchic', 'Ember', 'Klutz'));
  const riolu = (item: string) => damage(battle(own('Marshtomp'), foeOf(LAURA, 'Riolu', { item })), 'player', 'Tackle').max;
  assert.ok(riolu('Eviolite') < riolu(''));
});

// ── Battle Girl Lilith: Makuhita (Guts, Flame Orb), Mankey (Defiant, Focus Sash), Ledian (Iron Fist, Muscle Band) ──

test('Lilith: Makuhita’s Flame Orb burns it at the end of the turn; Guts then powers it up instead of halving', () => {
  const r = turn(battle(own('Marshtomp', { moves: ['Water Gun'] }), foeOf(LILITH, 'Makuhita')), act('Water Gun', 'skip'), act('Arm Thrust'));
  assert.equal(r.battle.foes[0].status, 'brn');
  const burned = damage(battle(own('Marshtomp'), foeOf(LILITH, 'Makuhita', { status: 'brn' })), 'foe', 'Rock Throw').max;
  const healthy = damage(battle(own('Marshtomp'), foeOf(LILITH, 'Makuhita')), 'foe', 'Rock Throw').max;
  assert.ok(burned > healthy);
});

test('Lilith: Ledian’s Iron Fist and Muscle Band power up punches; Mankey’s Power-Up Punch raises its Attack', () => {
  const plain = damage(battle(own('Marshtomp'), foeOf(LILITH, 'Ledian', { ability: 'Swarm', item: '' })), 'foe', 'Mach Punch').max;
  assert.ok(damage(battle(own('Marshtomp'), foeOf(LILITH, 'Ledian')), 'foe', 'Mach Punch').max > plain);
  const r = turn(battle(own('Marshtomp', { moves: ['Water Gun'] }), foeOf(LILITH, 'Mankey')), act('Water Gun', 'skip'), act('Power-Up Punch'));
  assert.equal(r.battle.foes[0].boosts.atk, 1);
});

// ── Black Belt Cristian: Meditite (Pure Power, Coba), Machoke (Guts, Leftovers), Gurdurr (Guts, Black Belt) ──

test('Cristian: Machoke’s Vital Throw has −1 priority, so it moves after a slower Pokémon', () => {
  assert.equal(priorityFor({ mode: 'rnb' } as Battle, foeOf(CRISTIAN, 'Machoke'), 'Vital Throw'), -1);
  const r = turn(battle(own('Shroomish', { level: 5, moves: ['Absorb'] }), foeOf(CRISTIAN, 'Machoke')), act('Absorb'), act('Vital Throw'), 'auto');
  assert.match(texts(r), /Shroomish moves first/);
});

test('Cristian: Facade doubles when Machoke has a status and a burn doesn’t halve it; Coba Berry; Pure Power', () => {
  const facade = (status: string) => damage(battle(own('Marshtomp'), foeOf(CRISTIAN, 'Machoke', { status })), 'foe', 'Facade').max;
  assert.ok(facade('psn') > 2 * facade(''));
  assert.equal(facade('brn'), facade('psn'));
  const r = turn(battle(own('Taillow', { moves: ['Wing Attack'] }), foeOf(CRISTIAN, 'Meditite')), act('Wing Attack'), act('Detect', 'skip'));
  assert.match(texts(r), /Coba Berry/);
  const pure = damage(battle(own('Marshtomp'), foeOf(CRISTIAN, 'Meditite')), 'foe', 'Brick Break').max;
  assert.ok(pure > 1.8 * damage(battle(own('Marshtomp'), foeOf(CRISTIAN, 'Meditite', { ability: 'Telepathy' })), 'foe', 'Brick Break').max);
});

// ── Black Belt Takao: Breloom (Poison Heal, Toxic Orb), Mienfoo (Inner Focus, Black Belt), Buneary (Cute Charm, Wide Lens) ──

test('Takao: Breloom’s Toxic Orb poisons it and Poison Heal heals instead; Spore fails on Grass types and Overcoat', () => {
  const r = turn(battle(own('Marshtomp', { moves: ['Water Gun'] }), foeOf(TAKAO, 'Breloom')), act('Water Gun'), act('Spore'));
  assert.equal(r.battle.foes[0].status, 'tox');
  assert.equal(r.battle.team[0].status, 'slp');
  const next = turn(r.battle, act('Water Gun'), act('Mach Punch'));
  assert.match(texts(next), /Poison Heal/);
  const grass = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf(TAKAO, 'Breloom')), act('Pound'), act('Spore'));
  assert.notEqual(grass.battle.team[0].status, 'slp');
});

test('Takao: Wake-Up Slap doubles against a sleeping target and wakes it', () => {
  const asleep = battle(own('Marshtomp', { status: 'slp', moves: ['Water Gun'] }), foeOf(TAKAO, 'Breloom'));
  assert.ok(damage(asleep, 'foe', 'Wake-Up Slap').max > 1.8 * damage(battle(own('Marshtomp'), foeOf(TAKAO, 'Breloom')), 'foe', 'Wake-Up Slap').max);
  const r = turn(asleep, act('Water Gun'), act('Wake-Up Slap'));
  assert.match(texts(r), /Marshtomp wakes up/);
  assert.equal(r.battle.team[0].status, '');
});

test('Takao: Buneary’s Jump Kick crashes for half its HP when it misses or hits a Ghost type', () => {
  const miss = turn(battle(own('Marshtomp', { moves: ['Water Gun'] }), foeOf(TAKAO, 'Buneary')), act('Water Gun', 'skip'), act('Jump Kick', 'miss'));
  assert.match(texts(miss), /crashed: −27 HP/);
  const ghost = turn(battle(own('Gastly', { moves: ['Lick'] }), foeOf(TAKAO, 'Buneary')), act('Lick', 'skip'), act('Jump Kick'));
  assert.match(texts(ghost), /crashed/);
  const hit = turn(battle(own('Marshtomp', { moves: ['Water Gun'] }), foeOf(TAKAO, 'Buneary')), act('Water Gun', 'skip'), act('Jump Kick'));
  assert.doesNotMatch(texts(hit), /crashed/);
  const triple = turn(battle(own('Marshtomp', { moves: ['Water Gun'] }), foeOf(TAKAO, 'Buneary')), act('Water Gun', 'skip'), act('Triple Axel'));
  assert.match(texts(triple), /3 hits/);
});

test('Takao: Buneary’s Cute Charm is a 1 in 3 chance in pokeemerald-expansion', () => {
  const r = turn(battle(own('Marshtomp', { moves: ['Tackle'] }), foeOf(TAKAO, 'Buneary')), act('Tackle'), act('Fake Out', 'skip'));
  assert.match(texts(r), /33% chance Marshtomp gets infatuated \(Cute Charm\)/);
});

// ── Battle Girl Jocelyn: Kecleon (Protean, Lum), Golett (Iron Fist, Eviolite), Pignite (Blaze, Lum), Hakamo-o (Overcoat, Sitrus) ──

test('Jocelyn: Kecleon’s Protean turns it into the type of the move it uses (Ghost after Shadow Punch)', () => {
  const r = turn(battle(own('Machop', { moves: ['Karate Chop'] }), foeOf(JOCELYN, 'Kecleon')), act('Karate Chop'), act('Shadow Punch'), 'foe');
  assert.match(texts(r), /Protean: it becomes Ghost type/);
  assert.match(texts(r), /Karate Chop · it doesn't affect Kecleon/);
  assert.deepEqual(r.battle.foes[0].currentTypes, ['Ghost']);
});

test('Jocelyn: Pignite’s Take Down recoil; Hakamo-o’s Dragon Tail drags you out; Overcoat stops Spore', () => {
  const td = turn(battle(own('Marshtomp', { moves: ['Water Gun'] }), foeOf(JOCELYN, 'Pignite')), act('Water Gun', 'skip'), act('Take Down'));
  assert.match(texts(td), /Take Down recoil/);
  assert.equal(priorityFor({ mode: 'rnb' } as Battle, foeOf(JOCELYN, 'Hakamo-o'), 'Dragon Tail'), -6);
  const dt = turn(battle(own('Marshtomp', { moves: ['Water Gun'] }), foeOf(JOCELYN, 'Hakamo-o')), act('Water Gun'), act('Dragon Tail', 'min', { forcedIndex: 1 }));
  assert.equal(dt.battle.active, 1);
  const spore = turn(battle(own('Breloom', { moves: ['Spore'] }), foeOf(JOCELYN, 'Hakamo-o')), act('Spore'), act('Protect', 'skip'));
  assert.notEqual(spore.battle.foes[0].status, 'slp');
});

// ── Leader Brawly: Kubfu, Lopunny (Eject Button), Combusken, Hitmontop (Technician, Protective Pads), Poliwhirl, Scraggy ──

test('Brawly: Kubfu’s Sucker Punch fails against a status move or a target that already moved, works against an attack', () => {
  const status = turn(battle(own('Marshtomp', { moves: ['Growl'] }), foeOf(BRAWLY, 'Kubfu')), act('Growl'), act('Sucker Punch'), 'foe');
  assert.match(texts(status), /Sucker Punch · it fails: Marshtomp chose a status move/);
  const late = turn(battle(own('Marshtomp', { moves: ['Water Gun'] }), foeOf(BRAWLY, 'Kubfu')), act('Water Gun'), act('Sucker Punch'), 'player');
  assert.match(texts(late), /it fails: Marshtomp already acted/);
  const works = turn(battle(own('Marshtomp', { moves: ['Water Gun'] }), foeOf(BRAWLY, 'Kubfu')), act('Water Gun'), act('Sucker Punch'), 'auto');
  assert.match(texts(works), /Kubfu uses Sucker Punch · min roll/);
  assert.equal(works.battle.foes[0].lastMoveFailed, undefined);
  assert.equal(status.battle.foes[0].lastMoveFailed, true);
});

test('Brawly: Lopunny’s Eject Button switches it out after a hit; the Pokémon that comes in doesn’t move this turn', () => {
  const b = battle(own('Marshtomp', { moves: ['Water Gun'] }), foeOf(BRAWLY, 'Lopunny'));
  const r = turn(b, act('Water Gun', 'min', { ejectIndex: 1 }), act('Headbutt'));
  assert.match(texts(r), /Eject Button switches it out/);
  assert.equal(r.battle.opponent, 1);
  assert.equal(r.battle.foes[0].item, '');
  assert.match(texts(r), /left with its Eject Button before it could move/);
  assert.equal(r.battle.team[0].hp, 100);
  // Without a chosen replacement the planner asks for one; a hit into a substitute doesn't trigger it.
  const ask = turn(b, act('Water Gun'), act('Headbutt'));
  assert.match(texts(ask), /choose who comes in/);
  const sub = turn(battle(own('Marshtomp', { moves: ['Water Gun'] }), foeOf(BRAWLY, 'Lopunny'), { foeSide: { isSubstitute: true } }), act('Water Gun', 'min', { ejectIndex: 1 }), act('Headbutt'));
  assert.doesNotMatch(texts(sub), /Eject Button/);
});

test('Brawly: Retaliate doubles the turn after a teammate fainted', () => {
  const b = battle(own('Marshtomp', { level: 21, moves: ['Water Gun'] }), foeOf(BRAWLY, 'Combusken', { hp: 1, item: '' }));
  b.foes = [b.foes[0], foeOf(BRAWLY, 'Lopunny', { item: '' })];
  const ko = turn(b, act('Water Gun', 'max'), act('Work Up', 'skip'));
  assert.equal(ko.battle.foes[0].hp, 0);
  assert.equal(ko.battle.foeSide.retaliateTimer, 1);
  const next = { ...ko.battle, opponent: 1, emptyFoe: false } as Battle;
  const r = turn(next, act('Water Gun', 'skip'), act('Retaliate', 'max'));
  assert.match(texts(r), /Retaliate doubles/);
  const later = turn(r.battle, act('Water Gun', 'skip'), act('Retaliate', 'max'));
  assert.doesNotMatch(texts(later), /Retaliate doubles/);
});

test('Brawly: Hitmontop’s Technician Mach Punch; Protective Pads ignore Rough Skin and Rocky Helmet', () => {
  const tech = damage(battle(own('Marshtomp'), foeOf(BRAWLY, 'Hitmontop')), 'foe', 'Mach Punch').max;
  assert.ok(tech > 1.3 * damage(battle(own('Marshtomp'), foeOf(BRAWLY, 'Hitmontop', { ability: 'Intimidate' })), 'foe', 'Mach Punch').max);
  const r = turn(battle(own('Marshtomp', { moves: ['Water Gun'], ability: 'Rough Skin', item: 'Rocky Helmet' }), foeOf(BRAWLY, 'Hitmontop')), act('Water Gun', 'skip'), act('Mach Punch'));
  assert.doesNotMatch(texts(r), /Rough Skin|Rocky Helmet/);
  assert.equal(r.battle.foes[0].hp, 100);
});

test('Brawly: Poliwhirl’s Water Absorb and Expert Belt; Scraggy’s Rest with Shed Skin (1 in 3)', () => {
  const r = turn(battle(own('Marshtomp', { moves: ['Water Gun'] }), foeOf(BRAWLY, 'Poliwhirl')), act('Water Gun'), act('Ice Beam', 'skip'));
  assert.match(texts(r), /Water Absorb/);
  const belt = (item: string) => damage(battle(own('Grovyle'), foeOf(BRAWLY, 'Poliwhirl', { item })), 'foe', 'Ice Beam').max;
  assert.ok(belt('Expert Belt') > belt(''));
  const neutral = (item: string) => damage(battle(own('Marshtomp'), foeOf(BRAWLY, 'Poliwhirl', { item })), 'foe', 'Ice Beam').max;
  assert.equal(neutral('Expert Belt'), neutral(''));
  const rest = turn(battle(own('Marshtomp', { moves: ['Water Gun'] }), foeOf(BRAWLY, 'Scraggy', { hp: 30 })), act('Water Gun', 'skip'), act('Rest'));
  assert.equal(rest.battle.foes[0].status, 'slp');
  assert.match(texts(rest), /Shed Skin: 1 in 3 chance/);
});

test('Dewford Gym: move priorities match pokeemerald-expansion (Vital Throw −1, Beak Blast and Shell Trap −3)', () => {
  const m = foeOf(CRISTIAN, 'Machoke');
  const b = { mode: 'rnb' } as Battle;
  assert.deepEqual(['Vital Throw', 'Beak Blast', 'Shell Trap', 'Mach Punch', 'Bullet Punch', 'Fake Out', 'Sucker Punch'].map((x) => priorityFor(b, m, x)), [-1, -3, -3, 1, 1, 3, 1]);
});

test('Dewford Gym: the AI odds run for every Pokémon', () => {
  for (const trainer of DEWFORD_GYM)
    for (const m of trainerRoster(trainer) as unknown as TrainerMon[]) {
      const odds = predictEnemyMoves(battle(own('Marshtomp', { moves: ['Water Gun', 'Mud Shot'] }), foeOf(trainer, m.species)), { options: {}, excluded: [], acceptUnknown: false });
      assert.ok(odds.moves.length > 0, `${trainer} ${m.species}`);
    }
});

test('Laura: the 2-turn Outrage is never assumed; the player can pick that it ends after the second turn (50%)', () => {
  const t1 = turn(battle(own('Marshtomp', { moves: ['Water Gun'] }), foeOf(LAURA, 'Mankey')), act('Water Gun', 'skip'), act('Outrage'));
  const ends = { ...act('Outrage'), assume: { rampageEnds: true } };
  const t2 = turn(t1.battle, act('Water Gun', 'skip'), ends);
  assert.match(texts(t2), /Outrage ends after two turns \(chosen; 50% chance\) · confused from fatigue/);
  assert.equal(t2.battle.foes[0].rampage, undefined);
  // Not picked: it goes on for a third turn.
  const t2b = turn(t1.battle, act('Water Gun', 'skip'), act('Outrage'));
  assert.deepEqual(t2b.battle.foes[0].rampage, { move: 'Outrage', left: 1 });
});
