return function(root)
  local function load(name)return assert(loadfile(root..name))() end
  local config={outputFile='live-state.json',updateFrames=15,enableCaptures=false}
  local cfg=io.open(root..'config.lua','rb')
  if cfg then cfg:close();local overrides=load('config.lua');assert(type(overrides)=='table','config.lua must return a table');for k,v in pairs(overrides)do config[k]=v end end
  assert(type(config.updateFrames)=='number' and config.updateFrames%1==0 and config.updateFrames>=1 and config.updateFrames<=3600,'updateFrames must be an integer from 1 to 3600')
  assert(type(config.outputFile)=='string' and not config.outputFile:find('%z'),'Invalid outputFile')
  assert(config.outputFile~='','outputFile must not be empty')
  assert(type(config.enableCaptures)=='boolean','enableCaptures must be true or false')
  local output=config.outputFile
  if not output:match('^[/\\]') and not output:match('^%a:[/\\]') then output=root..output end
  local json=load('lua/json.lua');local profile=load('lua/profile.lua');local createReader=load('lua/reader.lua')
  if RUNANDBUN_EXPORTER then RUNANDBUN_EXPORTER.stop() end
  if runAndBunFileCallback then callbacks:remove(runAndBunFileCallback);runAndBunFileCallback=nil end
  local ids={};local api={};RUNANDBUN_EXPORTER=api
  local sessionCount=0
  local function sessionId()
    sessionCount=sessionCount+1
    return tostring(os.time())..'-'..tostring(api):gsub('table: ','')..'-'..sessionCount
  end
  local reader,verified,sequence,ticks,lastError,session=nil,false,0,0,nil,nil
  local lastIdentity=nil
  local observations=json.array();local lastProbe=nil;local lastFrame=nil
  local function newSession()
    reader=emu and createReader(emu,profile,json) or nil;verified=false;sequence=0;ticks=0;lastIdentity=nil
    session=sessionId()
    observations=json.array();lastProbe=nil;lastFrame=nil
  end
  local function publish(path,value)
    local f,err=io.open(path..'.tmp','wb');assert(f,err)
    local ok,writeError=f:write(json.encode(value));local closed,closeError=f:close();assert(ok and closed,writeError or closeError)
    local moved=os.rename(path..'.tmp',path)
    if not moved then os.remove(path);local success,message=os.rename(path..'.tmp',path);assert(success,message) end
  end
  function api.snapshot(skipStorage)
    assert(reader,'No game loaded')
    if not verified then reader.verify();verified=true end
    return reader.snapshot(skipStorage)
  end
  -- Explicit console-only diagnostic; ordinary export never includes raw memory.
  function api.captureBattleMemory(label)
    assert(label==nil or (type(label)=='string' and #label>=1 and #label<=32 and label:match('^[a-zA-Z0-9_-]+$')),'Capture label must be 1–32 letters, digits, underscores or hyphens')
    local state=api.snapshot()
    assert(state.battle and state.battle.inBattle,'Capture while in a battle')
    local bytes=emu:readRange(0x02023000,0x1000)
    local hex=bytes:gsub('.',function(c)return string.format('%02x',c:byte())end)
    local iwramHex=emu:readRange(0x03000000,0x8000):gsub('.',function(c)return string.format('%02x',c:byte())end)
    local path=root..'memory-capture'..(label and '-'..label or '')..'.json'
    publish(path,{kind='battle-globals-capture',base=0x02023000,hex=hex,iwramBase=0x03000000,iwramHex=iwramHex,label=label,state=state})
    console:log('Battle memory saved: '..path)
  end
  function api.update(skipStorage)
    sequence=sequence+1
    local ok,state=pcall(api.snapshot,skipStorage)
    if not ok then state={schemaVersion=1,kind='error',profile=profile.id,error={code='READ_FAILED',message=tostring(state)},message=tostring(state)} end
    if ok and type(state.saveIdentity)=='table' and state.saveIdentity.key then
      if lastIdentity and lastIdentity~=state.saveIdentity.key then session=sessionId();sequence=1;observations=json.array();lastProbe=nil end
      lastIdentity=state.saveIdentity.key
    end
    state.sessionId=session;state.sequence=sequence;state.capturedAt=os.time()
    if ok then
      local b=state.battle
      local ready=b.phase=='active' and (b.readiness=='action' or b.readiness=='moves')
      local ending=b.phase=='outside' and b.endedBattle
      if ready or ending then
        local key=ending and 'outside' or reader.probe()
        if key then
          local item={};for k,v in pairs(state)do if k~='storage' then item[k]=v end end
          item.storage={status='unavailable',reason='Historical battle observation'}
          -- Refine the same decision, retain each distinct turn/active pair independently.
          if lastProbe==key and #observations>0 then observations[#observations]=item
          else observations[#observations+1]=item end
          while #observations>32 do table.remove(observations,1) end
          lastProbe=key
        end
      end
      if b.phase=='outside' then lastProbe='outside' end
    end
    state.observations=observations
    publish(output,state)
    if config.enableCaptures then
      local request=io.open(root..'capture.request','rb')
      if request then
        request:close()
        local function hex(a,n)return (emu:readRange(a,n):gsub('.',function(c)return string.format('%02x',c:byte())end)) end
        publish(root..'memory-capture.json',{schemaVersion=1,kind='capture',state=state,ewramBase=0x02000000,ewramHex=hex(0x02000000,0x40000),iwramBase=0x03000000,iwramHex=hex(0x03000000,0x8000)})
        os.remove(root..'capture.request')
      end
    end
  end
  function api.stop()for _,id in ipairs(ids)do callbacks:remove(id)end;ids={} end
  local function safeUpdate(skipStorage)
    local ok,err=pcall(api.update,skipStorage)
    if not ok and tostring(err)~=lastError then lastError=tostring(err);console:error(lastError) elseif ok then lastError=nil end
  end
  newSession()
  ids[#ids+1]=callbacks:add('frame',function()
    ticks=ticks+1
    local frame=emu and emu:currentFrame()
    if frame and lastFrame and frame<lastFrame then newSession();lastFrame=frame;safeUpdate();return end
    lastFrame=frame
    local ok,key=pcall(function()return verified and reader and reader.probe()end)
    if ticks%config.updateFrames==0 then safeUpdate()
    elseif ok and key and key~=lastProbe then safeUpdate(true) end
  end)
  ids[#ids+1]=callbacks:add('start',function()newSession();safeUpdate()end)
  ids[#ids+1]=callbacks:add('reset',function()newSession();safeUpdate()end)
  safeUpdate();console:log('Run & Bun exporter: '..output)
end
