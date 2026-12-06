# Live side effects

Active snapshots optionally include `field.sides.player` and `field.sides.enemy`. Each record contains:

```json
{
  "isReflect": true,
  "isLightScreen": false,
  "isAuroraVeil": false,
  "isTailwind": false,
  "isSR": true,
  "spikes": 2,
  "toxicSpikes": 1,
  "isStickyWeb": true,
  "turns": {
    "isReflect": 5,
    "isLightScreen": null,
    "isAuroraVeil": null,
    "isTailwind": null
  }
}
```

Booleans indicate presence; Spikes is a layer count from 0 to 3, Toxic Spikes from 0 to 2. `toxicSpikes` and `isStickyWeb` are optional for compatibility with earlier side-effect feeds; missing values remain unknown. Null hazard values indicate invalid memory values, not absence. Durations are remaining turns from 1 to 8, or null when inactive or invalid. Older feeds without `sides` keep these calculator fields explicitly unknown. The complete field capability remains false because other effects are still missing.

The importer applies these values to the existing calculator fields, so screens affect damage, Tailwind affects speed, and the AI model receives the same side conditions. Dashboard tags use the existing layout and disappear when effects end.

## ROM evidence and verification limits

Profile `runbun-68ec5b0c` stores two 32-bit side flags at `0x02023610` and two side timer records at `0x02023618`, with **24-byte stride**.

| Effect                | Flag     | Timer byte offset |
| --------------------- | -------- | ----------------- |
| Reflect               | `0x0001` | 0                 |
| Light Screen          | `0x0002` | 2                 |
| Aurora Veil           | `0x0800` | 13                |
| Tailwind              | `0x1000` | 17                |
| Spikes layers         | —        | 8                 |
| Stealth Rock presence | —        | 10                |

Reflect's setter at `0x08066C5A` writes 5 or 8 turns; the end-turn handler at `0x0804286C` checks flag 1 and decrements its counter. The following screen handler at `0x08042934` uses the second screen counter. Side-effect removal code at `0x080619BA` clears flag 1 and counter 0 and emits move ID 115 (Reflect). Aurora Veil's setter at `0x08064E06` writes offset 13; its end-turn handler starts at `0x08042A16`. Tailwind's setter at `0x0806A002` writes 4 to offset 15; its end-turn handler starts at `0x08042D10`. A user capture after Tailwind showed player flags `0x400`, counter 15 = 3, counter 17 = 0. The previous `0x1000`/offset 17 mapping was incorrect and has been removed. Hazard removal code at `0x0806B01C` clears Spikes offset 8; subsequent branches clear the other hazard counters. The Stealth Rock setter at `0x0806C5C8` writes 1 to offset 10.

The user confirmed Reflect, Light Screen, Aurora Veil and Hail in-game on the calculator. Their duration progression still needs a consecutive-turn check. The user also confirmed Spikes and Stealth Rock. A subsequent memory capture with all four hazards on the enemy side contained bytes `[1,1,1,1]` at offsets 8–11 and zeros on the player side, confirming the Toxic Spikes and Sticky Web locations for this encounter. Two Toxic Spikes layers and removal behavior have synthetic coverage; encounter verification is pending. Pokémon-specific temporary conditions are not decoded yet. These hazard fields describe the battlefield; they do not automatically simulate poison or speed changes on a hypothetical switch. Actual active stat modifiers still come from the live battler record.

## Next verification

Use the existing `RUNANDBUN_EXPORTER.captureBattleMemory()` console command with a known effect active at move selection, then repeat after a complete turn. Record the effect and side. Check the dashboard, full calculator and countdown against the game. No extra Lua script is needed.

Reliable turn/menu readiness remains separate work. `battle.phase="active"` currently means a complete battler snapshot, **not** that the turn is finished. The AI still uses its two-second quiet-state heuristic; screens/hazards do not change that guarantee.

## Sleep counters

Active Pokémon optionally export `sleepTurnsRemaining` (1–7), from status bits 0–2, and `sleepTurnsElapsed` (integer or null). The reader tracks decrements by side and Pokémon identity. It starts at zero only after observing that Pokémon awake before becoming asleep. If the first snapshot is already asleep, elapsed time stays unknown. Repeated polling does not add turns; counters reset on waking/new sleep, reader restart or leaving battle. Early Bird decrements by two per attempted action and counts as one observed sleep turn.

The dashboard shows `Sleep N` or `Sleep ?`. Hovering shows the conditional natural wake result at the next attempted action (0% or 100%, since the RAM countdown is known), rather than inventing a random chance. The matched ROM at `0x080452A0` chooses decrement 1, or 2 for ability `0x30` (Early Bird), then clears sleep when the counter is exhausted. External cures/Uproar and hypothetical state edits are not included. This is action-based, not a global end-of-turn clock. Interrupted sampling can miss actions before the first observed sleeping snapshot; elapsed counts should be treated as observed history. Sleep decoding still needs an in-game decrement check.

## Confusion and Encore

Active Pokémon optionally include `confusionTurnsRemaining` (0–5 or null), `encoreTurnsRemaining` (0–3 or null) and `encoreMoveName` (move name, empty string when inactive, or null when unknown). Confusion uses volatile status bits 0–2. Its counter decrements at attempted actions; it includes the final check that clears confusion, so it is not a global turn-end timer.

Encore uses the per-battler disable structure at `0x02023668`, stride40, locked move at offset6 (u16), timer at offset17 (low four bits). The setter at `0x080697FC` finds the previous move, writes its ID, and sets the timer to3. Removal code at `0x080660A6` clears both the move and timer. A user capture on Tirtouga confirmed confusion4; a later Encore capture confirmed move ID479 (Smack Down), timer2 and confusion1. The first capture's Encore fields were zero, so inactive tags are deliberately absent.

The dashboard displays gray `Confusion N` and `Encore · Move N` tags. Known zero values clear them; missing/invalid values stay unknown. The AI wrapper excludes moves other than the live Encore lock and sets its existing player-confusion scoring option when the live player is confused. It does not simulate confusion self-hit damage or Encore turn execution. Full temporary-effect support remains incomplete.
