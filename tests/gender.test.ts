import { test } from 'node:test';
import assert from 'node:assert/strict';
import { damage, makeMon, pokemon, type Battle, type Mon } from '../src/engine';
import { fixedGender, genderFromPersonality, genderOf, oppositeGenders } from '../src/gender';
import { statusAction } from '../src/statusActions';
import { importLiveSnapshot } from '../src/live';

const battle = (player: Mon, foe: Mon): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player], foes: [foe], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false,
    playerSide: {}, foeSide: {},
  }) as Battle;
const mon = (species: string, opts: Partial<Mon> = {}) => makeMon(species, 'rnb', { level: 30, ...opts });

test('gender comes from the low personality byte against the species ratio', () => {
  // Bulbasaur is 87.5% male (ratio 31): female only below 31.
  assert.equal(genderFromPersonality('Bulbasaur', 0x1234561e), 'F');
  assert.equal(genderFromPersonality('Bulbasaur', 0x1234561f), 'M');
  // 50/50 species (Ralts isn't in the table, ratio 127).
  assert.equal(genderFromPersonality('Ralts', 0x7e), 'F');
  assert.equal(genderFromPersonality('Ralts', 0x7f), 'M');
  // 75% female (ratio 191).
  assert.equal(genderFromPersonality('Clefairy', 0xbe), 'F');
  assert.equal(genderFromPersonality('Clefairy', 0xbf), 'M');
  // Fixed genders ignore the personality.
  assert.equal(genderFromPersonality('Chansey', 0xff), 'F');
  assert.equal(genderFromPersonality('Nidoking', 0x00), 'M');
  assert.equal(genderFromPersonality('Magnemite', 0x00), 'N');
  assert.equal(genderFromPersonality('Flabébé', 0xff), 'F');
  assert.equal(fixedGender('Zigzagoon'), undefined);
});

test('a fixed species gender wins over a stale stored one', () => {
  assert.equal(genderOf(mon('Chansey', { gender: 'M' })), 'F');
  assert.equal(genderOf(mon('Zigzagoon')), undefined);
  assert.equal(genderOf(mon('Zigzagoon', { gender: 'F' })), 'F');
  assert.equal(oppositeGenders(mon('Zigzagoon', { gender: 'F' }), mon('Magnemite')), false);
  assert.equal(oppositeGenders(mon('Zigzagoon', { gender: 'F' }), mon('Zigzagoon')), undefined);
  assert.equal(oppositeGenders(mon('Nidoking'), mon('Nidoqueen')), true);
});

test('live Pokémon get their gender from the personality value', () => {
  const record = (species: string, slot: number, id: string, personality?: number) => {
    const m = makeMon(species, 'rnb', { level: 12, moves: ['Tackle', '', '', ''] }),
      p = pokemon(m, 'rnb');
    return {
      id, slot, speciesName: species, level: 12, hp: p.maxHP(), maxHP: p.maxHP(), heldItem: 0, itemName: '',
      abilityName: m.ability, natureName: m.nature, statusName: '', moveNames: m.moves, pp: [20, 0, 0, 0],
      ivs: m.ivs, evs: m.evs, attack: p.rawStats.atk, defense: p.rawStats.def, speed: p.rawStats.spe,
      spAttack: p.rawStats.spa, spDefense: p.rawStats.spd, ...(personality === undefined ? {} : { personality }),
    };
  };
  const boosts = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, accuracy: 0, evasion: 0 };
  const party = [record('Bulbasaur', 1, 'own1', 0x10), record('Pikachu', 2, 'own2')],
    enemyParty = [record('Zigzagoon', 1, 'foe1', 0xff)];
  const snapshot = (own: any[]) => ({
    schemaVersion: 1, kind: 'party', sessionId: 's1', sequence: 1, party: own,
    battle: {
      inBattle: true, phase: 'active', type: 'trainer', typeFlags: 8, battlerCount: 2, enemyParty,
      battlers: [{ ...own[0], side: 'player', position: 0, boosts }, { ...enemyParty[0], side: 'enemy', position: 1, boosts }],
    },
  });
  const state = importLiveSnapshot(snapshot(party));
  assert.equal(state.battle.team[0].gender, 'F');
  assert.equal(state.battle.team[1].gender, undefined);
  assert.equal(state.battle.foes[0].gender, 'M');
  assert.throws(() => importLiveSnapshot(snapshot([{ ...party[0], personality: -1 }, party[1]])), /personality/);
});

test('Attract works whatever the genders (R&B) and sets the bit of the Pokémon it targets', () => {
  const b = battle(mon('Nidoking'), mon('Nidoqueen'));
  assert.deepEqual(statusAction(b, 'player', 'Attract'), ['Nidoqueen: infatuated']);
  assert.equal(b.foes[0].volatileStatus, 0x10000); // infatuated with battler 0 (the player)
  assert.deepEqual(statusAction(b, 'player', 'Attract'), ['Attract failed: already infatuated']);

  const back = battle(mon('Nidoking'), mon('Nidoqueen'));
  statusAction(back, 'foe', 'Attract');
  assert.equal(back.team[0].volatileStatus, 0x20000);

  // Run & Bun: infatuation is not limited by gender (Mechanic Changes).
  assert.deepEqual(statusAction(battle(mon('Nidoking'), mon('Nidorino')), 'player', 'Attract'), ['Nidorino: infatuated']);
  assert.deepEqual(statusAction(battle(mon('Nidoking'), mon('Magnemite')), 'player', 'Attract'), ['Magnemite: infatuated']);
  assert.deepEqual(statusAction(battle(mon('Nidoking'), mon('Zigzagoon')), 'player', 'Attract'), ['Zigzagoon: infatuated']);
  assert.deepEqual(
    statusAction(battle(mon('Nidoking'), mon('Zigzagoon', { gender: 'F', ability: 'Oblivious' })), 'player', 'Attract'),
    ['Attract failed: Oblivious'],
  );
});

test('Mental Herb cures Attract at once; Destiny Knot infatuates the user back', () => {
  const herb = battle(mon('Nidoking'), mon('Nidoqueen', { item: 'Mental Herb' }));
  assert.deepEqual(statusAction(herb, 'player', 'Attract'), ['Nidoqueen: infatuated · Mental Herb cures it']);
  assert.equal(herb.foes[0].volatileStatus, 0);
  assert.equal(herb.foes[0].item, '');

  const knot = battle(mon('Nidoking'), mon('Nidoqueen', { item: 'Destiny Knot' }));
  assert.deepEqual(statusAction(knot, 'player', 'Attract'), [
    'Nidoqueen: infatuated · Destiny Knot: Nidoking: infatuated',
  ]);
  assert.equal(knot.team[0].volatileStatus, 0x20000);
});

test('Captivate lowers Sp. Atk by 2 whatever the genders in Run & Bun (owner, 2026-12-14); Oblivious stops it', () => {
  const b = battle(mon('Nidoking'), mon('Nidoqueen'));
  assert.deepEqual(statusAction(b, 'player', 'Captivate'), ["Nidoqueen's Sp. Atk -2 (now -2)"]);
  const same = battle(mon('Nidoking'), mon('Nidorino'));
  assert.deepEqual(statusAction(same, 'player', 'Captivate'), ["Nidorino's Sp. Atk -2 (now -2)"]);
  const oblivious = battle(mon('Nidoking'), mon('Slowpoke', { ability: 'Oblivious' }));
  assert.deepEqual(statusAction(oblivious, 'player', 'Captivate'), ['Captivate failed: Oblivious']);
});

test('Rivalry uses known genders and stays neutral when a gender is unknown', () => {
  const hit = (foe: Mon) => damage(battle(mon('Nidoking', { ability: 'Rivalry' }), foe), 'player', 'Tackle').max;
  const neutral = hit(mon('Zigzagoon')),
    same = hit(mon('Zigzagoon', { gender: 'M' })),
    opposite = hit(mon('Zigzagoon', { gender: 'F' }));
  assert.ok(same > neutral, `${same} > ${neutral}`);
  assert.ok(opposite < neutral, `${opposite} < ${neutral}`);
});

test('the AI counts Attract and Captivate as failing only against Oblivious; Attract also when already infatuated (R&B)', async () => {
  const { repeatEffectOptions } = await import('../src/aiPrediction');
  assert.deepEqual(repeatEffectOptions(battle(mon('Zigzagoon'), mon('Poochyena'))), {});
  const same = repeatEffectOptions(battle(mon('Nidorino'), mon('Nidoking')));
  assert.ok(!same['knownFailure:Attract'] && !same['knownFailure:Captivate']);
  const oblivious = repeatEffectOptions(battle(mon('Slowpoke', { ability: 'Oblivious' }), mon('Nidoking')));
  assert.ok(oblivious['knownFailure:Attract'] && oblivious['knownFailure:Captivate']);
  assert.deepEqual(repeatEffectOptions(battle(mon('Nidoqueen'), mon('Nidoking'))), {});
  const infatuated = repeatEffectOptions(battle(mon('Nidoqueen', { volatileStatus: 0x20000 }), mon('Nidoking')));
  assert.ok(infatuated['knownFailure:Attract'] && !infatuated['knownFailure:Captivate']);
});

test('a battler without live stats (older reader) is not flagged as having changed stats', () => {
  const record = (species: string, id: string) => {
    const m = makeMon(species, 'rnb', { level: 12, moves: ['Tackle', '', '', ''] }),
      p = pokemon(m, 'rnb');
    return {
      id, slot: 1, speciesName: species, level: 12, hp: p.maxHP(), maxHP: p.maxHP(), heldItem: 0, itemName: '',
      abilityName: m.ability, natureName: m.nature, statusName: '', moveNames: m.moves, pp: [20, 0, 0, 0],
      ivs: m.ivs, evs: m.evs,
    };
  };
  const boosts = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, accuracy: 0, evasion: 0 };
  const own = record('Bulbasaur', 'own1'), foe = record('Zigzagoon', 'foe1');
  const state = importLiveSnapshot({
    schemaVersion: 1, kind: 'party', sessionId: 's1', sequence: 1, party: [own],
    battle: {
      inBattle: true, phase: 'active', type: 'wild', typeFlags: 4, battlerCount: 2, enemyParty: [foe],
      battlers: [{ ...own, side: 'player', position: 0, boosts }, { ...foe, side: 'enemy', position: 1, boosts }],
    },
  });
  assert.deepEqual(state.battle.liveInfo?.warnings, []);
});
