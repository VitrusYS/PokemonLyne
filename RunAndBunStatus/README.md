# RunAndBunStatus

Optional Pokémon Line extension: export live Run & Bun party/battle state from mGBA as JSON. The Lua script reads memory without controlling the game. Any application can consume the JSON file or optional local HTTP/SSE bridge.

## In Pokémon Line

From the parent repository, run `npm start` and select **Calculator + Live Preview**. Open the matching ROM in mGBA, then load `RunAndBunStatus/RunAndBunLive.lua` in Tools → Scripting. Keep the game running. The dashboard follows automatically; Back/Calculator returns to preparation mode. Ordinary calculator use needs neither mGBA nor this bridge.

The website's **Getting started** dialog offers a copyable `dofile("...")` command with this checkout's absolute path. Paste it into mGBA's scripting console instead of using File → Load script. Both load the same entry file; keep its `lua/` folder in place. Standalone website builds ask for the path because the browser cannot discover your checkout. This reader uses mGBA's API; DeSmuME is not supported.

## Independent export

Keep `RunAndBunLive.lua` together with `lua/`. Load the entry point in mGBA. It publishes `live-state.json` in this folder every 15 emulated frames by default, plus immediate updates for new valid battle decisions/exits. A per-frame readiness probe and a 32-position observation buffer preserve fast-forwarded turns between consumer reads. Pausing or closing mGBA stops publication. Reload replaces the callbacks; `RUNANDBUN_EXPORTER.stop()` stops them explicitly.

To customize output cadence/path, copy `config.example.lua` to ignored `config.lua` and edit it. Never share private diagnostic captures or the ROM.

## Compatibility

Tested with mGBA 0.10.5 Lua scripting and profile `runbun-68ec5b0c`:

```text
CRC32   0b5a9694
SHA256  68ec5b0c02e6def8da8dc2b1857b269505418803d44cc2b816fb7471587bf89d
```

The exact release label is not established. The exporter checks the fingerprint before decoding and rejects unknown builds. No ROM or save is bundled. Node.js 22.12+ is used by the parent launcher/bridge. Python is only needed for decoder development tests.

## Available information

- Current player party and enemy roster present in battle memory, including unrevealed enemies.
- Active identity, HP, PP, held item, ability, current types, major status and stat stages.
- Party level, nature, IVs/EVs, stats and identity fields.
- `outside`, `transition` and `active` battle phases; ordinary wild/trainer classification.
- Verified clear weather and temporary rain remaining turns for this profile.

Unsupported weather flags remain unknown. The matched profile now exports 14 named PC boxes with physical slots; see [PC storage](docs/PC_STORAGE.md). Decoded battle effects and readiness are described in the API; coverage remains partial. Four active records are supported structurally, but doubles remain unverified in play and Pokémon Line's AI predictor rejects doubles. This is a sampled state, not a complete event history.

## JSON and API

The updated reader also supplies optional current map/region [location data](docs/LOCATION.md). Reload the same Lua entry after updating. Pokémon Line uses it to keep routine repeated wild encounters out of the timeline after the area's attempt is used; real-emulator map transitions and special area-rule exceptions still need verification.

The complete machine contract is [schema/state.schema.json](schema/state.schema.json). Detailed fields, invariants and examples are in [docs/API.md](docs/API.md); a synthetic full record is [examples/state.json](examples/state.json).

```json
{
  "schemaVersion": 1,
  "kind": "party",
  "sessionId": "producer-session",
  "sequence": 12,
  "capturedAt": 1700000000,
  "profile": "runbun-68ec5b0c",
  "frame": 100,
  "party": [],
  "battle": {
    "inBattle": true,
    "phase": "active",
    "battlerCount": 2,
    "type": "trainer",
    "typeFlags": 8,
    "enemyParty": [],
    "battlers": []
  },
  "field": { "weather": "Rain", "weatherTurnsRemaining": 3 }
}
```

This excerpt illustrates the top-level structure; active records are omitted for brevity and an active payload requires two or four valid matching battlers. Use the full example for validation. `field` is null outside/transition; weather is `""` for clear, `"Rain"`, `"Sun"`, `"Sand"` or `"Hail"` for recognized ordinary weather, or null when unknown. Temporary weather exports 1�8 remaining turns; permanent weather and invalid counters export null. Rain has in-game confirmation; the other masks/countdowns are checked against the matched ROM�s handlers and still need encounter confirmation. `capabilities.field=false` continues to mean complete field support is unavailable. No elapsed/max weather duration is invented.

Run the standalone bridge from this folder:

```sh
node bridge/server.mjs --origin http://127.0.0.1:5173
```

It binds only to `127.0.0.1:55641`. `GET /v1/state` returns an envelope with connection/freshness information; `GET /v1/events` streams SSE `state` events; `GET /health` reports the source file. Only allowed browser origins can read it. The snapshot is supplied only as usable live data when fresh; consumers should retain their last good position through stale/error responses. See [examples/subscribe.mjs](examples/subscribe.mjs).

## Development and examples

[Architecture](docs/ARCHITECTURE.md), [profiles](docs/PROFILES.md) and [testing](docs/TESTING.md) describe decoder behavior and verification. Runtime JavaScript has no external npm dependencies.

The optional Windows viewer is under `examples/windows/`. Run its `Start Companion.cmd` on Windows, or invoke `BattleApp.ps1` with PowerShell. It uses .NET Framework/WinForms and a Node sprite worker; it is an example consumer, not the cross-platform app launcher. Its cached PokeAPI assets are local and ignored.

The existing [MIT license](LICENSE) covers this extension's implementation. Artwork, external dependencies and reference scripts retain their own rights; see [third-party notices](THIRD_PARTY_NOTICES.md).

Active feeds can also include [side effects and remaining counters](docs/SIDE_EFFECTS.md). The full calculator and live dashboard consume the same imported state. Screens, Tailwind and all four hazards have user gameplay confirmation; unusual interactions and all counter boundaries still need broader verification.

See [persistent save identification](docs/SAVE_IDENTITY.md) for the optional `saveIdentity` field and remembered, explicitly selected Pokémon Line destinations. Older producers remain compatible.
