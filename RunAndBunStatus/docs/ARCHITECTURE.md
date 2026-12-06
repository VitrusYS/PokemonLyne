# Architecture and development

```text
mGBA + matching Run & Bun ROM
    RunAndBunLive.lua         portable entry point
      lua/profile.lua        addresses, layout, ROM fingerprint, name aliases
      lua/reader.lua         read-only party and battler decoding
      lua/json.lua           deterministic JSON encoding
      lua/runtime.lua        callbacks, configuration, file publication
              |
       live-state.json
          /        \
 file consumer    bridge/server.mjs
 example window   validation + freshness + HTTP + SSE
                         |
                  calculator / overlay / integration
```

The Lua layer owns all knowledge of emulator memory. The bridge has no ROM access and no game-control methods. The example window and sprite worker consume the same published state as another app would.

## Reader behavior

Party records use the Run & Bun variant of Gen III shuffled/XOR-encrypted records. All twelve decrypted words contribute to the stored checksum. Personality selects one of 24 block arrangements. This ROM uses custom IV and ability-slot packing; generic Emerald decoders are not interchangeable.

The player count bounds the player roster. During battle the reader scans six opponent slots and matches active battlers against their side's roster using slot, personality and OT ID. It builds the active array separately and publishes it only if all records validate. Transition snapshots never contain a partially built active array. An in-battle flag gates opponent reads so stale enemy RAM is not displayed after a fight.

Species, move, item and ability labels are read from the running ROM. The profile carries display aliases where short ROM species labels truncate names or omit forms. These aliases are labels, not a calculator or PokeAPI ID mapping.

The ROM CRC is checked once per producer session, before decoding. Start/reset callbacks create a new session. Frame callbacks publish every configured interval, including unchanged states as a freshness signal. Script reload removes the previous exporter's callbacks; it does not accumulate another polling loop.

## Boundaries and limitations

- All reads happen synchronously within the frame callback. They can still reflect intermediate game logic during animations or switches; no turn-readiness detector exists yet.
- Party and active records intentionally coexist. Consumers must prefer matching active data instead of assuming the stored party instantly reflects consumed items or damage.
- The feed is a sampled current view, not a transactional history. It can miss events between publications, especially at emulator fast-forward speed.
- Invalid data is represented by an error/transition, not guessed from previous RAM. The bridge retains a last good snapshot with a separate freshness/error indicator.
- The bridge's lightweight validator checks core shapes, bounds and cross-record invariants. The full producer contract is also specified in JSON Schema and tested against synthetic output; the bridge does not execute a general JSON Schema engine.
- Existing single-battle behavior was checked against a local saved capture. Four-battler layouts, unusual transformations and long gameplay sessions still need live verification.

## Configuration

Copy `config.example.lua` to `config.lua`. Options are `outputFile`, `updateFrames` (integer 1–3600) and `enableCaptures` (default false). Local configuration is executable Lua; use your own trusted file. Custom output directories must already exist. The Windows example always reads the default root `live-state.json`; use a custom consumer when changing that path.

Raw RAM capture is an opt-in diagnostic facility: with `enableCaptures = true`, create an empty `capture.request` beside the entry script, then run mGBA. The next update writes `memory-capture.json` and removes the request. Capture data can include player-specific information; it is excluded from Git. The example window's **Save snapshot** button instead saves only the decoded JSON it is displaying.

## Extending the project

1. Add newly understood addresses/offsets to a separately verified profile. Do not silently reuse addresses across ROM builds.
2. Add reader fields with explicit unknown semantics. Preserve zero/false/empty values.
3. Update the schema, API guide and a synthetic regression case.
4. Test live behavior in mGBA before marking a newly decoded condition supported.
5. Keep integrations at the JSON/SSE boundary; do not couple the core reader to a specific calculator or UI.

Breaking contract changes require a new `schemaVersion`. Additive optional fields can remain on v1. Legacy `schema: 2` is only a prototype compatibility field and should not be used by new clients.

## Tests

`npm test` uses Node's built-in test runner, a temporary feed file and a random loopback port. `python tests/test_reader.py` uses Lupa's Lua 5.4 runtime, sparse invented memory and JSON Schema validation. Neither requires mGBA, a ROM or network access after test dependencies are installed. CI runs both on Windows and Linux.

For a Windows render-only check:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File BattleApp.ps1 -PreviewInput examples/state.json -PreviewOutput preview.png
```

The fixture is synthetic, not a legal Pokémon team or a saved player's battle. Sprites appear only if already cached; rendering a preview does not fetch assets or start a persistent window.
