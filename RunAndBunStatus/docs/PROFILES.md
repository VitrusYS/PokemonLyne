# ROM profile

The shipped profile is identified by its ROM fingerprint, not an assumed Run & Bun release number. The exact release label has not been independently established.

| Property                  | Value                                                              |
| ------------------------- | ------------------------------------------------------------------ |
| Profile                   | `runbun-68ec5b0c`                                                  |
| CRC32                     | `0b5a9694`                                                         |
| SHA256                    | `68ec5b0c02e6def8da8dc2b1857b269505418803d44cc2b816fb7471587bf89d` |
| Target emulator           | mGBA 0.10.5, Lua scripting                                         |
| Player party / count      | `0x02023A98` / `0x02023A95`                                        |
| Opponent party            | `0x02023CF0`                                                       |
| Party record size         | 100 bytes                                                          |
| Active records / stride   | `0x020233FC` / 92 bytes                                            |
| Battler count             | `0x020233E4`                                                       |
| Party indices / positions | `0x020233E6` / `0x020233EE`                                        |
| In-battle flag            | `0x030026F9`, mask `0x02`                                          |

ROM label tables, species information and display aliases are specified in `lua/profile.lua`. These addresses are not generic Emerald offsets.

PC storage uses the dynamic pointer at `0x03005DA4`, length `0x83D0`, records at offset 4 (14 × 30 × 80 bytes), names at `0x8344` and wallpapers at `0x83C2`. Box levels use species growth-rate offset 21 and experience tables at `0x083B7040`. See [PC storage evidence and failure handling](PC_STORAGE.md).

## Active record layout

| Offset       | Value                                                             |
| ------------ | ----------------------------------------------------------------- |
| `0x00`       | Species, u16                                                      |
| `0x02..0x0A` | Attack, defense, speed, special attack, special defense, u16 each |
| `0x0C`       | Four move IDs, u16 each                                           |
| `0x19..0x1F` | Seven stat stages, u8, raw 6 = neutral                            |
| `0x20`       | Ability ID, u16                                                   |
| `0x22..0x24` | Three type slots, u8; 9 = none                                    |
| `0x25..0x28` | Four current PP values, u8                                        |
| `0x2A`       | Current HP, u16                                                   |
| `0x2C`       | Level, u8                                                         |
| `0x2E`       | Maximum HP, u16                                                   |
| `0x30`       | Held item, u16                                                    |
| `0x4C`       | Personality, u32                                                  |
| `0x50`       | Major status bitfield, u32                                        |
| `0x54`       | Volatile status2 bitfield, u32                                    |
| `0x58`       | OT ID, u32                                                        |

All multi-byte memory values are little-endian. Party index table values are zero-based u16; exported slots add one. Position-table parity supplies the side; battler array order is not treated as a permanent side mapping.

## Validation status

Current checkpoint (2026-10-07): user gameplay checks confirmed wild/trainer classification, trainer matching, live teams/boxes, Rain/Hail, Reflect/Light Screen/Aurora Veil, all four hazards, Tailwind, PP, sleep counters, confusion/Encore, Toxic, Disable/Taunt, Choice lock and basic first-turn/previous-move history. Automated decoder, importer and browser checks cover additional interactions and failure handling. Older dated notes below preserve initial investigation, not the current task list. Sun/Sand, unusual field interactions, doubles and some counter boundaries still need broader gameplay checks; this is not a claim of complete ROM accuracy.

A locally saved single-battle capture was replayed against the decoder: Chimchar versus Ekans, including abilities, types and Intimidate's attack drop. Offline mutations tested HP/PP changes, switching identity and battle-end clearing. Public tests use separately invented memory and contain no ROM/save bytes.

Fresh live validation is still needed after the modular refactor. In particular, check script startup/reload, battle transitions, item consumption and double battles in the actual emulator. The decoder's `active` phase is structural validation only.

## Supporting another build

Record the new ROM's SHA256 and CRC32, locate and verify each layout/table address, and add matching fixtures before changing the shipped fingerprint. Do not bypass the fingerprint check simply to make an unsupported build run. A checksum mismatch may mean a different release, patch or ROM; interpreting it with these offsets can produce believable but wrong Pokémon data.

The runtime currently selects one profile directly. Multiple-build support would require a checksum-to-profile registry plus separately tested layouts. ROMs themselves must not be included in contributions.

## Battle type: verified profile addition (2026-09-29)

- `gBattleTypeFlags`: u32 at `0x02023364`; trainer mask `0x08`.
- Ordinary allowed bits: `0x01` (double), `0x04` (controller/master), `0x08` (trainer). Any other set bit yields unknown for this release. The active-battle gate is checked independently; zero flags outside battle must never become a wild encounter.
- Evidence from the fingerprinted local ROM: the initialization path at `0x080CE93E` resolves the global and stores zero (or one for double); trainer setup at `0x080CFAC4..0x080CFAC8` resolves the same global and stores eight. Its alternate setup at `0x080CFAB2` supplies `0x8009`, deliberately left unknown by this conservative implementation.
- The user-labeled wild capture contains `0x00000004` at this address. Replaying its captured battle-memory neighborhood through the updated decoder yielded active/wild and the same Sneasel enemy as the original snapshot. Replay supplies the independently captured in-battle boolean for the IWRAM flag, which was outside the diagnostic's memory range.
- Structure/reference comparison: https://github.com/pret/pokeemerald/blob/master/src/battle_main.c and https://github.com/pret/pokeemerald/blob/master/src/battle_setup.c. Addresses come from the user's ROM, not generic Emerald offsets.
- Wild path has captured-game evidence. Trainer path has ROM inspection and synthetic tests, but still needs a fresh ordinary trainer battle smoke test. No ROM bytes or captured player data are committed to tests.

## Validation update (2026-09-29)

The user confirmed automatic wild/trainer identification and trainer roster recognition in normal play. Weather/screens remain unknown; a Rain Dance trainer battle is available for a later verification session. Use the same main Lua script for all ordinary operation.

See [persistent save identification](SAVE_IDENTITY.md) for the optional `saveIdentity` field and remembered, explicitly selected Pokémon Line destinations. Older producers remain compatible.
