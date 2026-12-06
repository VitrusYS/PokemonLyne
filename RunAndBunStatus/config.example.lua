-- Copy to config.lua. Local configuration is ignored by Git.
return {
  outputFile = 'live-state.json', -- relative to checkout, or absolute
  updateFrames = 15,            -- about four updates/sec at normal speed
  enableCaptures = false,       -- opt-in raw RAM diagnostics
}
