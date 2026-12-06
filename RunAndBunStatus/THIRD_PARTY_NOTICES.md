# Third-party references and assets

The MIT license covers this repository's implementation and documentation. It does not grant rights to Pokémon artwork, trademarks, game ROMs, Run & Bun, or external dependencies.

- **Pokémon / Run & Bun:** names are used to identify game data. No ROM or patch is distributed. Pokémon and associated artwork belong to their respective owners.
- **mGBA:** the exporter uses its public [scripting API](https://mgba.io/docs/scripting.html). mGBA is a separate application and is not bundled. Path-loading and checksum behavior were checked against its [0.10.5 source](https://github.com/mgba-emu/mgba/tree/0.10.5/src).
- **PokeAPI:** the optional example worker calls [PokeAPI](https://pokeapi.co/) for sprite URLs and downloads those images on demand. Metadata records the API source and image URL. Cached assets are excluded from this repository and are not relicensed under MIT. See the [PokeAPI sprites project](https://github.com/PokeAPI/sprites) for asset provenance.
- **Reference scripts:** a user-provided Run & Bun Smogon exporter (`runandbun.lua`) and Pokélink's `porygon.lua` informed the initial investigation. They are not bundled in the public file set. The current reader is an independent implementation using verified layout facts, ROM label tables, and factual species/form aliases. Their authors retain rights to their original scripts; the repository does not relicense them.
- **Development dependencies:** Lupa and jsonschema are installed separately for tests and retain their respective licenses. The runtime bridge uses only Node's standard library.

Local legacy files and private captures can remain in an existing development directory; `.gitignore` excludes them. Share the Git-tracked project files, not a raw ZIP of the whole working directory.
