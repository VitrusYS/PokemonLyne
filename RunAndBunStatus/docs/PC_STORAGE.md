# PC storage

The existing `RunAndBunLive.lua` entry script exports all 14 PC boxes for the fingerprinted `runbun-68ec5b0c` profile. No additional Lua script is needed. Reload that entry script after updating the extension.

## JSON contract

Snapshots optionally include `storage`. A successful scan has `status: "complete"`, `currentBox` (1–14), and exactly 14 ordered `boxes`. Each box has `index` (1–14), its decoded `name`, numeric `wallpaper`, and a sparse `pokemon` array containing occupied records only. A boxed Pokémon's `slot` (1–30) preserves its physical position; array indices do not describe slot positions. Empty boxes have `pokemon: []`.

The following is one box entry within a complete scan:

```json
{
  "index": 1,
  "name": "BOX 1",
  "wallpaper": 0,
  "pokemon": []
}
```

Boxed records include the normal owned identity (`id`, `otId`, `personality`), nickname, species, level, experience, egg flag, item, ability, nature, friendship, four aligned moves/PP, and IVs/EVs. Names accompany internal game IDs. See [the schema](../schema/state.schema.json), `$defs.boxedPokemon`, for exact fields and bounds. IDs use the same OT/personality pair as party records, allowing transfers and evolution without changing ownership identity. Clones with the same pair are rejected as ambiguous.

PC records contain **no current HP, status or stored battle stats**. Consumers must not interpret their absence as measured full health. Pokémon Line prepares boxed sets at 100% HP with no major status for hypothetical calculations and derives stats from the set. Persistent run death markers are application metadata, not memory fields; they survive the PC healing a fainted Pokémon.

Failed scans export an explicit unavailable record:

```json
{
  "status": "unavailable",
  "reason": "PC storage relocated during read"
}
```

Unavailable data contains no authoritative box array. Keep previously received boxes only for the same identified game; do not delete them or infer releases/deaths. A subsequent **complete** empty scan is authoritative. Older producers may omit `storage` entirely. `capabilities.pc: true` means the reader supports PC decoding, not that this particular scan succeeded.

## Matched-ROM evidence

| Property                | Value                                     |
| ----------------------- | ----------------------------------------- |
| Dynamic storage pointer | `0x03005DA4`                              |
| Storage length          | `0x83D0` bytes                            |
| Current box             | Offset `0`, zero-based in memory          |
| Boxed records           | Offset `4`, 14 × 30 × 80 bytes            |
| Box names               | Offset `0x8344`, 9 bytes each             |
| Wallpapers              | Offset `0x83C2`, 14 bytes                 |
| Species growth rate     | Species-table offset `21`                 |
| Experience tables       | `0x083B7040`, six rows of 101 u32 entries |

Pointer initialization is visible at `0x080004F8` and `0x08094AA6`; relocation at `0x08094B10`. The box accessor at `0x080F0448` verifies 14 boxes, 30 slots, 80-byte records and offset 4. Name/wallpaper accessors at `0x080F07F0`/`0x080F0818` verify their offsets. The level helper at `0x080851D0` uses growth-rate offset 21 and a 404-byte experience row. The custom boxed getter at `0x08086230` confirms the secure egg bit at bit 31; this build's IVs begin at bit 1, unlike generic Emerald assumptions.

The shared decoder checks encryption/permutation/checksum, species and ability bounds, occupancy/egg agreement, growth thresholds, duplicate owned identities, and pointer/current-box stability. Invalid PC data remains separate from usable party/battle data. The first unconfirmed save-identity sample may legitimately make PC coverage unavailable.

Structural research references: [pokeemerald storage layout](https://github.com/pret/pokeemerald/blob/master/include/pokemon_storage_system.h), [Pokémon structures](https://github.com/pret/pokeemerald/blob/master/include/pokemon.h), and [save sections](https://github.com/pret/pokeemerald/blob/master/src/save.c). The matched ROM, not those generic addresses, supplies this profile's facts; no executable game code is distributed.

## Verification

Synthetic reader tests cover physical positions, all growth groups, eggs, corrupt/empty records, relocation and battle continuity. Bridge/import tests cover invalid fields, complete empty boxes and same-game retention. A read-only check against an actual local save successfully decoded all 420 slots, including six occupied records, from two valid save banks. Private records are not fixtures or repository assets. Reloading the updated reader and comparing live emulator box names/positions remains a separate user check.

In the website, open Run overview for the explicitly linked Savefile. Browse boxes and click a Pokémon for details. Hover does not select it. Each occupied slot shows its name, ability, six individually labeled IV numbers (HP, Atk, Def, SpA, SpD, Spe) and a separate total / 186, and a nature modifier. The compact IV grid has no backgrounds or borders; numbers range from red at 0 to green at 31 with a brightness suited to the dark interface; selected living sprites alternate between two positions 3px apart (reduced motion uses a static selection). Known deaths use a grayscale sprite and skull. **Mark dead / Mark alive** corrects run metadata. Observed zero-HP owned party members are marked dead under nuzlocke rules; disappearance from the roster alone is never considered a death. **Import current team** explicitly copies the latest team and complete PC roster into the independent calculator. Click a boxed Pokémon there, then **Use this Pokémon**, to change only that calculator's working team.
