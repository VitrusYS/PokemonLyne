# Pokemon Lyne

A private, locally hosted Run & Bun companion. Requires Node.js 22 or newer.

```powershell
npm ci
npm run dev
```

Open http://127.0.0.1:5174. For the production build, run `npm run build` and `npm start`.

Runs are organised in **profiles** (for example Streaming, Private and Testing). Each profile keeps numbered attempts: a new game, a full-team wipe, a confirmed reset or **End run** finishes the current attempt. A wiped or ended attempt is frozen until you continue it or start the next one. Manage profiles, attempts and backups under **Profiles**.

The overview starts with a new run. Add Pokémon in **Team & Box** or use the live feed. Profiles, attempts and planned battle states are saved in this browser (IndexedDB). Keep the same address and port to reopen them, and use **Profiles → Export backup** to move them to another browser or computer. Data from the earlier single-run version is copied into the profile “Main” on first start.

## Live feed

Open `RunAndBunStatus/RunAndBunLive.lua` in mGBA, run `npm run live:bridge` from the project folder, then select **Live → Connect bridge** in Lyne. The bundled reader writes a local snapshot to `RunAndBunStatus/live-state.json`. See [reader setup](./RunAndBunStatus/README.md) for configuration.

## Verification

```powershell
npm test
npm run build
```

The site and live feed run on localhost. Pokémon and trainer sprites use the PokéAPI and Pokémon Showdown sprite collections, with name initials when a Pokémon image is unavailable. Source attribution is also available in the Credits page.
