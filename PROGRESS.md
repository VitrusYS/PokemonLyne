# V2 progress

## 2026-11-18

- Built the local React/Vite site from Run Overview through the timeline, route and trainer details, Team & Box, Live, calculator, line planner and Credits. The overlay drawer and global search navigate between them.
- The calculator uses two columns, keeps all stats visible, and puts searchable move selection, PP, power, type and category in each move row. Weather and field conditions are editable. Live and Calculator share the crit toggle and battle badges.
- Reused the previous mechanics, trainer/route data and read-only mGBA bridge. Run records and planned states use V2 browser storage. The live observation queue consumes buffered decisions and archives completed lines to the Line Planner.
- Verified three core tests and a production build. Chrome smoke-tested navigation, the eight move rows, editing, planning, reload, and 320px layout. An emulator-shaped SSE sample exercised the Live view, calculator handoff, and archived lines. A real mGBA session remains to be exercised.
- Follow up on timeline HM branches and route-segment availability, live encounter and win recording, per-Pokémon run stats, and alignment of planned branches under recorded nodes. The current range planner saves the selected endpoints. Add intermediate outcome distinctions where needed.
- The timeline opens centered on the next trainer. Full route shows start-to-finish progress and gym and League milestones. Returning restores the next trainer. Checked both views in Chrome at 1280, 1024, and 390 pixels.
