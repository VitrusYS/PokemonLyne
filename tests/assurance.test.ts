// Assurance (expansion 1.6.0 EFFECT_ASSURANCE): double power when the target already took damage from a move this
// turn, or hurt itself in confusion. In singles that is the confusion self-hit; in doubles the partner's hit too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction, type TurnInput } from '../src/turns';
import { withDefaultLeads } from '../src/doubles';

const mon = (species: string, level: number, moves: string[], extra: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level, moves, pp: moves.map(() => 10), ...extra });
const act = (move: string, extra: Partial<TurnAction> = {}): TurnAction => ({ move, outcome: 'max', critical: false, manualDamage: 0, note: '', ...extra } as TurnAction);
const singles = (team: Mon[], foes: Mon[]): Battle => ({
  mode: 'rnb', turn: 1, team, foes, box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: false,
  trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
} as unknown as Battle);
const texts = (r: { events: { text: string }[] }) => r.events.map((e) => e.text).join('\n');
const lost = (before: Mon, after: Mon) => before.hp - after.hp;

test('Assurance doubles after the target hurt itself in confusion this turn (singles)', () => {
  const b = () => {
    const confused = mon('Pidgeot', 50, ['Gust']);
    confused.confusionTurnsElapsed = 1;
    return singles([confused], [mon('Sableye', 30, ['Assurance'])]);
  };
  // Pidgeot is faster: it hurts itself first, then Sableye's Assurance doubles.
  const plain = resolveTurn(b(), { player: act('Gust'), foe: act('Assurance'), first: 'auto', remaining: {} });
  const hurt = resolveTurn(b(), { player: act('Gust', { assume: { selfHit: true } }), foe: act('Assurance'), first: 'auto', remaining: {} });
  assert.doesNotMatch(texts(plain), /Assurance doubles/);
  assert.match(texts(hurt), /Assurance doubles: Pidgeot was already hurt this turn/);
  const hit = (r: typeof plain) => Number(/Assurance · max roll: (\d+) HP/.exec(texts(r))?.[1]);
  assert.ok(hit(hurt) > 1.7 * hit(plain), `${hit(hurt)} vs ${hit(plain)}`);
});

test('Assurance doubles in doubles when the partner hit the same target first', () => {
  const b = withDefaultLeads({
    mode: 'rnb', turn: 1, doubles: true, box: [], active: 0, opponent: 0, weather: '', terrain: '', trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
    team: [mon('Snorlax', 60, ['Splash']), mon('Blissey', 60, ['Splash'])],
    foes: [mon('Jolteon', 50, ['Thunder Shock']), mon('Sableye', 30, ['Assurance'])],
  } as unknown as Battle);
  const target = { side: 'player' as const, slot: 0 as const };
  const r = resolveTurn(b, { player: act('Splash'), player2: act('Splash'), foe: act('Thunder Shock', { target }), foe2: act('Assurance', { target }), first: 'auto', remaining: {} } as TurnInput);
  assert.equal(r.error, undefined, r.error);
  assert.match(texts(r), /Assurance doubles: Snorlax was already hurt this turn/);
  // Against the other target it doesn't.
  const other = resolveTurn(b, { player: act('Splash'), player2: act('Splash'), foe: act('Thunder Shock', { target }), foe2: act('Assurance', { target: { side: 'player', slot: 1 } }), first: 'auto', remaining: {} } as TurnInput);
  assert.doesNotMatch(texts(other), /Assurance doubles/);
  void lost;
});
