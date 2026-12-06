# Testing Run & Bun State

Run all commands from the repository root. Steps 1–4 work with mGBA and the game closed. Step 5 is the manual live-game checklist. Tests do not attach to other processes or read another application's live memory.

Commands below use PowerShell on Windows. Substitute your checkout path when necessary. You do not need an administrator terminal.

## 1. Check prerequisites

```powershell
Set-Location 'D:\ProgrammingWorkspaces\PokemonLine\RunAndBunStatus'
node --version
python --version
```

Use Node.js 22 or newer and Python 3.12 or 3.13. If `python` opens the Microsoft Store or is not found, install Python or use the Python launcher (`py -3`) in its place. Close and reopen the terminal after installing runtimes.

Create a local Python environment and install only the test dependencies:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
```

No activation command or PowerShell execution-policy change is needed. Installation requires internet access; the automated tests themselves run offline. Lupa runs Lua 5.4; jsonschema validates producer output. The bridge has no npm dependencies, so `npm install` is unnecessary.

For macOS/Linux, use `python3 -m venv .venv` and `.venv/bin/python` for the Python commands. The example Windows viewer is not portable.

## 2. Run automated tests

```powershell
node --test tests/bridge.test.mjs
.\.venv\Scripts\python.exe tests/test_reader.py
```

Expected result:

- Node: two test groups pass, with zero failures.
- Python: eight tests pass and the final line is `OK`.
- Each command exits with code 0. Inspect `$LASTEXITCODE` immediately after a command if needed.

`npm.cmd test` is an alternative for Node tests. Using `node` directly avoids Windows configurations that block the `npm.ps1` wrapper.

| Suite              | What is checked                                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Lua reader         | All 24 encrypted block permutations, checksum rejection, names, live HP/PP/item overrides, battle transitions and battle-end clearing       |
| Lua runtime/format | ROM CRC rejection, JSON encoding, JSON Schema, callback reload and reset behavior                                                           |
| Node bridge        | Record validation, HTTP snapshot and SSE delivery, missing/stale/invalid input, restart, origins, host restrictions and unsupported methods |

The Node suite briefly starts a local server on a randomly assigned port and removes its temporary test directory afterward. It does not touch your root `live-state.json`. The Lua suite creates synthetic memory in-process and temporary output files. Passing these tests does not prove live-game compatibility.

## 3. Check the API without a game

This uses a dedicated test file, preserving any real exporter output.

In terminal A:

```powershell
New-Item -ItemType Directory -Path .test-output -Force | Out-Null
Copy-Item -LiteralPath examples/state.json -Destination .test-output/state.json -Force
node bridge/server.mjs --file .test-output/state.json
```

Leave terminal A open. In terminal B, switch to the same project directory:

```powershell
Invoke-RestMethod http://127.0.0.1:55641/health
$reply = Invoke-RestMethod http://127.0.0.1:55641/v1/state
$reply.connection
$reply.snapshot.battle.battlers | Select-Object side,speciesName,hp,maxHP,heldItem
```

Expected: bridge health `ok` is true, and two synthetic battlers are present. `connection` will become `stale` after three seconds because there is no running producer. That is expected.

To test push delivery, run in terminal B:

```powershell
node examples/subscribe.mjs
```

In terminal C, switch to the same directory and simulate an update:

```powershell
$fixture = Get-Content -LiteralPath examples/state.json -Raw | ConvertFrom-Json
$fixture.sequence = 2
$fixture.battle.battlers[0].hp = 10
$fixture.capturedAt = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$json = $fixture | ConvertTo-Json -Depth 20
$path = Join-Path (Get-Location) '.test-output/state.json'
[IO.File]::WriteAllText($path, $json, [Text.UTF8Encoding]::new($false))
```

Expected: the subscriber prints sequence 2 and player HP `10/40`, then reports `stale` after publication stops. These numbers are invented test data. Use UTF-8 without a BOM, as above; Windows PowerShell's default output encoding can otherwise produce invalid JSON input for the bridge.

Stop the subscriber and server with Ctrl+C in their respective terminals before moving on. If port 55641 is already occupied, stop your earlier bridge or start the test server with `--port 55642` and adjust the URLs. The supplied subscriber uses 55641.

## 4. Render the example window without mGBA

```powershell
New-Item -ItemType Directory -Path .test-output -Force | Out-Null
powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File BattleApp.ps1 -PreviewInput examples/state.json -PreviewOutput .test-output/preview.png
Start-Process .test-output/preview.png
```

Expected: a two-sided Chimchar/Ekans battle preview. Both active cards and their team tiles should show `25/40` HP. The test fixture deliberately gives both Pokémon invented attributes; it is not a legal battle team. Check for readable punctuation, visible stat stages and no clipping at the saved image size.

The preview uses existing cached sprites but does not start the download worker. Placeholders are expected in a fresh clone. It writes an image and exits, without leaving the viewer running.

## 5. Verify the exporter in mGBA

Now open mGBA and your ROM. To compare its SHA256 first:

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath 'C:\path\to\your-game.gba'
```

The supported fingerprint is listed in the README. Do not change the profile's checksum just to bypass a mismatch.

Load `RunAndBunLive.lua` in **Tools → Scripting**, keep the game unpaused, then start the real bridge from the project root:

```powershell
node bridge/server.mjs
```

Open another terminal for inspection:

```powershell
$reply = Invoke-RestMethod http://127.0.0.1:55641/v1/state
$reply.connection
$reply.error
$reply.snapshot.battle
```

Refresh that command after each check. A successful connection reports `live`; a ROM/reader error appears in `$reply.error`. You can also run `Start Companion.cmd` to inspect the battle visually. The viewer connects directly to the default feed file and does not require the API server.

| Check                       | Expected result                                                                               |
| --------------------------- | --------------------------------------------------------------------------------------------- |
| Outside battle              | Player party matches the game; phase `outside`; no enemy roster or active records             |
| Enter battle                | Phase becomes `active` after initialization; correct Pokémon on both sides                    |
| HP change                   | Active HP and the viewer's active team tile match the game                                    |
| Use a move                  | Corresponding active PP decreases                                                             |
| Stat stage change           | Correct signed boost, such as Intimidate giving `atk: -1`                                     |
| Consume a held item         | Active `heldItem` becomes `0`, `itemName` becomes empty; no old item retained by the consumer |
| Gain/cure status            | Active `statusName` updates, including returning to an empty string when cured                |
| Switch Pokémon              | Correct party slot and ID follow the active Pokémon; no duplicated previous battler           |
| Battle ends                 | Enemy/active arrays clear rather than displaying retained battle RAM                          |
| Pause/resume                | API becomes stale after about three seconds; returns live after resuming                      |
| Reload Lua script           | Exporting continues with a new session; no duplicate callbacks/errors                         |
| Reset/load state            | Reader recovers; consumer accepts changed session/frame/roster instead of freezing            |
| Double battle, if available | Four unique battler IDs/positions with correct sides/slots; record any disagreement           |

Party memory can lag behind active battle memory. Compare the game against `battle.battlers`, not only `party`, for HP, PP and held items. `active` means structurally readable records, not that the game is waiting for a move. Mark checks that you cannot reproduce as untested rather than passed.

## 6. Check sprites and saved snapshots

- With Node and internet available, a newly encountered supported species should receive a sprite in the example viewer.
- Confirm its PNG and source metadata appear in `assets/pokemon/`.
- Reopen the viewer offline: previously cached sprites should still display.
- Use **Save snapshot** and confirm a new JSON file appears in `captures/` and parses with `Get-Content -Raw <file> | ConvertFrom-Json`.
- An unsupported form can remain a placeholder without blocking game data. Record the species name when reporting a mapping issue.

## 7. Inspect the public file set

```powershell
git status --short --untracked-files=all
git ls-files --cached --others --exclude-standard
git check-ignore live-state.json memory-capture.json config.lua assets/pokemon/example.png captures/example.json .local-backup/example .test-output/preview.png
```

The publishable list should contain source, docs, schema, examples and tests. It should not include ROMs, saves, live snapshots, private captures, cached artwork, virtual environments or local backups. The synthetic `examples/state.json` is intentionally public. These commands do not stage, commit or push files.

If this checkout reports **dubious ownership** after being created by Codex's sandbox account, use a per-command exception for this known checkout:

```powershell
git -c safe.directory=D:/ProgrammingWorkspaces/RunAndBunStatus status --short --untracked-files=all
```

Add the same `-c` argument to the other Git inspection commands if needed. This does not change global Git settings.

## Troubleshooting and reporting

| Symptom                        | Check                                                                                         |
| ------------------------------ | --------------------------------------------------------------------------------------------- |
| `lupa` or `jsonschema` missing | Use `.venv\Scripts\python.exe` and install requirements into that environment                 |
| Bridge says `waiting`          | Lua is loaded, game is running, and bridge `--file` matches exporter output                   |
| Bridge says `stale`            | Emulator is paused/closed, or publication has stopped                                         |
| `READ_FAILED`                  | Read the error message; verify ROM fingerprint and inspect the mGBA scripting console         |
| `INVALID_FEED`                 | Inspect JSON syntax, encoding and `schemaVersion`; an old prototype file is not v1            |
| `EADDRINUSE`                   | Another server is using the port; stop it or choose another port                              |
| Browser gets 403               | Start the bridge with the browser app's exact `--origin`; localhost and 127.0.0.1 differ      |
| Text works but sprites do not  | Node is installed, internet is available for first download, and the form has a PokeAPI entry |
| Codex helper/sandbox error     | This occurs before a test launches; try the commands in your own normal terminal              |

For a failure report, include the command and complete error output, Node/Python/mGBA versions, ROM fingerprint (not the ROM), and which manual check failed. A sanitized JSON excerpt is useful. Do not post a raw RAM dump or personal save publicly.
