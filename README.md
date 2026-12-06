# Pokemon Lyne

A private, locally hosted Run & Bun companion. Requires Node.js 22 or newer.

```powershell
npm ci
npm run dev
```

Open http://127.0.0.1:5174. For the production build, run `npm run build` and `npm start`.

The overview starts with a new run. Add Pokémon in **Team & Box** or use the live feed. Run entries and planned battle states are saved in this browser under the V2 origin. Keep the same address and port to reopen them.

## Live feed

Open `RunAndBunStatus/RunAndBunLive.lua` in mGBA, run `npm run live:bridge` from the project folder, then select **Live → Connect bridge** in Lyne. The bundled reader writes a local snapshot to `RunAndBunStatus/live-state.json`. See [reader setup](./RunAndBunStatus/README.md) for configuration.

## Verification

```powershell
npm test
npm run build
```

The site and live feed run on localhost. Pokémon and trainer sprites use the PokéAPI and Pokémon Showdown sprite collections, with name initials when a Pokémon image is unavailable. Source attribution is also available in the Credits page.
