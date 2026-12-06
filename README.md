# Pokemon Lyne

A private, locally hosted Run & Bun companion. Requires Node.js 22 or newer.

```powershell
npm ci
npm run dev
```

Open http://127.0.0.1:5174. For the production build, run `npm run build` and `npm start`.

Runs are organised in **profiles** (for example Streaming, Private and Testing). Each profile keeps numbered attempts: a new game, a full-team wipe, a confirmed reset or **End run** finishes the current attempt. A wiped or ended attempt is frozen until you continue it or start the next one. Manage profiles, attempts and backups under **Profiles**.

The overview starts with a new run. Add Pokémon in **Team & Box** or use the live feed. Profiles, attempts and planned battle states are saved in this browser (IndexedDB). Keep the same address and port to reopen them, and use **Profiles → Export backup** to move them to another browser or computer. Data from the earlier single-run version is copied into the profile “Main” on first start.

## Line planner

The **Line planner** is a canvas for fight plans ("lynes"). **New start node** lists trainers in the order you meet them; each lyne keeps its own team, so two plans against the same trainer can use different Pokémon (**Use game team** copies your current team). **Plan first turn** / **Next turn** open the calculator for that state, and planned turns appear as cards with both Pokémon, HP, items and who moves first. Notes, text and pictures can be placed on the canvas; pictures are saved in a folder you choose (Chrome or Edge). **Export** copies one lyne as text, **Export all** saves the profile's library as a file, and **Import** reads either. Lynes belong to the profile; the plans for the current attempt also show up under the fight on the Live page.

## Live feed

`npm run dev` starts the site and the live bridge together. In mGBA, load the reader with the `dofile` line shown in the app (Live page, with a copy button). The connection dot in the top right pulses while the game is connected. The bundled reader writes a local snapshot to `RunAndBunStatus/live-state.json`. See [reader setup](./RunAndBunStatus/README.md) for configuration.

## Verification

```powershell
npm test
npm run build
```

The site and live feed run on localhost. Pokémon and trainer sprites use the PokéAPI and Pokémon Showdown sprite collections, with name initials when a Pokémon image is unavailable. Source attribution is also available in the Credits page.

## How this app is made

Pokémon Lyne is developed by its owner together with Claude Opus 5.5, an AI model by Anthropic. Claude writes much of the code and tests; the owner decides what gets built, reviews the changes and merges them.
