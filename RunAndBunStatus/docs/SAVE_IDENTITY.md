# Persistent game identification

Pokemon Line automatically selects the unique Savefile linked to the current Lua trainer-header identity. An unfamiliar game creates a separate named Savefile; an ambiguous duplicate waits for manual correction. Existing runs are never overwritten by an unfamiliar game. Website-created Savefiles stay empty until explicitly linked. **Run overview -> Change Savefile** corrects the destination with confirmation for conflicting associations. Browsing another Savefile never redirects updates. Paused syncing stays paused.

The exporter reads memory only. It does not write a marker into a ROM/save, edit trainer data, inspect the save filename or infer ownership from Pokémon OT IDs. It returns null before a loaded party and valid save header are available, on invalid pointers/headers, and for the first sample after identity changes. Two consecutive coherent samples establish the identifier; unavailable data never reuse a cached old identifier.

## JSON

The optional producer `saveIdentity` field appears on party snapshots. Older producers remain usable with a session-only manual connection.

```json
{
  "saveIdentity": {
    "version": 1,
    "key": "rnb:v1:runbun-68ec5b0c:1234abcd:1:bebfbccfc1ffffff",
    "profile": "runbun-68ec5b0c",
    "trainerId": 305441741,
    "gender": 1,
    "nameBytes": "bebfbccfc1ffffff",
    "playerName": "DEBUG"
  }
}
```

This example is invented. The key combines profile, full unsigned 32-bit trainer ID, stored gender and eight canonical game-encoded name bytes. Bytes after the terminator become `ff`. `playerName` is a display label. Bridge and calculator validators reject inconsistent keys, malformed fields and profile mismatches. `capabilities.saveIdentity=true` indicates reader support; the field may still be null.

Save copies and save-state rollback retain the same identity. Independently restarted games can theoretically generate identical trainer identities; this is a trainer-header identifier, not a guaranteed unique file UUID. Separate branches/copies must be deliberately moved to the intended website Savefile. Editing trainer name/ID or switching ROM profiles changes the identity. Missing run events and rollback history are not inferred.

## Linking and pausing

- **Connect Savefile / Change Savefile** binds the identifier and imports the latest team snapshot into the chosen run.
- A conflicting connection requires checking **Move or replace the existing game connection**. Moving removes the old association while keeping its team snapshot, saved battles and history.
- Imported projects retain identities. Duplicate identities are ambiguous and never automatically selected; explicitly reassign a destination to resolve them.
- **Stop Savefile updates** persistently pauses matching. Reconnecting/reloading preserves this choice. Explicit destination selection resumes it.
- An old producer supports session-only manual linking. Reload the same main `RunAndBunLive.lua`; no extra script is needed.

Matching scopes team/PC snapshots, the owned roster, encounters, fight recordings and run history. Rollbacks do not reconstruct missing events. Delete a website Savefile from Run overview with confirmation; saved lines/recordings remain unassigned and no emulator save is deleted.

## Supported ROM evidence

For profile `runbun-68ec5b0c`:

| Value            | Location                                 |
| ---------------- | ---------------------------------------- |
| `gSaveBlock2Ptr` | u32 pointer at `0x03005DA0`              |
| Player name      | SaveBlock2 bytes `0..7`                  |
| Gender           | SaveBlock2 byte `8`                      |
| Full trainer ID  | SaveBlock2 bytes `10..13`, little endian |

Matched-ROM inspection: `0x080090A0` dereferences this pointer and reads gender at offset eight. Trainer-ID initialization at `0x080A2318..0x080A2320` passes pointer plus ten to the ID writer, matching [Emerald initialization](https://github.com/pret/pokeemerald/blob/master/src/new_game.c) and [save structures](https://github.com/pret/pokeemerald/blob/master/include/global.h). These addresses were located in the fingerprinted ROM.

mGBA bus `read32` rotates unaligned words. The trainer ID starts at offset ten, so the reader assembles four `read8` values. Live comparison against a debug save header caught this; a rotating-bus regression preserves the fix. No ROM/save bytes are included in fixtures.

Synthetic tests cover invalid headers, relocation, restart stability, identity changes, unaligned reads and exporter session rotation. Browser tests cover linking, reload with a changed exporter session, unfamiliar games, destination isolation, persistent pause and conflict guards. Final live-header comparison is recorded in PROGRESS.md.
