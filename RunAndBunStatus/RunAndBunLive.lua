-- Load this file in mGBA. Optional RUNANDBUN_ROOT overrides script discovery.
local src=debug.getinfo(1,'S').source:gsub('^@','')
local root=RUNANDBUN_ROOT or src:match('^(.*[/\\])')
assert(root,'Cannot locate checkout; set RUNANDBUN_ROOT in the scripting console')
if root:sub(-1)~='/' and root:sub(-1)~='\\' then root=root..'/' end
assert(loadfile(root..'lua/runtime.lua'))()(root)
