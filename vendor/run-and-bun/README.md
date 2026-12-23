# Run & Bun calculator source

Copied runtime source from [SylmarDev/syl-rnb-calc](https://github.com/SylmarDev/syl-rnb-calc), commit `f0fa1ce93cdb15ad4fb8563b69e6a5001ee660c1`. Original MIT copyright/license retained in LICENSE. This is a normal tracked directory, not a Git submodule. Only calculator runtime TypeScript and its data/mechanics modules are included; upstream website, tooling and test suite are excluded.

Local compatibility fixes: ai.ts uses direct module imports; index.ts guards the legacy exports shim and exports TypeScript types correctly; desc.ts sums tuple damage bounds before recoil comparisons. The AI algorithm is otherwise unchanged except for the local adaptations listed below. Update deliberately against an upstream commit and run the full regression/build checks. See ../../THIRD_PARTY_NOTICES.md.

Local adaptation (2026-10-01): toxic residual estimates round max HP /16 before multiplying and cap the multiplier at15, matching the fingerprinted Run & Bun ROM. Original upstream credits/license retained.

Local AI adaptation (2026-10-01): optional `knownFailure:<move>` inputs apply the existing bad-move score to verified duplicate effects before move-specific incentives. The adapter supplies known live/calculator conditions; legal move selection remains intact. Toxic Spikes application field is mapped to the upstream `tspikes` field. Other upstream model gaps remain documented.

Two AI-only upstream changes were imported from commit [`0b800cf85c141ba4c132f7766258caccea29d307`](https://github.com/SylmarDev/syl-rnb-calc/commit/0b800cf85c141ba4c132f7766258caccea29d307): Zap Cannon joins the paralysis scoring group, and its group's invalid-paralysis penalty changes from −40 to −20. The rest of the runtime remains at the original pin with the local adaptations listed above. This is model compatibility, not proof of exact ROM AI parity.

Local R&B adaptation (2026-12-14): Gale Wings raises the priority of Flying moves at any HP (gen789.ts), as Run & Bun's Mechanic Changes document says.

Local adaptation (2026-12-14): gen789.ts takes the action order from `overrides.turnOrder` ('first' / 'last') when the caller knows it (planned turns), instead of guessing it from the Speed stats; Payback, Bolt Beak, Fishious Rend and Analytic use it.

Local adaptation (2026-12-14): Struggle is typeless (gen789.ts gives it the '???' type and skips Wonder Guard for it), as in Gen 5+ and pokeemerald-expansion, so it hits Ghost types and Shedinja without STAB.

Local AI adaptation (2026-12-23), checked against Run & Bun's AI Document (1.07): a terrain move is useless only when its own terrain is up; the paralysis incentive counts a move that can flinch; the poison bonus counts Venoshock and Merciless (the ability was read from the wrong object); Cosmic Power / Stockpile read Sp. Def as `spd` and Shell Smash reads Sp. Atk as `spa`; Tail Glow, Nasty Plot and Work Up get the 3HKO bonus and the +2 Sp. Atk penalty the document lists; Rest reads Shed Skin / Early Bird / Hydration from the AI's ability; sun recovery counts 67%; and the AI picks its highest score even when every score is negative.

Local AI adaptation (2026-12-23): a damaging move that can't hurt the target (type or ability immunity; not Counter, Mirror Coat, Metal Burst, Bide or the one-hit KO moves, whose damage the model doesn't know) scores −20 as a useless move, so the hard-switch check ("only ineffective moves") can see it.

Local adaptation (2026-12-23): Triple Axel / Triple Kick keep a hit count passed in `hits` (1–3; each hit checks accuracy and the move stops at the first miss), and Triple Kick's 3-hit total uses 20 per hit (10 + 20 + 30), not 30 (move.ts, gen789.ts).

Local note (2026-12-23): moves the AI aims at its own partner in doubles (Fling, Role Play, the Weakness Policy priority plans) are scored outside the model, in src/aiDoubles.ts `partnerScore`; only a comment in ai.ts changed.
