// Leads' Intimidate and Download when a battle starts (Gen 8, pokeemerald-expansion 1.6.0 AbilityBattleEffects
// ABILITY_INTIMIDATE / ABILITY_DOWNLOAD), and picking another lead before the first turn redoes the leads' effects.
import test from 'node:test';
import assert from 'node:assert/strict';
import { damage, makeMon, type Battle, type Mon } from '../src/engine';
import { restartLeads, startOfBattle, withStartTeam } from '../src/rnbFields';
import { sendIn } from '../src/lyne';
import { resolveTurn, type TurnAction } from '../src/turns';

const act = (move: string): TurnAction => ({ move, outcome: 'max', critical: false, manualDamage: 0, note: '' } as TurnAction);
const mon = (species: string, level: number, moves: string[], extra: Record<string, unknown> = {}) =>
  makeMon(species, 'rnb', { level, moves, pp: moves.map(() => 10), ...extra });
const battle = (team: Mon[], foes: Mon[], field: Partial<Battle> = {}): Battle => ({
  mode: 'rnb', turn: 1, team, foes, box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: false,
  trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...field,
} as unknown as Battle);
const start = (b: Battle) => startOfBattle(b).battle;
const gyarados = () => mon('Gyarados', 50, ['Waterfall'], { ability: 'Intimidate' });

test('A lead Intimidate lowers the other lead\'s Attack at the start, and planned damage uses it', () => {
  const plain = start(battle([mon('Snorlax', 50, ['Body Slam'])], [mon('Gyarados', 50, ['Waterfall'], { ability: 'Moxie' })]));
  const b = start(battle([mon('Snorlax', 50, ['Body Slam'])], [gyarados()]));
  assert.equal(b.team[0].boosts.atk, -1);
  assert.ok(damage(b, 'player', 'Body Slam').max < damage(plain, 'player', 'Body Slam').max);
  const events = startOfBattle(battle([mon('Snorlax', 50, ['Body Slam'])], [gyarados()])).events.join('\n');
  assert.match(events, /Gyarados's Intimidate: Snorlax's Attack -1 \(now -1\)/);
  // Both leads with Intimidate lower each other.
  const both = start(battle([mon('Arcanine', 50, ['Bite'], { ability: 'Intimidate' })], [gyarados()]));
  assert.equal(both.team[0].boosts.atk, -1);
  assert.equal(both.foes[0].boosts.atk, -1);
});

test('Lead Intimidate: Gen 8 blockers, Contrary/Defiant, Rattled and Adrenaline Orb', () => {
  for (const ability of ['Clear Body', 'Hyper Cutter', 'Inner Focus', 'Own Tempo', 'Oblivious', 'Scrappy'])
    assert.equal(start(battle([mon('Snorlax', 50, ['Body Slam'], { ability })], [gyarados()])).team[0].boosts.atk, 0, ability);
  assert.equal(start(battle([mon('Bisharp', 50, ['Slash'], { ability: 'Defiant' })], [gyarados()])).team[0].boosts.atk, 1);
  const rattled = start(battle([mon('Snubbull', 50, ['Bite'], { ability: 'Rattled' })], [gyarados()])).team[0];
  assert.deepEqual([rattled.boosts.atk, rattled.boosts.spe], [-1, 1]);
  const orb = start(battle([mon('Snorlax', 50, ['Body Slam'], { item: 'Adrenaline Orb' })], [gyarados()])).team[0];
  assert.deepEqual([orb.boosts.atk, orb.boosts.spe, orb.item], [-1, 1, '']);
  // Inner Focus stops the drop; Adrenaline Orb still activates (expansion BattleScript_IntimidatePrevented).
  const focused = start(battle([mon('Snorlax', 50, ['Body Slam'], { ability: 'Inner Focus', item: 'Adrenaline Orb' })], [gyarados()])).team[0];
  assert.deepEqual([focused.boosts.atk, focused.boosts.spe, focused.item], [0, 1, '']);
});

test('Lead Intimidate on an Eject Pack holder notes that it switches out (who comes in is the player\'s pick)', () => {
  const b = start(battle([mon('Snorlax', 50, ['Body Slam'], { item: 'Eject Pack' }), mon('Pikachu', 50, ['Spark'])], [gyarados()]));
  assert.match((b.fieldNotes ?? []).join('\n'), /Snorlax's Eject Pack switches it out at the start/);
  const alone = start(battle([mon('Snorlax', 50, ['Body Slam'], { item: 'Eject Pack' })], [gyarados()]));
  assert.equal(alone.fieldNotes, undefined);
});

test('A lead Download raises Attack or Sp. Atk against the lower defense; in doubles both foes count', () => {
  const vsChansey = start(battle([mon('Porygon2', 50, ['Tri Attack'], { ability: 'Download' })], [mon('Chansey', 50, ['Pound'])])).team[0];
  assert.deepEqual([vsChansey.boosts.atk, vsChansey.boosts.spa], [1, 0]);
  const vsCloyster = start(battle([mon('Porygon2', 50, ['Tri Attack'], { ability: 'Download' })], [mon('Cloyster', 50, ['Clamp'])])).team[0];
  assert.deepEqual([vsCloyster.boosts.atk, vsCloyster.boosts.spa], [0, 1]);
});

test('Doubles: a lead Intimidate lowers both opposing leads', () => {
  const b = start(battle([mon('Snorlax', 50, ['Body Slam']), mon('Machamp', 50, ['Cross Chop'])], [gyarados(), mon('Pidgeot', 50, ['Gust'])], { doubles: true, active2: 1, opponent2: 1 }));
  assert.deepEqual([b.team[0].boosts.atk, b.team[1].boosts.atk, b.foes[1].boosts.atk], [-1, -1, 0]);
});

test('Picking another lead before the first turn redoes the leads\' effects; after a turn it only changes who is out', () => {
  const b = start(battle(
    [mon('Snorlax', 50, ['Body Slam'], { item: 'Adrenaline Orb' }), mon('Tyranitar', 50, ['Crunch'], { ability: 'Sand Stream' })],
    [gyarados()],
  ));
  assert.deepEqual([b.team[0].boosts.atk, b.team[0].boosts.spe, b.team[0].item, b.weather], [-1, 1, '', '']);
  const ttar = sendIn(b, 'player', 1);
  assert.equal(ttar.active, 1);
  assert.deepEqual([ttar.team[0].boosts.atk, ttar.team[0].boosts.spe, ttar.team[0].item], [0, 0, 'Adrenaline Orb']);
  assert.equal(ttar.team[1].boosts.atk, -1);
  assert.equal(ttar.weather, 'Sand');
  const back = sendIn(ttar, 'player', 0);
  assert.deepEqual([back.team[0].boosts.atk, back.team[0].item, back.team[1].boosts.atk, back.weather], [-1, '', 0, '']);
  // The foe's lead too.
  const foeSwap = sendIn(start(battle([mon('Snorlax', 50, ['Body Slam'])], [gyarados(), mon('Pidgeot', 50, ['Gust'])])), 'foe', 1);
  assert.equal(foeSwap.team[0].boosts.atk, 0);
  // After the first turn, the boosts stay with the Pokémon.
  const played = resolveTurn(back, { player: act('Body Slam'), foe: act('Waterfall'), first: 'auto', remaining: {} }).battle;
  assert.equal(restartLeads(played), played);
  assert.equal(sendIn(played, 'player', 1).team[0].boosts.atk, -1);
});

test('Using the game team on a battle start redoes the leads\' effects for the new lead', () => {
  const b = start(battle([mon('Snorlax', 50, ['Body Slam'])], [gyarados()]));
  const team = [mon('Machamp', 50, ['Cross Chop'])];
  const next = withStartTeam(b, team, []);
  assert.equal(next.team[0].species, 'Machamp');
  assert.equal(next.team[0].boosts.atk, -1);
  // A battle saved before this existed (no record of its start) only gets the new team.
  const old = { ...b, battleStart: undefined };
  assert.equal(withStartTeam(old, team, []).team[0].boosts.atk, 0);
});

test('A Neutralizing Gas lead stops the other lead\'s weather and Intimidate at the start (the gas works first)', () => {
  const r = startOfBattle(battle([mon('Weezing-Galar', 50, ['Tackle'], { ability: 'Neutralizing Gas' })], [mon('Pelipper', 50, ['Surf'], { ability: 'Drizzle' })]));
  assert.equal(r.battle.weather, '');
  assert.doesNotMatch(r.events.join('\n'), /Drizzle: Rain/);
  assert.match(r.events.join('\n'), /Neutralizing Gas: Pelipper's Drizzle stops working/);
  assert.equal(start(battle([mon('Weezing-Galar', 50, ['Tackle'], { ability: 'Neutralizing Gas' })], [gyarados()])).team[0].boosts.atk, 0);
  // Picking another lead brings the weather back.
  const b = start(battle([mon('Weezing-Galar', 50, ['Tackle'], { ability: 'Neutralizing Gas' }), mon('Snorlax', 50, ['Body Slam'])], [mon('Pelipper', 50, ['Surf'], { ability: 'Drizzle' })]));
  const swapped = sendIn(b, 'player', 1);
  assert.equal(swapped.weather, 'Rain');
  assert.equal(swapped.foes[0].ability, 'Drizzle');
});
