import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, pokemon, type Battle, type Mon } from '../src/engine';
import { statusAction, statusBlocked, applyBoosts } from '../src/statusActions';
import { advanceTurn, resolveTurn, type TurnAction } from '../src/turns';
import { switchEntry } from '../src/battleEffects';

const battle = (player: Mon, foe: Mon, extra: Partial<Battle> = {}): Battle =>
  ({
    mode: 'rnb',
    turn: 1,
    team: [player],
    foes: [foe],
    box: [],
    active: 0,
    opponent: 0,
    weather: '',
    terrain: '',
    doubles: false,
    trickRoom: false,
    gravity: false,
    playerSide: {},
    foeSide: {},
    ...extra,
  }) as Battle;
const mon = (species: string, opts: any = {}) => makeMon(species, 'rnb', { level: 30, ...opts });

test('status moves inflict their status and respect type immunities', () => {
  const b = battle(mon('Grimer'), mon('Zigzagoon'));
  assert.deepEqual(statusAction(b, 'player', 'Toxic'), ['Zigzagoon: badly poisoned']);
  assert.equal(b.foes[0].status, 'tox');
  assert.equal(b.foes[0].toxicCounter, 0);

  const steel = battle(mon('Grimer'), mon('Aron'));
  assert.deepEqual(statusAction(steel, 'player', 'Toxic'), ["Status failed: Poison and Steel types can't be poisoned"]);
  const corrosion = battle(mon('Grimer', { ability: 'Corrosion' }), mon('Aron'));
  assert.equal(statusBlocked(corrosion, corrosion.team[0], corrosion.foes[0], 'tox', 'Toxic'), '');

  const ground = battle(mon('Pikachu'), mon('Geodude'));
  assert.deepEqual(statusAction(ground, 'player', 'Thunder Wave'), ['Status failed: Ground types are immune']);
  const grass = battle(mon('Shroomish'), mon('Treecko'));
  assert.deepEqual(statusAction(grass, 'player', 'Spore'), ['Status failed: immune to powder']);
  const goggles = battle(mon('Shroomish'), mon('Zigzagoon', { item: 'Safety Goggles' }));
  assert.deepEqual(statusAction(goggles, 'player', 'Spore'), ['Status failed: immune to powder']);
});

test('a Pokémon that already has a status keeps it', () => {
  const b = battle(mon('Grimer'), mon('Zigzagoon', { status: 'par' }));
  assert.deepEqual(statusAction(b, 'player', 'Toxic'), ['Status failed: it already has a status']);
  assert.equal(b.foes[0].status, 'par');
});

test('terrain, Leaf Guard and Prankster block status where the game does', () => {
  const misty = battle(mon('Grimer'), mon('Zigzagoon'), { terrain: 'Misty' });
  assert.deepEqual(statusAction(misty, 'player', 'Toxic'), ['Status failed: Misty Terrain']);
  const electric = battle(mon('Jigglypuff'), mon('Zigzagoon'), { terrain: 'Electric' });
  assert.deepEqual(statusAction(electric, 'player', 'Hypnosis'), ['Status failed: Electric Terrain']);
  const sun = battle(mon('Grimer'), mon('Chikorita', { ability: 'Leaf Guard' }), { weather: 'Sun' });
  assert.deepEqual(statusAction(sun, 'player', 'Toxic'), ['Status failed: Leaf Guard']);
  const prankster = battle(mon('Sableye', { ability: 'Prankster' }), mon('Poochyena'));
  assert.deepEqual(statusAction(prankster, 'player', 'Will-O-Wisp'), ['Status failed: Dark types ignore Prankster moves']);
});

test('Substitute blocks status moves except sound moves', () => {
  const sub = () => battle(mon('Jigglypuff'), mon('Zigzagoon'), { foeSide: { isSubstitute: true } as any });
  assert.deepEqual(statusAction(sub(), 'player', 'Toxic'), ['Blocked by Substitute']);
  const sing = sub();
  assert.deepEqual(statusAction(sing, 'player', 'Sing'), ['Zigzagoon: asleep']);
  assert.equal(sing.foes[0].status, 'slp');
  const whistle = sub();
  assert.deepEqual(statusAction(whistle, 'player', 'Grass Whistle'), ['Zigzagoon: asleep']);
  const soundproof = battle(mon('Jigglypuff'), mon('Whismur', { ability: 'Soundproof' }));
  assert.deepEqual(statusAction(soundproof, 'player', 'Sing'), ['Status failed: Soundproof']);
  const protect = battle(mon('Jigglypuff'), mon('Zigzagoon'), { foeSide: { isProtected: true } as any });
  assert.deepEqual(statusAction(protect, 'player', 'Sing'), ['Blocked by Protect']);
});

test('Magic Bounce sends reflectable moves back at their user, once', () => {
  const b = battle(mon('Zigzagoon'), mon('Natu', { ability: 'Magic Bounce' }));
  assert.deepEqual(statusAction(b, 'player', 'Thunder Wave'), ['Bounced back by Magic Bounce', 'Zigzagoon: paralyzed']);
  assert.equal(b.team[0].status, 'par');
  assert.equal(b.foes[0].status, '');
  assert.deepEqual(statusAction(b, 'player', 'Stealth Rock'), ['Bounced back by Magic Bounce', 'Stealth Rock set']);
  assert.equal((b.playerSide as any).isSR, true);
  assert.equal((b.foeSide as any).isSR, undefined);
  assert.deepEqual(statusAction(b, 'player', 'Growl'), ['Bounced back by Magic Bounce', "Zigzagoon's Attack -1 (now -1)"]);
  assert.equal(b.foes[0].boosts.atk, 0);
  // Both sides with Magic Bounce: the bounced move lands on its user and isn't bounced again.
  const both = battle(mon('Natu', { ability: 'Magic Bounce' }), mon('Xatu', { ability: 'Magic Bounce' }));
  assert.deepEqual(statusAction(both, 'player', 'Toxic'), ['Bounced back by Magic Bounce', 'Natu: badly poisoned']);
  assert.equal(both.team[0].status, 'tox');
  assert.equal(both.foes[0].status, '');
  // Not reflectable: Magic Bounce does nothing.
  const own = battle(mon('Zigzagoon'), mon('Natu', { ability: 'Magic Bounce' }));
  assert.deepEqual(statusAction(own, 'player', 'Swords Dance'), ["Zigzagoon's Attack +2 (now +2)"]);
});

test('non-Run & Bun modes are left to the player', () => {
  const vanilla = battle(mon('Grimer'), mon('Zigzagoon'), { mode: '8' });
  assert.equal(statusAction(vanilla, 'player', 'Toxic'), undefined);
});

test('weather lasts 5 turns, 8 with its rock, and fails while the same weather is up', () => {
  const b = battle(mon('Lotad', { item: 'Damp Rock' }), mon('Zigzagoon'));
  assert.deepEqual(statusAction(b, 'player', 'Rain Dance'), ['Rain: 8 turns']);
  b.effectTurns!.weather = 3;
  assert.deepEqual(statusAction(b, 'player', 'Rain Dance'), ['Rain is already active']);
  assert.equal(b.effectTurns!.weather, 3);
  assert.deepEqual(statusAction(b, 'foe', 'Sunny Day'), ['Sun: 5 turns']);
  const primal = battle(mon('Lotad'), mon('Zigzagoon'), { weather: 'Heavy Rain' });
  assert.deepEqual(statusAction(primal, 'player', 'Sunny Day'), ['Primal weather prevents this weather change']);
});

test('screens and Tailwind set their turn counts once', () => {
  const b = battle(mon('Kirlia', { item: 'Light Clay' }), mon('Zigzagoon'));
  assert.deepEqual(statusAction(b, 'player', 'Reflect'), ['Reflect: 8 turns']);
  assert.equal((b.playerSide as any).isReflect, true);
  assert.deepEqual(statusAction(b, 'player', 'Reflect'), ['Reflect already active']);
  assert.deepEqual(statusAction(b, 'player', 'Tailwind'), ['Tailwind: 4 turns']);
  assert.deepEqual(statusAction(b, 'player', 'Aurora Veil'), ['Aurora Veil needs Hail']);
});

test('hazards read as layers, stop at their maximum and land on the other side', () => {
  const b = battle(mon('Geodude'), mon('Zigzagoon'));
  assert.deepEqual(statusAction(b, 'player', 'Stealth Rock'), ['Stealth Rock set']);
  assert.equal((b.foeSide as any).isSR, true);
  assert.deepEqual(statusAction(b, 'player', 'Stealth Rock'), ['Stealth Rock is already up']);
  assert.deepEqual(statusAction(b, 'player', 'Spikes'), ['Spikes: 1 layer']);
  assert.deepEqual(statusAction(b, 'player', 'Spikes'), ['Spikes: 2 layers']);
  assert.deepEqual(statusAction(b, 'player', 'Spikes'), ['Spikes: 3 layers']);
  assert.deepEqual(statusAction(b, 'player', 'Spikes'), ['Spikes are already at 3 layers']);
  assert.equal((b.foeSide as any).spikes, 3);
  assert.deepEqual(statusAction(b, 'foe', 'Toxic Spikes'), ['Toxic Spikes: 1 layer']);
  assert.equal((b.playerSide as any).toxicSpikes, 1);
  assert.deepEqual(statusAction(b, 'foe', 'Toxic Spikes'), ['Toxic Spikes: 2 layers']);
  assert.deepEqual(statusAction(b, 'foe', 'Toxic Spikes'), ['Toxic Spikes are already at 2 layers']);
});

test('setup moves name the stat, honour Contrary and Simple, and stop at +6', () => {
  const b = battle(mon('Zigzagoon', { nickname: 'Ziggy' }), mon('Poochyena'));
  assert.deepEqual(statusAction(b, 'player', 'Swords Dance'), ["Ziggy's Attack +2 (now +2)"]);
  b.team[0].boosts.atk = 5;
  assert.deepEqual(statusAction(b, 'player', 'Swords Dance'), ["Ziggy's Attack +1 (now +6)"]);
  assert.deepEqual(statusAction(b, 'player', 'Swords Dance'), ["Ziggy's Attack won't go any higher"]);
  assert.deepEqual(statusAction(b, 'player', 'Hone Claws'), ["Ziggy's Attack won't go any higher", "Ziggy's accuracy +1 (now +1)"]);

  const contrary = battle(mon('Spinda', { ability: 'Contrary' }), mon('Poochyena'));
  statusAction(contrary, 'player', 'Dragon Dance');
  assert.equal(contrary.team[0].boosts.atk, -1);
  assert.equal(contrary.team[0].boosts.spe, -1);
  const simple = battle(mon('Numel', { ability: 'Simple' }), mon('Poochyena'));
  statusAction(simple, 'player', 'Calm Mind');
  assert.equal(simple.team[0].boosts.spa, 2);
  assert.equal(simple.team[0].boosts.spd, 2);
  // Self-boosts aren't blocked by the user's own Clear Body.
  const clear = battle(mon('Beldum', { ability: 'Clear Body' }), mon('Poochyena'));
  statusAction(clear, 'player', 'Shell Smash');
  assert.equal(clear.team[0].boosts.def, -1);
});

test('foe stat drops respect Clear Body, Hyper Cutter, Mist and trigger Defiant', () => {
  const b = battle(mon('Zigzagoon'), mon('Tentacool', { ability: 'Clear Body' }));
  assert.deepEqual(applyBoosts(b, b.foes[0], b.team[0], { atk: -1 }, true, 'foeSide'), ["Tentacool's Attack isn't lowered (Clear Body)"]);
  const cutter = battle(mon('Zigzagoon'), mon('Corphish', { ability: 'Hyper Cutter' }));
  const events = applyBoosts(cutter, cutter.foes[0], cutter.team[0], { atk: -1, def: -1 }, true, 'foeSide');
  assert.deepEqual(events, ["Corphish's Attack isn't lowered (Hyper Cutter)", "Corphish's Defense -1 (now -1)"]);
  const mist = battle(mon('Zigzagoon'), mon('Poochyena'), { foeSide: { isMist: true } as any });
  assert.match(applyBoosts(mist, mist.foes[0], mist.team[0], { atk: -1 }, true, 'foeSide')[0], /Mist/);
  const defiant = battle(mon('Zigzagoon'), mon('Mankey', { ability: 'Defiant' }));
  applyBoosts(defiant, defiant.foes[0], defiant.team[0], { atk: -1 }, true, 'foeSide');
  assert.equal(defiant.foes[0].boosts.atk, 1);
});

test('Recover heals half and fails at full HP', () => {
  const b = battle(mon('Staryu'), mon('Zigzagoon'));
  b.team[0].hp = 25;
  const p = pokemon(b.team[0], 'rnb');
  const max = p.maxHP() as number;
  const before = p.originalCurHP as number;
  const [text] = statusAction(b, 'player', 'Recover')!;
  const after = pokemon(b.team[0], 'rnb').originalCurHP as number;
  assert.equal(after, Math.min(max, before + Math.floor(max / 2)));
  assert.equal(text, `Recover: +${after - before} HP (${after} / ${max})`);
  b.team[0].hp = 100;
  assert.deepEqual(statusAction(b, 'player', 'Recover'), ['Recover failed: HP is already full']);
});

test('Leech Seed names the target and misses Grass types', () => {
  const b = battle(mon('Seedot'), mon('Zigzagoon', { nickname: 'Zig' }));
  assert.deepEqual(statusAction(b, 'player', 'Leech Seed'), ['Zig: Leech Seed']);
  assert.deepEqual(statusAction(b, 'player', 'Leech Seed'), ['Leech Seed failed']);
  const grass = battle(mon('Seedot'), mon('Treecko'));
  assert.deepEqual(statusAction(grass, 'player', 'Leech Seed'), ['Leech Seed failed']);
});

test('other status moves fall back to their catalog effect', () => {
  const b = battle(mon('Zigzagoon'), mon('Poochyena'));
  assert.deepEqual(statusAction(b, 'player', 'Growl'), ["Poochyena's Attack -1 (now -1)"]);
  // Guards are resolved in turns.ts; statusAction alone falls back to the catalog effect.
  assert.deepEqual(statusAction(b, 'player', 'Max Guard'), ["maxguard isn't simulated yet"]);
});

test('Safeguard and Mist go up on the user side for 5 turns and fail while up', () => {
  const b = battle(mon('Zigzagoon'), mon('Poochyena'));
  assert.deepEqual(statusAction(b, 'player', 'Safeguard'), ['Safeguard: 5 turns']);
  assert.equal(b.playerSide.isSafeguard, true);
  assert.equal(b.effectTurns!['playerSide.isSafeguard'], 5);
  assert.deepEqual(statusAction(b, 'player', 'Safeguard'), ['Safeguard already active']);
  // Light Clay only extends screens.
  const clay = battle(mon('Zigzagoon'), mon('Poochyena', { item: 'Light Clay' }));
  assert.deepEqual(statusAction(clay, 'foe', 'Mist'), ['Mist: 5 turns']);
  assert.equal(clay.foeSide.isMist, true);
  assert.deepEqual(statusAction(clay, 'foe', 'Mist'), ['Mist already active']);
});

test('Safeguard stops status from the other side, not from Infiltrator', () => {
  const b = battle(mon('Grimer'), mon('Zigzagoon'), { foeSide: { isSafeguard: true } as any });
  assert.deepEqual(statusAction(b, 'player', 'Toxic'), ['Status failed: Safeguard']);
  assert.ok(!b.foes[0].status);
  assert.equal(statusBlocked(b, b.team[0], b.foes[0], 'brn', 'Scald'), 'Safeguard');
  assert.deepEqual(statusAction(b, 'player', 'Confuse Ray'), ['Confusion failed: Safeguard']);
  // The user's own side being safeguarded doesn't matter.
  const own = battle(mon('Grimer'), mon('Zigzagoon'), { playerSide: { isSafeguard: true } as any });
  assert.deepEqual(statusAction(own, 'player', 'Toxic'), ['Zigzagoon: badly poisoned']);
  const infiltrator = battle(mon('Grimer', { ability: 'Infiltrator' }), mon('Zigzagoon'), { foeSide: { isSafeguard: true } as any });
  assert.deepEqual(statusAction(infiltrator, 'player', 'Toxic'), ['Zigzagoon: badly poisoned']);
});

test('Mist stops stat drops from the other side, not from Infiltrator', () => {
  const b = battle(mon('Zigzagoon'), mon('Poochyena'));
  statusAction(b, 'foe', 'Mist');
  assert.deepEqual(statusAction(b, 'player', 'Growl'), ["Poochyena's Attack isn't lowered (Mist)"]);
  const infiltrator = battle(mon('Zigzagoon', { ability: 'Infiltrator' }), mon('Poochyena'), { foeSide: { isMist: true } as any });
  assert.deepEqual(statusAction(infiltrator, 'player', 'Growl'), ["Poochyena's Attack -1 (now -1)"]);
});

test('Safeguard and Mist run out after 5 turns', () => {
  let b = battle(mon('Zigzagoon'), mon('Poochyena'));
  statusAction(b, 'player', 'Safeguard');
  statusAction(b, 'foe', 'Mist');
  for (let i = 0; i < 4; i++) b = advanceTurn(b);
  assert.equal(b.playerSide.isSafeguard, true);
  assert.equal(b.effectTurns!['playerSide.isSafeguard'], 1);
  b = advanceTurn(b);
  assert.equal(b.playerSide.isSafeguard, false);
  assert.equal(b.foeSide.isMist, false);
});

test('Safeguard keeps Toxic Spikes from poisoning a Pokémon that switches in', () => {
  const b = battle(mon('Zigzagoon'), mon('Poochyena'), { playerSide: { toxicSpikes: 1 } as any });
  b.team.push(mon('Wurmple'));
  assert.equal(switchEntry(b, 'player', 1).battle.team[1].status, 'psn');
  (b.playerSide as any).isSafeguard = true;
  assert.ok(!switchEntry(b, 'player', 1).battle.team[1].status);
});

test('a held status berry cures the status it is made for as soon as it lands', () => {
  const cheri = battle(mon('Pikachu'), mon('Zigzagoon', { item: 'Cheri Berry' }));
  assert.deepEqual(statusAction(cheri, 'player', 'Thunder Wave'), ['Zigzagoon: paralyzed · Cheri Berry cures it']);
  assert.equal(cheri.foes[0].status, '');
  assert.equal(cheri.foes[0].item, '');
  assert.equal(cheri.foes[0].previousItem, 'Cheri Berry');

  const lum = battle(mon('Shroomish'), mon('Zigzagoon', { item: 'Lum Berry' }));
  assert.deepEqual(statusAction(lum, 'player', 'Hypnosis'), ['Zigzagoon: asleep · Lum Berry cures it']);
  assert.equal(lum.foes[0].status, '');
  assert.equal(lum.foes[0].sleepTurnsElapsed, undefined);

  const wrong = battle(mon('Grimer'), mon('Zigzagoon', { item: 'Rawst Berry' }));
  assert.deepEqual(statusAction(wrong, 'player', 'Toxic'), ['Zigzagoon: badly poisoned']);
  assert.equal(wrong.foes[0].item, 'Rawst Berry');
});

test('Unnerve and Klutz keep the status berry from being eaten', () => {
  const unnerve = battle(mon('Pikachu', { ability: 'Unnerve' }), mon('Zigzagoon', { item: 'Cheri Berry' }));
  assert.deepEqual(statusAction(unnerve, 'player', 'Thunder Wave'), ['Zigzagoon: paralyzed']);
  assert.equal(unnerve.foes[0].item, 'Cheri Berry');
  const klutz = battle(mon('Pikachu'), mon('Lopunny', { ability: 'Klutz', item: 'Cheri Berry' }));
  assert.deepEqual(statusAction(klutz, 'player', 'Thunder Wave'), ['Lopunny: paralyzed']);
});

test('a status berry also cures Toxic Spikes poison on switch-in', () => {
  const b = battle(mon('Zigzagoon'), mon('Grimer'), { playerSide: { toxicSpikes: 1 } as any });
  b.team.push(mon('Poochyena', { item: 'Pecha Berry' }));
  const entered = switchEntry(b, 'player', 1);
  assert.equal(entered.battle.team[1].status, '');
  assert.equal(entered.battle.team[1].item, '');
  assert.ok(entered.report.events.some((e) => e.includes('Pecha Berry')));
});

test('a guaranteed status from a damaging move is cured by the matching berry', () => {
  const act = (move: string) => ({ move, outcome: 'min', critical: false, manualDamage: 0, note: '' }) as TurnAction;
  const b = battle(mon('Pikachu', { level: 50, moves: ['Nuzzle'] }), mon('Snorlax', { level: 50, item: 'Cheri Berry', moves: ['Growl'] }));
  const r = resolveTurn(b, { player: act('Nuzzle'), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  assert.equal(r.battle.foes[0].status, '');
  assert.equal(r.battle.foes[0].previousItem, 'Cheri Berry');
  assert.ok(r.events.some((e) => e.text === 'Snorlax: paralyzed · Cheri Berry cures it.'));
});

test('Synchronize passes burn, paralysis and poison back, unless the user is immune', () => {
  const b = battle(mon('Pikachu', { ability: 'Static' }), mon('Ralts', { ability: 'Synchronize' }));
  b.team[0] = mon('Zigzagoon');
  assert.deepEqual(statusAction(b, 'player', 'Thunder Wave'), ['Ralts: paralyzed · Synchronize: Zigzagoon: paralyzed']);
  assert.equal(b.team[0].status, 'par');

  const immune = battle(mon('Pikachu'), mon('Ralts', { ability: 'Synchronize' }));
  assert.deepEqual(statusAction(immune, 'player', 'Thunder Wave'), ["Ralts: paralyzed · Synchronize fails: Electric types can't be paralyzed"]);

  const sleep = battle(mon('Zigzagoon'), mon('Ralts', { ability: 'Synchronize' }));
  assert.deepEqual(statusAction(sleep, 'player', 'Hypnosis'), ['Ralts: asleep']);
  assert.ok(!sleep.team[0].status);
});
