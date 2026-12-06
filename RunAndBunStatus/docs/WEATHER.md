# Automatic weather support

This decoding applies only to profile `runbun-68ec5b0c`. It does not assume vanilla Emerald memory layout.

| Weather | Temporary flag | Permanent flag | Remaining turns                      |
| ------- | -------------- | -------------- | ------------------------------------ |
| Rain    | `0x0001`       | `0x0004`       | Shared counter for temporary weather |
| Sun     | `0x0040`       | `0x0080`       | Shared counter for temporary weather |
| Sand    | `0x0010`       | `0x0020`       | Shared counter for temporary weather |
| Hail    | `0x0200`       | `0x0400`       | Shared counter for temporary weather |

The weather word is at `0x020237C8`. The shared byte counter is at `0x02023954` (`0x020237CC + 0x188`). The matched ROM's weather setter at `0x08046790` uses the ordinary weather table at `0x083AE486`; its timed branch writes 5 or 8 to this counter. End-turn handlers at `0x08042E54` (rain), `0x08042EF0` (sand), `0x08042F74` (sun) and `0x08042FE8` (hail) bypass decrementing when the corresponding permanent flag is set. Otherwise they decrement the same byte and clear the temporary flag on expiry.

Only a single recognized weather family is decoded. Mixed families, extreme weather and unrecognized bits stay unknown. Both temporary and permanent flags within a recognized family are accepted; permanence takes precedence and the counter is omitted. No ROM bytes or captured player data are included here.

Rain was checked against two consecutive in-game captures (4 then 3 remaining). The user also confirmed Hail appears correctly in the calculator. Sun and Sand have ROM-handler analysis and synthetic memory regression coverage, but still need encounter confirmation; this does not establish every weather duration/interaction.

To verify another weather, reload `RunAndBunLive.lua`, leave mGBA at move selection with that weather active, and run `RUNANDBUN_EXPORTER.captureBattleMemory()`. Record the weather and whether a move or ability caused it. Repeat after one completed turn. The dashboard should show the weather and a countdown for temporary effects; permanent effects should have no invented countdown. These local capture files are ignored by Git.

Snow and extreme weather remain available as manual calculator settings, but are not automatically decoded by this profile.
