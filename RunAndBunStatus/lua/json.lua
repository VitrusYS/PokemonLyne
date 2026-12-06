-- Small deterministic JSON encoder with explicit empty arrays and null.
local M={null={}}
local arrayTag={}
function M.array(t) return setmetatable(t or {},arrayTag) end
local function quote(s)
  return '"'..s:gsub('[%z\1-\31\\"]',function(c)return string.format('\\u%04x',c:byte())end)..'"'
end
function M.encode(value)
  local seen={}
  local function encode(v)
    if v==nil or v==M.null then return 'null' end
    if type(v)=='string' then return quote(v) end
    if type(v)=='boolean' then return tostring(v) end
    if type(v)=='number' then assert(v==v and v~=math.huge and v~=-math.huge,'Non-finite number');return tostring(v) end
    assert(type(v)=='table','Unsupported JSON value')
    assert(not seen[v],'Circular JSON value');seen[v]=true
    local out={}
    if getmetatable(v)==arrayTag or #v>0 then
      for i=1,#v do out[i]=encode(v[i]) end
      seen[v]=nil;return '['..table.concat(out,',')..']'
    end
    local keys={}
    for k in pairs(v) do assert(type(k)=='string','Object key must be a string');keys[#keys+1]=k end
    table.sort(keys)
    for _,k in ipairs(keys) do out[#out+1]=quote(k)..':'..encode(v[k]) end
    seen[v]=nil;return '{'..table.concat(out,',')..'}'
  end
  return encode(value)
end
return M
