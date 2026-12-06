# State API v1

## Producer file

`live-state.json` is UTF-8 JSON containing one complete snapshot, replaced every configured interval. Read it again after a brief retry if it disappears while being replaced. On Windows, replacement may require removing the previous file before renaming the completed temporary file; this is not an unconditional atomic-replace guarantee.

`schemaVersion: 1` is the public contract. Ignore the legacy `schema: 2` field retained for prototype compatibility. Consumers should ignore unknown additive fields and reject unsupported major schema versions. [state.schema.json](../schema/state.schema.json) describes producer records, not the HTTP envelope. Cross-record invariants (HP ≤ maxHP, matching roster identity, unique slots/positions) are also checked by the bridge.

| Field          | Meaning                                                            |
| -------------- | ------------------------------------------------------------------ |
| `kind`         | `party` for a snapshot; `error` if reading/ROM verification failed |
| `profile`      | Verified memory-layout profile identifier                          |
| `sessionId`    | Opaque producer session; changes on script reload, start or reset  |
| `sequence`     | Positive publication counter within that session                   |
| `capturedAt`   | Unix seconds from the emulator host clock                          |
| `frame`        | Emulator frame counter; may move backwards on rewind/load state    |
| `party`        | Current player party, up to six entries; not PC storage            |
| `battle`       | Battle gate, phase, opponent roster, active records                |
| `capabilities` | Explicit supported/unsupported data categories                     |
| `field`        | `null`: field conditions are currently unknown                     |

An error record has `error: {code, message}` and no party/battle payload. `READ_FAILED` includes checksum/unsupported-build errors and transient invalid party records. Do not interpret it as an empty team.

### Battle phase

- `outside`: in-battle flag is clear; opponent and active arrays are empty, even if old RAM remains.
- `transition`: in-battle flag is set, but records cannot yet be matched/validated. `battlers` is empty; `error` describes why. `enemyParty` may be partial; do not import that roster as authoritative.
- `active`: all two or four active records pass identity and basic bounds checks. This can include damage animations, switching, fainted battlers and turn processing. It does not identify move-selection readiness.

### Pokémon fields and identity

`id` combines OT ID and personality in hexadecimal. It is useful within a save, not a globally unique ID or a guarantee against cloned Pokémon. Match active records by **side + slot + id**. Never identify a Pokémon by species alone.

`slot` is **1-based** within its party. `battlerId` and `position` are **0-based**. Position parity identifies side: even player, odd enemy. Arrays are ordinary JSON arrays. `moves`, `moveNames` and `pp` always have four aligned entries; zero move ID and empty name mean no move.

Species/move/item/ability numbers are **ROM-internal IDs, not PokeAPI or National Dex IDs**. Names are display labels; downstream calculators must normalize names/forms through their own mapping.

| Data                   | Fields / convention                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------ |
| HP                     | `hp`, `maxHP`; zero HP is valid                                                      |
| Stats                  | `attack`, `defense`, `speed`, `spAttack`, `spDefense`                                |
| Item                   | `heldItem`, `itemName`; `0` / empty string means none                                |
| Ability                | `abilityId`, `abilityName`; party also has `abilitySlot`                             |
| Major status           | `status` raw bitfield; `statusName`: empty, `slp`, `tox`, `psn`, `brn`, `frz`, `par` |
| Nature/IVs/EVs         | `natureName`, `ivs`, `evs`; keys `hp, atk, def, spe, spa, spd`                       |
| Active types           | `types`, deduplicated current type names                                             |
| Active stages          | `boosts`: `atk, def, spe, spa, spd, accuracy, evasion`, signed -6…+6                 |
| Active volatile status | `volatileStatus`, raw status2 bits; not decoded and not all battle effects           |
| Provenance             | `source`: `party memory` or `active battle memory`                                   |

Party values may lag during battle. For an active Pokémon, use its entire `battle.battlers` record as the current view, including HP, PP, item, ability, types and boosts. IVs/EVs/nature still come from the matching party record. Do not multiply exported stats by boosts while also passing those boosts separately to a calculator; follow that calculator's stat conventions.

```js
function currentTeam(snapshot, side) {
  const roster = side === 'player' ? snapshot.party : snapshot.battle.enemyParty;
  if (snapshot.battle.phase === 'transition' && side === 'enemy') return null;
  return roster.map(
    (mon) =>
      snapshot.battle.battlers.find(
        (active) => active.side === side && active.slot === mon.slot && active.id === mon.id,
      ) ?? mon,
  );
}
```

Always replace a previous imported roster when applying a valid full snapshot; remove departed slots and accept `0`, empty strings and empty arrays. Never use truthiness to merge item/HP/status values. Clear the current enemy view outside battle. Unknown field/volatile information must remain unknown, not be assumed absent.

## HTTP bridge

### Optional current location

Updated producers can include root `location: {mapGroup, mapNumber, areaId, areaName}` or `null`, with `capabilities.location: true`. These are the current map and its region section, not Route Guide IDs. Section identity groups maps such as cave floors; scope it to the producer profile and the linked game. A null/omitted location is unknown, not a cached prior route. See [location contract and matched-ROM evidence](LOCATION.md). Pokémon Line retains the area on new wild encounter records and hides later routine encounters in an already-used area; older unlocated history is not reconstructed.

`GET /v1/state` returns:

```json
{
  "apiVersion": 1,
  "connection": "waiting",
  "snapshot": null,
  "error": null,
  "receivedAt": null,
  "sourceUpdatedAt": null
}
```

`snapshot` becomes the latest valid party snapshot. When a producer error retains good observations, the optional `observationSnapshot` contains that validated error publication and its buffer. Recorders may consume its unseen good observations; never apply the error publication or the retained `snapshot` as a live calculator update. `observationSnapshot` is null for normal publications and invalid-file errors. `receivedAt` is when the bridge accepted the latest producer record; `sourceUpdatedAt` is the source file's modification time, both ISO timestamps. The bridge polls every 250ms and treats a file older than 3 seconds as stale. A paused emulator therefore becomes stale, even when nothing about the battle changed.

- `waiting`: no feed has been accepted yet.
- `live`: valid, recently modified file. Check `snapshot.battle.phase` independently.
- `stale`: publication stopped. Last snapshot is retained for display only.
- `error`: producer error or invalid JSON/record (`INVALID_FEED`). Last valid snapshot remains available but is **not live**.

`GET /health` confirms that the bridge is running; `ok: true` does not imply that mGBA is connected. File errors are represented in the envelope; the snapshot endpoint still returns HTTP 200. Browser-origin denials return 403, unsupported methods 405 and unknown routes 404.

### Push subscription

`GET /v1/events` is SSE, not WebSocket. On connection it sends the current envelope immediately, followed by event `state` whenever the envelope changes. There is a 15-second comment heartbeat. Event IDs are bridge-local; there is no historical replay. Reconnecting obtains a full current snapshot, so clients do not need missed deltas.

```js
const events = new EventSource('http://127.0.0.1:55641/v1/events');
events.addEventListener('state', (event) => {
  const update = JSON.parse(event.data);
  if (update.connection !== 'live') {
    showDisconnected(update.connection, update.error);
    return;
  }
  applyFullSnapshot(update.snapshot);
});
events.onerror = () => showDisconnected('bridge unavailable');
// On component/application teardown:
// events.close();
```

Start the bridge with `--origin` matching your browser application's exact origin. Prefer a local application origin rather than an HTTPS public page; browser private-network restrictions may require additional user/browser setup. The service has no remote bind option, no write endpoints and no game-control API. At most 32 SSE clients are accepted. Large writes wait for the socket to drain without disconnecting. While a client is blocked, only the latest unsent envelope is retained, including its recent observation buffer; heartbeats do not replace pending state. This bounds queuing but does not make arbitrarily slow clients lossless. Actual socket closure/errors remove the subscriber.

File readers and SSE consumers must accept a new session, a lower frame counter and a changed roster after loading a save state. This is a current-state feed, not a lossless event log: a change that occurs and reverses between polls may not be observed. The optional bridge supplies push delivery to clients; Lua itself does not make network requests.

### Optional encounter category

Version 1 snapshots may include `battle.type: "wild" | "trainer" | "unknown"` and `battle.typeFlags` (unsigned 32-bit raw flags). Missing type means unknown for older exporters. `capabilities.battleType` advertises this reader. The exporter classifies only active ordinary battles; unknown special modes must not be inferred as wild from their roster. Out-of-battle and transitional snapshots omit typeFlags and report unknown.

`GET /health` additionally returns `sourceFile`, the absolute local feed path. The launcher checks this to avoid reusing a bridge serving another checkout. This is a local diagnostic endpoint under the same Host/origin restrictions as other routes.

### Partial weather support

Active snapshots may contain `field: {"weather":"Rain","weatherTurnsRemaining":3}`. Recognized names are `Rain`, `Sun`, `Sand` and `Hail`; clear weather is an empty string, unsupported or conflicting flags produce null. Temporary weather exports 1–8 remaining turns. Permanent weather has a null counter even if the shared memory counter still contains a value from previous weather. Invalid temporary counters also produce null, so null alone does not establish permanence. Outside/transition snapshots retain null field. Older null-field feeds remain supported. `capabilities.field=false` still indicates that complete field support is unavailable. Counters decrement at end of turn; elapsed/total duration is not inferred from a first snapshot. Rain is confirmed in-game; other ordinary weather is supported based on matched-ROM analysis pending encounter confirmation. See [weather evidence](WEATHER.md).

### Partial side-effect support

Active `field` records may additionally contain `sides.player` and `sides.enemy`, with screen/Tailwind booleans, remaining counters, Spikes layers and Stealth Rock presence. See [side-effect JSON and ROM evidence](SIDE_EFFECTS.md). Missing sides remain unknown for older feeds; `capabilities.field=false` still denotes incomplete field support.

### Sleep wake estimate in PokemonLine

The dashboard's Sleep badge tooltip estimates natural wake-up at the next attempted action from **observed elapsed sleep actions**, not the hidden remaining countdown. For ordinary random sleep the estimates after 0, 1, 2 and 3 blocked actions are 0%, 33.3%, 50% and 100%. Early Bird uses double decrements: 33.3% initially, then 100% after one blocked action. Unknown or inconsistent elapsed history produces an unknown estimate.

This matches the normal sleep initializer in the supported ROM (0x080581BC: RNG modulo 3 plus 2) and its decrement handler (0x080452A0: Early Bird decrements twice). See [sleep mechanics](<https://bulbapedia.bulbagarden.net/wiki/Sleep_(status_condition)>). Rest's fixed sleep duration is a separate case; its source is not currently identified, so the tooltip states the ordinary-sleep assumption. External cures and Uproar are excluded. The estimate is informational and does not simulate a turn.

### Optional labeled battle diagnostics

Using the same loaded Lua script, `RUNANDBUN_EXPORTER.captureBattleMemory()` still writes `memory-capture.json`. An optional label preserves separate captures, for example:

```lua
RUNANDBUN_EXPORTER.captureBattleMemory("moves") -- at move selection
RUNANDBUN_EXPORTER.captureBattleMemory("bag")   -- inside the bag
RUNANDBUN_EXPORTER.captureBattleMemory("party") -- inside the switch menu
```

Labels allow 1–32 letters, digits, underscores or hyphens. Each file is named `memory-capture-<label>.json`; reusing a label overwrites it. Captures include the existing battle-global slice, the snapshot and IWRAM (base 0x03000000, hex-encoded 0x8000 bytes) to investigate controller/menu readiness. Capture files are local, ignored by Git and may contain private game information. Ordinary live exports do not include raw memory. Readiness detection remains unverified; these diagnostics do not alter the current timing heuristic.

### Decision readiness (optional)

For the supported ROM, `battle.readiness` is `action`, `moves`, `bag`, `party`, `processing` or `unknown`. This is separate from `phase`: active records can be complete while a turn is still processing. PokemonLine holds its last complete decision position and AI probabilities during bag/party/processing states, resuming on action/move selection. Raw exports still contain current data. Battle endings and new exporter sessions clear the held position. Older feeds without readiness and unsupported doubles retain the existing two-second quiet-state heuristic.

Capture evidence: move selection has main callback2 0x0803816D, battle selection function 0x0803BE39 and player controller0x0806FBF5; bag callback2 is0x081DC105; party callback2 is0x081E195D. Callback2 lives at0x030022C4, battle function at0x03005D04 and controller array at0x03005D70. The ROM battle dispatcher0x08039C64 calls that array. Move handler0x0806FBF4 polls input and action handler0x0806F1D8 polls the action cursor; both are accepted only with the battle callback and selection function. Other combinations are held as processing. Bag/party return handlers0x08071C94/0x08071BD8 explicitly wait for the battle callback before returning their selection. All addresses are specific to this ROM profile. User captures confirmed the three menu combinations; processing hold/resumption still needs live user verification.

### Toxic and move restrictions

Active records optionally include `toxicCounter` (0–15, only when statusName is tox), `disableTurnsRemaining` (0–4 or null), `disabledMoveName` (empty if inactive; name if active; null if invalid), `tauntTurnsRemaining` (0–4 or null) and `choiceMoveName` (empty for no effective lock, name for a lock, null when unreadable). These are additive v1 fields; missing values remain unavailable in older feeds.

Toxic counter is the number of damage increments recorded in status bits8–11, not global turns in battle. The ROM increments before damage, caps at15 and multiplies max(1,floor(maxHP/16)) by the new counter (0x08043A7C–0x08043ABC). The dashboard shows the recorded count and next tick estimate on hover. The calculator receives the next multiplier for KO/residual estimates; the adapted Run & Bun residual math uses the matched rounding/cap. Full projected-turn residual simulation remains manual; this does not add general end-of-turn resolution.

Disable move is disable structure+4, timer+15 low nibble. Setter0x08069690 writes move and duration4; move availability0x08042142 compares that move. Taunt timer is+22 low nibble; setter0x0806BA0C sets3/4 based on order, and availability0x080421B2 excludes Status-category moves. Choice moves are u16 entries at the EWRAM battle structure (pointer0x02023A0C)+0xD8+2\*battlerId, checked by0x08042234. Zero/FFFF indicates no chosen move. Pointer bounds are checked. A lock applies only while an actual Choice Band/Specs/Scarf is held; Klutz, Embargo (status3 at0x02023648, mask0x20000) and Magic Room (field flags0x02023A58, bit1) suppress it per hold-effect handler0x0804EE30. Ability suppression interactions are not fully decoded yet.

PokemonLine annotates blocked moves while leaving hypothetical damage controls editable. Enemy AI filters known PP/Encore/Disable/Taunt/Choice restrictions and supplies known player Taunt/confusion flags. Struggle, enemy switches and other forced actions are not predicted. Tags clear on known zero; unsupported/missing conditions remain covered by the existing partial-state warnings. Live gameplay verification of these new offsets/counter progression is still pending.

### Internal AI decision history

Optional active fields: `firstTurn` (boolean/null), `previousMoveName` (string/null; empty means no prior move on entry), and `protectPreviousTwo` (boolean/null; observed Protect attempts in both preceding turns). These feed AI settings, not battle badges. `battle.turnCounter` is a saturating 0–255 completed-turn counter; it is not the planner turn number.

Matched ROM: Disable structure byte25 is initialized to2 at0x08039D28/0x0803A962 and decremented at0x0803DCDC–0x0803DCE4; AI tests nonzero (e.g.0x0815C4BE). Counter0x03005D23 increments/caps255 at0x0803BB00–0x0803BB0E. LastMoves0x020235CC is cleared on entry at0x08039D30 and written at0x0805CB52, orFFFF at0x0805CBBC.

The reader retains decision snapshots in memory. Previous moves require consecutive completed turns, the same active identity and exactly one compatible PP decrease matching LastMoves (FFFF allows a failed attempt). Repeated polls preserve history; menus/processing never advance it. Missed turns, rollback, PP restoration/moveset changes, saturation and ambiguous/no-PP actions produce null instead of guessed previous moves. Refresh/reload mid-battle needs a baseline plus an observed turn for previous-move history. First-turn information comes directly from the verified structure. Multi-turn attacks/Struggle and other actions without an identifiable PP decrease remain unknown. Reload/reset/outside-battle clears observations. Gameplay confirmation of these new fields is still pending.

Partial trapping optionally exports `trappingTurnsRemaining` (0–8 or null) and `trappingMoveName` (string or null). Zero/empty means absent. The matched ROM decrements the timer before damage, so1 predicts expiry without another damage tick. Binding Band effectiveness is not exported; consumers must use an uncertainty range rather than infer it from the current opponent item.

Optional species fields: catchRate (integer0–255/null), isUltraBeast (boolean/null). These are the active species table's catch-rate byte+8 and flag0x8 at+32. Catch consumers must use this build's ball/status arithmetic and disclose missing critical-capture/route conditions; see ../../docs/CATCH_PROBABILITY.md.

Optional side field isSeeded (boolean/null) is decoded for singles from the corresponding active status3 mask4. Doubles remains null. Omitted fields in older feeds remain Unknown; do not infer absence.

Optional field keys now include terrain (empty/Electric/Psychic/Misty/Grassy/null), terrainTurnsRemaining (1–8/null), trickRoom (boolean/null), trickRoomTurnsRemaining (1–5/null). Terrain has a shared timer and exact single-flag detection; contradictory terrain flags produce null.255 terrain duration is indefinite, represented as null. Active effects with unverified counters retain their known presence and unknown duration. Timers never imply an effect when absent. Missing keys in older feeds remain unknown.

Matched ROM terrain setter08046834/0806176C uses flags40Electric,80Psychic,100Misty,200Grassy and counter02023A61. Surge ability entries226–229 and their setter branches corroborate the names. Room helper0806C2E8/0806C35E sets flag2/counter02023A60 for Trick Room (effectF1 in move433), with duration5 and toggle removal. Wonder/Magic Room and Gravity are not yet imported as calculator fields. capabilities.field=true means some known field data, not complete battle-state coverage.

See [persistent save identification](SAVE_IDENTITY.md) for the optional `saveIdentity` field and remembered, explicitly selected Pokémon Line destinations. Older producers remain compatible.

### PC storage (optional)

`storage` is either a complete scan of 14 named boxes with sparse, 1-based Pokémon slots, or an explicit unavailable record with a reason. Boxed records omit HP, status and battle stats; never import those missing values as measured health. Owned IDs remain stable across party/PC transfers. Keep last received boxes only for the same game while a scan is unavailable. See [PC storage contract, consumer rules and ROM evidence](PC_STORAGE.md).

### Retained battle ending (optional)

Outside snapshots can include `battle.endedBattle = { type, playerParty, enemyParty }`. Both parties contain ordinary checksummed Pokemon records. This is historical exit evidence, never the current enemy roster; `battle.enemyParty` and `battle.battlers` remain empty outside battle. The decoder retains the last validated in-battle party state, attempts a fresh enemy-party read on first exit, and accepts that fresh roster only when slot/identity agreement holds. An observed all-fainted player party is retained even if the outside party has already healed. The payload persists until the next battle, reader reset or save-identity change, so consumers sampling less often can see it. Reloading a reader after the exit cannot recover evidence it never observed.

Consumers must match enemy identities and battle type against the observed fight before applying an outcome; an empty enemy roster is not victory. Unmatched/missing evidence means an unknown result. `type` is wild/trainer/unknown; supported trainer victories use a completely fainted opposing party, losses a completely fainted non-egg player party. Wild catches are evaluated by the ownership ledger rather than interpreted as trainer victories. These records do not identify the finishing move or damage/KO credit. No new ROM addresses or write access are used.

### Battle observation buffer (optional)

`observations` is an ordered array of up to 32 ordinary producer snapshots from the same `sessionId` and `profile`. Each has its own `sequence`, `capturedAt`, `frame`, party/battle/field and optional save identity; it cannot contain another observation buffer. Sequences strictly increase and cannot exceed the outer snapshot's sequence. The final observation may equal the outer sequence; consume that publication only once. Non-null save keys must agree. The bridge validates the whole array and cross-record invariants before publishing it. Error publications can retain recent good observations; consumers should treat the current error separately.

The array retains distinct valid singles action/move decisions and outside snapshots with ending evidence, refining the last entry within the same turn/active pair. It omits PC data (`storage.status = unavailable`, reason `Historical battle observation`) to avoid copying 14 boxes per turn. Use the outer regular snapshot for PC updates; never empty known boxes because a historical observation lacks them. Readiness is probed every emulator frame; newly reached decisions and exits publish immediately in addition to the configured full-export cadence. Reset/reload/save change/frame rollback starts a new session and clears the buffer.

Consumers should deduplicate by session plus sequence and apply unseen observations chronologically, then show the outer latest snapshot. A producer buffer is a short transport window, not persistent fight history. Longer outages and invalid/missed decisions remain gaps. Older producers without `observations` are compatible but supply only their current snapshot.
