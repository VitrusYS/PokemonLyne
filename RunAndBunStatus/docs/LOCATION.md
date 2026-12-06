# Current map and encounter area

The existing single Lua entry exports optional root `location` and advertises `capabilities.location: true`:

```json
{
  "location": {
    "mapGroup": 0,
    "mapNumber": 16,
    "areaId": 16,
    "areaName": "Route 101"
  }
}
```

`mapGroup` and `mapNumber` identify the physical map. `areaId` is its region-map section, shared by maps such as cave floors. `areaName` is decoded from the matching ROM's section labels. Consumers should scope numeric area IDs to the ROM profile and the linked run. These numbers are not Route Guide IDs. Do not infer encounter method, access prerequisites or collected items from them.

`location: null` means unavailable or changing. Older producers may omit it. Neither absence means the previous area is still current. Blank/unterminated names, invalid pointers/indices, mismatched current headers and changing save/map reads produce null. Persistent save identity must first settle, then the reader requires two coherent location samples. Reader reload, frame rollback, invalid reads and save changes clear location confirmation. There is no cached fallback.

## Matched-ROM evidence

Static investigation on 2026-10-23 matched SHA-256 `68ec5b0c02e6def8da8dc2b1857b269505418803d44cc2b816fb7471587bf89d`. The runtime independently enforces the supported profile's ROM CRC32 before reading. No generic Emerald offsets are used as evidence.

REA and Capstone were unavailable. The facts below were established through ordinary read-only Python inspection of the matched binary's Thumb instructions and pointer tables; they are not REA evidence or observed emulator execution.

| Fact                                                        | Matched evidence                                                                                                                                                                                              |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SaveBlock1 pointer `0x03005D9C`; group `+4`, number `+5`    | `0x080A3C68..0x080A3C86` loads the two signed bytes, calls the map lookup, and returns header byte `+20`.                                                                                                     |
| Map-group table `0x08552AB4`                                | Lookup `0x080A2AA0..0x080A2AB2` indexes the group pointer, then its map pointer. There are 34 contiguous groups and 519 valid aligned headers. Profile `mapCounts` records each group's bounded table length. |
| Current header `0x020368DC`                                 | `0x080A2ADC..0x080A2B12` copies the resolved 28-byte ROM header into this RAM header. The reader checks agreement at region section byte `+20` and rereads the SaveBlock1 pointer/map bytes.                  |
| Region section range `0..212`                               | All 519 bounded headers fall in this range.                                                                                                                                                                   |
| Region name table `0x086A1960`, stride 8, text pointer `+4` | All 213 entries resolve to ROM strings; the next entry does not. Section 16 names Route 101; section 19 Route 104; section 55 Granite Cave.                                                                   |

The reader distributes factual offsets and numeric bounds, not ROM bytes, strings or save data. Labels are read from the user's loaded ROM. Unsupported builds must be investigated separately.

## Verification and limits

Synthetic Lua tests cover ordinary areas, cave floors sharing one section, pointer relocation/races, invalid indices/labels, current-header mismatch, unavailable memory, save changes, frame rollback and reader reload. Bridge tests cover older omitted/null fields and reject malformed location fields. JSON Schema covers the optional public shape; build-specific index bounds are enforced by the Lua reader.

**Live map transitions and the completeness of region sections as Run & Bun Nuzlocke encounter areas are not yet verified in the emulator.** The field reports the engine's section identity; it does not establish every custom encounter-rule exception. No emulator/game save edits are needed to validate it.
