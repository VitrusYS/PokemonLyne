-- Independent, read-only Run & Bun decoder. All build-specific addresses live
-- in profile.lua. This file does not load ROM files, write RAM or press keys.
return function(emu,p,json)
  local R={}
  local identityCandidate=nil;local identitySamples=0
  local locationCandidate=nil;local locationSamples=0
  local sleepHistory={}
  local decisions={};local decisionTurn=nil
  local lastBattle=nil;local endedBattle=nil
  local lastFrame=nil
  local function sameRoster(a,b)
    if #a~=#b then return false end
    for i,m in ipairs(a) do if m.id~=b[i].id or m.slot~=b[i].slot then return false end end
    return true
  end
  local permutations={
    {0,1,2,3},{0,1,3,2},{0,2,1,3},{0,3,1,2},{0,2,3,1},{0,3,2,1},
    {1,0,2,3},{1,0,3,2},{2,0,1,3},{3,0,1,2},{2,0,3,1},{3,0,2,1},
    {1,2,0,3},{1,3,0,2},{2,1,0,3},{3,1,0,2},{2,3,0,1},{3,2,0,1},
    {1,2,3,0},{1,3,2,0},{2,1,3,0},{3,1,2,0},{2,3,1,0},{3,2,1,0}}
  local natures={'Hardy','Lonely','Brave','Adamant','Naughty','Bold','Docile','Relaxed','Impish','Lax','Timid','Hasty','Serious','Jolly','Naive','Modest','Mild','Quiet','Bashful','Rash','Calm','Gentle','Sassy','Careful','Quirky'}
  local types={[0]='Normal','Fighting','Flying','Poison','Ground','Rock','Bug','Ghost','Steel','None','Fire','Water','Grass','Electric','Psychic','Ice','Dragon','Dark','Fairy'}
  local chars={[0]=' ',[0x1b]='é',[0x2d]='&',[0x2e]='+',[0x5b]='%',[0x5c]='(',[0x5d]=')',[0xab]='!',[0xac]='?',[0xad]='.',[0xae]='-',[0xb0]='…',[0xb3]="'",[0xb4]="'",[0xb5]='♂',[0xb6]='♀',[0xb8]=',',[0xba]='/',[0xf0]=':'}
  local function text(a,n)
    local out={}
    for i=0,n-1 do
      local c=emu:read8(a+i)
      if c==255 then break end
      if c>=187 and c<=212 then out[#out+1]=string.char(c-187+65)
      elseif c>=213 and c<=238 then out[#out+1]=string.char(c-213+97)
      elseif c>=161 and c<=170 then out[#out+1]=string.char(c-161+48)
      else out[#out+1]=chars[c] or '?' end
    end
    return table.concat(out)
  end
  local function name(id,base,stride,max,prefix)
    if id<0 or id>max then return prefix..' '..id end
    return text(base+id*stride,stride)
  end
  local function species(id)return p.speciesAliases[id] or name(id,p.speciesNames,p.speciesNameSize,p.maxSpecies,'Species') end
  local function ability(id)return name(id,p.abilityNames,p.abilityNameSize,p.maxAbility,'Ability') end
  local function item(id)return id==0 and '' or name(id,p.items,p.itemSize,p.maxItem,'Item') end
  local function move(id)return id==0 and '' or name(id,p.moveNames,p.moveNameSize,p.maxMove,'Move') end
  local function status(raw)
    if raw&7~=0 then return 'slp' elseif raw&128~=0 then return 'tox' elseif raw&8~=0 then return 'psn'
    elseif raw&16~=0 then return 'brn' elseif raw&32~=0 then return 'frz' elseif raw&64~=0 then return 'par' end
    return ''
  end
  local function attachNames(m)
    if m.species>0 and m.species<=p.maxSpecies then
      local info=p.speciesInfo+m.species*p.speciesInfoSize
      m.catchRate=emu:read8(info+p.catchRateOffset)
      m.isUltraBeast=(emu:read16(info+p.speciesFlagsOffset)&p.ultraBeastMask)~=0
    end
    m.speciesName=species(m.species);m.abilityName=ability(m.abilityId);m.itemName=item(m.heldItem)
    if m.status~=nil then m.statusName=status(m.status) end
    m.moveNames=json.array()
    for i=1,4 do m.moveNames[i]=move(m.moves[i]) end
    return m
  end
  function R.verify()
    local checksum=emu:checksum(0)
    assert(type(checksum)=='string','Emulator did not return a ROM CRC32')
    local hex=checksum:lower():gsub('^0x','')
    local reverse=''
    if #checksum==4 then
      hex='';for i=1,4 do hex=hex..string.format('%02x',checksum:byte(i)) end
      for i=4,1,-1 do reverse=reverse..string.format('%02x',checksum:byte(i)) end
    end
    assert(hex==p.romCrc32 or reverse==p.romCrc32,'Unsupported ROM CRC32; select a matching, verified profile')
    return true
  end
  local function secureMon(a,slot)
    local pid,ot=emu:read32(a),emu:read32(a+4)
    local key=pid~ot
    local words,sum={},0
    for i=0,11 do local v=emu:read32(a+32+i*4)~key;words[i]=v;sum=(sum+(v&65535)+((v>>16)&65535))&65535 end
    assert(sum==emu:read16(a+28),'Pokemon checksum mismatch at slot '..slot)
    local order=permutations[pid%24+1]
    local function word(block,i)return words[order[block]*3+i] end
    local id=word(1,0)&65535
    if id==0 then return nil end
    assert(id<=p.maxSpecies,'Species outside profile')
    local nature=(word(1,2)>>16)&31
    local abilitySlot=(word(4,2)>>29)&3
    assert(abilitySlot<=2,'Invalid ability slot')
    local base=p.speciesInfo+id*p.speciesInfoSize
    local aid=emu:read16(base+p.abilityOffset+abilitySlot*2)
    if aid==0 then aid=emu:read16(base+p.abilityOffset) end
    local m={id=string.format('%08x-%08x',ot,pid),slot=slot,personality=pid,otId=ot,
      species=id,experience=word(1,1),isEgg=(word(4,1)&0x80000000)~=0,
      nickname=text(a+8,10),heldItem=(word(1,0)>>16)&65535,
      abilityId=aid,abilitySlot=abilitySlot,natureName=natures[(nature==26 and pid%25 or nature)+1] or 'Unknown',
      friendship=(word(1,2)>>8)&255,
      moves=json.array(),pp=json.array(),ivs={},evs={}}
    local stats={'hp','atk','def','spe','spa','spd'}
    local iv=word(4,1)
    for i,k in ipairs(stats) do
      m.ivs[k]=(iv>>(1+(i-1)*5))&31
      local evWord=i<=4 and word(3,0) or word(3,1)
      m.evs[k]=(evWord>>(((i-1)%4)*8))&255
    end
    for i=1,4 do
      m.moves[i]=(word(2,math.floor((i-1)/2))>>(((i-1)%2)*16))&65535
      m.pp[i]=(word(2,2)>>((i-1)*8))&255
    end
    return attachNames(m)
  end
  function R.partyMon(a,slot)
    local m=secureMon(a,slot);if not m then return nil end
    m.level=emu:read8(a+84);m.hp=emu:read16(a+86);m.maxHP=emu:read16(a+88)
    assert(m.level>=1 and m.level<=100 and m.maxHP>0 and m.hp<=m.maxHP,'Invalid party HP/level at slot '..slot)
    m.status=emu:read32(a+80);m.statusName=status(m.status);m.source='party memory'
    for i,k in ipairs({'attack','defense','speed','spAttack','spDefense'}) do m[k]=emu:read16(a+88+i*2) end
    return m
  end
  function R.boxMon(a,slot)
    local flags=emu:read8(a+19)
    assert((flags&1)==0,'Bad Egg in PC')
    if (flags&2)==0 then
      for i=0,19 do assert(emu:read32(a+i*4)==0,'Unoccupied PC record is not cleared') end
      return nil
    end
    local m=secureMon(a,slot);assert(m,'Occupied PC record has no species')
    assert(m.isEgg==((flags&4)~=0),'PC egg flags disagree')
    assert(m.heldItem<=p.maxItem and m.abilityId<=p.maxAbility and m.natureName~='Unknown','Invalid PC set')
    for _,ev in pairs(m.evs) do assert(ev<=252,'Invalid PC EV') end
    for _,id in ipairs(m.moves) do assert(id<=p.maxMove,'Invalid PC move') end
    local rate=emu:read8(p.speciesInfo+m.species*p.speciesInfoSize+p.growthRateOffset)
    assert(rate<p.growthRateCount,'Unsupported growth rate')
    local base=p.experienceTables+rate*p.experienceTableSize
    assert(emu:read32(base+4)>0 and emu:read32(base+400)>emu:read32(base+396),'Invalid experience table')
    assert(m.experience>=emu:read32(base+4) and m.experience<=emu:read32(base+400),'Invalid PC experience')
    local level=1
    while level<100 and m.experience>=emu:read32(base+(level+1)*4) do level=level+1 end
    m.level=level;m.source='PC memory'
    return m
  end
  local function pcStorage(identity,party)
    local a=emu:read32(p.storagePointer)
    assert(identity,'Save identity is not ready')
    assert(a>=0x02000000 and a+p.storageSize<=0x02040000 and a%4==0,'Invalid PC pointer')
    local current=emu:read8(a);assert(current<p.storageBoxCount,'Invalid current box')
    local boxes=json.array();local owned={}
    for _,m in ipairs(party) do owned[m.id]=true end
    for box=0,p.storageBoxCount-1 do
      local mons=json.array()
      for slot=1,p.storageSlots do
        local m=R.boxMon(a+p.storageBoxesOffset+(box*p.storageSlots+slot-1)*p.boxMonSize,slot)
        if m then
          assert(not owned[m.id],'PC/party Pokemon identity is duplicated');owned[m.id]=true
          mons[#mons+1]=m
        end
      end
      local nameAddress=a+p.storageNamesOffset+box*p.storageNameSize
      local ended=false;for i=0,p.storageNameSize-1 do if emu:read8(nameAddress+i)==255 then ended=true;break end end
      assert(ended,'PC box name is incomplete')
      boxes[#boxes+1]={index=box+1,name=text(nameAddress,p.storageNameSize),wallpaper=emu:read8(a+p.storageWallpapersOffset+box),pokemon=mons}
    end
    assert(a==emu:read32(p.storagePointer) and current==emu:read8(a),'PC storage relocated during read')
    return {status='complete',currentBox=current+1,boxes=boxes}
  end
  -- Read the save header directly, never infer ownership from party OT IDs.
  local function saveIdentity(count)
    if count==0 or not p.saveBlock2Pointer then return nil end
    local a=emu:read32(p.saveBlock2Pointer)
    if a<0x02000000 or a>0x0203FFE0 or a%4~=0 then return nil end
    local gender=emu:read8(a+p.saveIdentityGenderOffset)
    if gender>1 then return nil end
    local raw={};local ended=false;local hasName=false
    for i=0,p.saveIdentityNameSize-1 do
      local c=emu:read8(a+i)
      if ended then c=255
      elseif c==255 then ended=true
      elseif c>=0xF0 then return nil
      elseif c~=0 then hasName=true end
      raw[#raw+1]=string.format('%02x',c)
    end
    if not ended or not hasName then return nil end
    -- mGBA bus read32 rotates unaligned words; this field begins at offset 10.
    local trainer=0
    for i=0,3 do trainer=trainer|(emu:read8(a+p.saveIdentityTrainerOffset+i)<<(8*i)) end
    local bytes=table.concat(raw)
    return {version=1,profile=p.id,trainerId=trainer,gender=gender,nameBytes=bytes,playerName=text(a,p.saveIdentityNameSize),
      key=string.format('rnb:v1:%s:%08x:%d:%s',p.id,trainer,gender,bytes)}
  end
  local function location(identity,count)
    if not identity or not p.saveBlock1Pointer then return nil end
    local a=emu:read32(p.saveBlock1Pointer)
    if a<0x02000000 or a+6>0x02040000 or a%4~=0 then return nil end
    local group,num=emu:read8(a+p.mapGroupOffset),emu:read8(a+p.mapNumberOffset)
    if group>=#p.mapCounts or num>=p.mapCounts[group+1] then return nil end
    local function romPointer(ptr,size)return ptr>=0x08000000 and ptr+size<=0x0A000000 and ptr%4==0 end
    local maps=emu:read32(p.mapGroups+group*4)
    if not romPointer(maps,p.mapCounts[group+1]*4) then return nil end
    local header=emu:read32(maps+num*4)
    if not romPointer(header,28) then return nil end
    local area=emu:read8(header+p.mapAreaOffset)
    if area>=p.regionMapSectionCount or emu:read8(p.currentMapHeader+p.mapAreaOffset)~=area then return nil end
    local label=emu:read32(p.regionMapSections+area*p.regionMapSectionSize+p.regionMapNameOffset)
    if label<0x08000000 or label+64>0x0A000000 then return nil end
    local ended=false
    for i=0,63 do if emu:read8(label+i)==255 then ended=true;break end end
    local name=ended and text(label,64) or ''
    if name:match('^%s*$') then return nil end
    if a~=emu:read32(p.saveBlock1Pointer) or group~=emu:read8(a+p.mapGroupOffset) or num~=emu:read8(a+p.mapNumberOffset)
      or area~=emu:read8(p.currentMapHeader+p.mapAreaOffset) then return nil end
    local after=saveIdentity(count)
    if not after or after.key~=identity.key then return nil end
    return {mapGroup=group,mapNumber=num,areaId=area,areaName=name},table.concat({identity.key,a,group,num,area,name},':')
  end
  -- A few controller reads each emulator frame; only decode a newly reached decision.
  function R.probe()
    if (emu:read8(p.inBattle)&p.inBattleMask)==0 then return 'outside' end
    if emu:read8(p.battlerCount)~=2 or emu:read32(p.mainCallback2)~=p.battleCallback or emu:read32(p.battleMainFunc)~=p.selectionFunc then return nil end
    local controller=emu:read32(p.controllerFuncs)
    if controller~=p.chooseActionFunc and controller~=p.chooseMoveFunc then return nil end
    return table.concat({emu:read8(p.battleTurnCounter),emu:read16(p.partyIndexes),emu:read16(p.partyIndexes+2),emu:read32(p.battlers+0x4c),emu:read32(p.battlers+p.battlerSize+0x4c)},':')
  end
  local function snapshot(skipStorage)
    local frame=emu:currentFrame()
    if lastFrame and frame<lastFrame then
      lastBattle=nil;endedBattle=nil;sleepHistory={};decisions={};decisionTurn=nil
      locationCandidate=nil;locationSamples=0
    end
    lastFrame=frame
    local party=json.array()
    local count=emu:read8(p.partyCount);assert(count<=6,'Invalid party count')
    for slot=1,count do local mon=R.partyMon(p.party+(slot-1)*p.partySize,slot);assert(mon,'Empty occupied party slot');party[slot]=mon end
    local identity=saveIdentity(count)
    local after=saveIdentity(count)
    if not identity or not after or identity.key~=after.key then identityCandidate=nil;identitySamples=0;identity=nil
    elseif identityCandidate~=identity.key then identityCandidate=identity.key;identitySamples=1;identity=nil;sleepHistory={};decisions={};decisionTurn=nil;lastBattle=nil;endedBattle=nil
    else identitySamples=identitySamples+1;if identitySamples<2 then identity=nil end end
    local locationOk,currentLocation,locationKey=pcall(location,identity,count)
    if not locationOk or not currentLocation then locationCandidate=nil;locationSamples=0;currentLocation=nil
    elseif locationCandidate~=locationKey then locationCandidate=locationKey;locationSamples=1;currentLocation=nil
    else locationSamples=math.min(locationSamples+1,2);if locationSamples<2 then currentLocation=nil end end
    local b={inBattle=(emu:read8(p.inBattle)&p.inBattleMask)~=0,enemyParty=json.array(),battlers=json.array(),phase='outside',battlerCount=0,type='unknown'}
    local result={schema=2,schemaVersion=1,kind='party',profile=p.id,frame=frame,party=party,battle=b,
      saveIdentity=identity or json.null,
      location=currentLocation or json.null,
      capabilities={saveIdentity=true,location=true,party=true,enemyParty=true,activeBattlers=true,battleType=true,pc=true,field=false,volatileStatus='raw'},
      field=json.null}
    if skipStorage then result.storage={status='unavailable',reason='Battle observation; PC is exported on the regular update'}
    else
      local pcOk,pc=pcall(pcStorage,identity,party)
      result.storage=pcOk and pc or {status='unavailable',reason=tostring(pc)}
    end
    if not b.inBattle then
      if lastBattle then
        -- Read the ending party before the next encounter overwrites enemy RAM.
        -- Identity/checksum agreement is required; no guessed victory from an empty side.
        local enemies=json.array();local complete=true
        for slot=1,6 do
          local ok,mon=pcall(R.partyMon,p.enemyParty+(slot-1)*p.partySize,slot)
          if not ok then complete=false;break end
          if mon then enemies[#enemies+1]=mon end
        end
        local own=party
        -- Blackout can heal the party immediately. Retain an observed all-fainted party.
        local fainted=#lastBattle.playerParty>0
        for _,m in ipairs(lastBattle.playerParty) do if m.isEgg or m.hp>0 then fainted=false end end
        if fainted or not sameRoster(party,lastBattle.playerParty) then own=lastBattle.playerParty end
        endedBattle={type=lastBattle.type,playerParty=own,
          enemyParty=(complete and sameRoster(enemies,lastBattle.enemyParty)) and enemies or lastBattle.enemyParty}
        lastBattle=nil
      end
      if endedBattle then b.endedBattle=endedBattle end
      sleepHistory={};decisions={};decisionTurn=nil;return result
    end
    endedBattle=nil
    b.readiness='processing'
    local callback=emu:read32(p.mainCallback2)
    if callback==p.bagCallback then b.readiness='bag'
    elseif callback==p.partyCallback then b.readiness='party'
    elseif callback==p.battleCallback and emu:read32(p.battleMainFunc)==p.selectionFunc then
      local controller=emu:read32(p.controllerFuncs)
      if controller==p.chooseActionFunc then b.readiness='action'
      elseif controller==p.chooseMoveFunc then b.readiness='moves' end
    end
    b.phase='transition';count=emu:read8(p.battlerCount)
    if count~=2 and count~=4 then b.error='Battle initializing';return result end
    if count==4 then b.readiness='unknown' end
    b.battlerCount=count
    for slot=1,6 do
      local ok,mon=pcall(R.partyMon,p.enemyParty+(slot-1)*p.partySize,slot)
      if not ok then b.error='Enemy party incomplete';return result end
      if mon then b.enemyParty[#b.enemyParty+1]=mon end
    end
    local active=json.array();local positions={}
    for i=0,count-1 do
      local a=p.battlers+i*p.battlerSize
      local pos,slot=emu:read8(p.positions+i),emu:read16(p.partyIndexes+i*2)+1
      local side=pos%2==0 and 'player' or 'enemy'
      local pid,ot=emu:read32(a+0x4c),emu:read32(a+0x58)
      local roster=side=='player' and party or b.enemyParty
      local base=nil;for _,m in ipairs(roster) do if m.slot==slot and m.personality==pid and m.otId==ot then base=m end end
      if pos>3 or positions[pos] or not base then b.error='Battler identity changing';return result end
      positions[pos]=true
      local m={};for k,v in pairs(base) do m[k]=v end
      m.species=emu:read16(a);m.hp=emu:read16(a+0x2a);m.maxHP=emu:read16(a+0x2e);m.level=emu:read8(a+0x2c)
      if m.species<1 or m.species>p.maxSpecies or m.level<1 or m.level>100 or m.maxHP<1 or m.hp>m.maxHP then b.error='Invalid active battler';return result end
      m.battlerId=i;m.position=pos;m.slot=slot;m.side=side;m.source='active battle memory'
      m.abilityId=emu:read16(a+0x20);m.heldItem=emu:read16(a+0x30)
      m.status=emu:read32(a+0x50);m.volatileStatus=emu:read32(a+0x54)
      for j,k in ipairs({'attack','defense','speed','spAttack','spDefense'}) do m[k]=emu:read16(a+j*2) end
      m.moves=json.array();m.pp=json.array();m.boosts={};m.types=json.array()
      for j=1,4 do m.moves[j]=emu:read16(a+0xc+(j-1)*2);m.pp[j]=emu:read8(a+0x25+j-1) end
      for j,k in ipairs({'atk','def','spe','spa','spd','accuracy','evasion'}) do
        local stage=emu:read8(a+0x18+j);if stage>12 then b.error='Invalid stat stage';return result end
        m.boosts[k]=stage-6
      end
      local seen={}
      for j=0,2 do local t=types[emu:read8(a+0x22+j)];if t and t~='None' and not seen[t] then m.types[#m.types+1]=t;seen[t]=true end end
      attachNames(m)
      local confusion=m.volatileStatus & 7
      m.confusionTurnsRemaining=confusion<=5 and confusion or json.null
      local disable=p.disableStructs+i*p.disableStructSize
      -- Matched ROM 08043C7C..08043DF2: status2 bit13, Disable+37;
      -- timer decrements BEFORE damage. BattleStruct+4 stores the trapping move.
      m.trappingTurnsRemaining=json.null;m.trappingMoveName=json.null
      if (m.volatileStatus & p.trappingMask)==0 then m.trappingTurnsRemaining=0;m.trappingMoveName=''
      else
        local timer=emu:read8(disable+p.trappingTimerOffset)
        local struct=emu:read32(p.battleStructPointer)
        if timer>=1 and timer<=8 and struct>=0x02000000 and struct+12<=0x02040000 and struct%4==0 then
          local trappedMove=emu:read16(struct+p.trappingMovesOffset+i*2)
          if trappedMove>=1 and trappedMove<=p.maxMove then m.trappingTurnsRemaining=timer;m.trappingMoveName=move(trappedMove) end
        end
      end
      local encore=emu:read8(disable+p.encoreTimerOffset) & 15
      local encoreMove=emu:read16(disable+p.encoreMoveOffset)
      m.encoreTurnsRemaining=json.null;m.encoreMoveName=json.null
      if encore==0 then m.encoreTurnsRemaining=0;m.encoreMoveName=''
      elseif encore<=3 and encoreMove>0 and encoreMove<=p.maxMove then
        m.encoreTurnsRemaining=encore;m.encoreMoveName=move(encoreMove)
      end
      local disabled=emu:read8(disable+p.disableTimerOffset) & 15
      local disabledMove=emu:read16(disable+p.disableMoveOffset)
      m.disableTurnsRemaining=json.null;m.disabledMoveName=json.null
      if disabled==0 and disabledMove==0 then m.disableTurnsRemaining=0;m.disabledMoveName=''
      elseif disabled>=1 and disabled<=4 and disabledMove>=1 and disabledMove<=p.maxMove then
        m.disableTurnsRemaining=disabled;m.disabledMoveName=move(disabledMove)
      end
      local taunt=emu:read8(disable+p.tauntTimerOffset) & 15
      m.tauntTurnsRemaining=taunt<=4 and taunt or json.null
      if m.statusName=='tox' then m.toxicCounter=(m.status>>8)&15 end
      m.laserFocus=(emu:read32(p.status3+i*4)&p.laserFocusMask)~=0
      m.itemSuppressed=m.abilityName=='Klutz' or (emu:read32(p.status3+i*4)&p.embargoMask)~=0 or (emu:read32(p.fieldStatus)&p.magicRoomMask)~=0
      m.choiceMoveName=json.null
      if m.itemName~='Choice Band' and m.itemName~='Choice Specs' and m.itemName~='Choice Scarf' then m.choiceMoveName=''
      elseif m.abilityName=='Klutz' or (emu:read32(p.status3+i*4)&p.embargoMask)~=0 or (emu:read32(p.fieldStatus)&p.magicRoomMask)~=0 then m.choiceMoveName=''
      else
        local struct=emu:read32(p.battleStructPointer)
        if struct>=0x02000000 and struct+p.choiceMovesOffset+8<=0x02040000 and struct%4==0 then
          local chosen=emu:read16(struct+p.choiceMovesOffset+i*2)
          if chosen==0 or chosen==65535 then m.choiceMoveName=''
          elseif chosen<=p.maxMove then m.choiceMoveName=move(chosen) end
        end
      end
      local historyKey=side..':'..m.id
      local previous=sleepHistory[historyKey]
      local remaining=m.status & 7
      local step=m.abilityName=='Early Bird' and 2 or 1
      local elapsed=nil
      if remaining>0 then
        if previous and previous.remaining==0 then elapsed=0
        elseif previous and previous.elapsed~=nil and previous.step==step and remaining<=previous.remaining then
          elapsed=previous.elapsed+math.ceil((previous.remaining-remaining)/step)
        end
        m.sleepTurnsRemaining=remaining
        m.sleepTurnsElapsed=elapsed==nil and json.null or elapsed
      end
      sleepHistory[historyKey]={remaining=remaining,elapsed=elapsed,step=step}
      active[#active+1]=m
    end
    b.battlers=active;b.phase='active'
    -- Record only consecutive, complete decision snapshots. No inference from menus.
    local turn=emu:read8(p.battleTurnCounter)
    b.turnCounter=turn
    local ready=b.readiness=='action' or b.readiness=='moves'
    local nextDecisions={}
    for _,m in ipairs(active) do
      local first=emu:read8(p.disableStructs+m.battlerId*p.disableStructSize+p.firstTurnOffset)
      m.firstTurn=first<=2 and first>0 or json.null
      if first==0 then m.firstTurn=false end
      m.previousMoveName=json.null;m.protectPreviousTwo=json.null
      local previous=decisions[m.position]
      if ready then
        if m.firstTurn==true then m.previousMoveName='';m.protectPreviousTwo=false
        elseif previous and previous.id==m.id and decisionTurn~=nil then
          if turn==decisionTurn and turn<255 then
            local unchanged=true
            for slot=1,4 do
              if previous.moves[slot]~=m.moves[slot] or previous.pp[slot]~=m.pp[slot] then unchanged=false end
            end
            if unchanged then m.previousMoveName=previous.previousMoveName;m.protectPreviousTwo=previous.protectPreviousTwo end
          elseif turn==decisionTurn+1 and turn<255 then
            local used=nil;local changes=0;local compatible=true
            for slot=1,4 do
              if previous.moves[slot]~=m.moves[slot] or m.pp[slot]>previous.pp[slot] then compatible=false end
              if m.pp[slot]<previous.pp[slot] then changes=changes+1;used=m.moves[slot] end
            end
            local last=emu:read16(p.lastMoves+m.battlerId*2)
            -- PP distinguishes repeated identical moves. A failed attempt may set lastMoves=FFFF.
            if compatible and changes==1 and used>0 and used<=p.maxMove and (last==used or last==65535) then
              m.previousMoveName=move(used)
              if m.previousMoveName~='Protect' then m.protectPreviousTwo=false
              elseif previous.previousMoveName~=json.null then m.protectPreviousTwo=previous.previousMoveName=='Protect' end
            end
          end
        end
        nextDecisions[m.position]={id=m.id,moves=m.moves,pp=m.pp,previousMoveName=m.previousMoveName,protectPreviousTwo=m.protectPreviousTwo}
      end
    end
    if ready then decisions=nextDecisions;decisionTurn=turn end
    -- Reject mixed/unsupported flags rather than guessing during transitions.
    local flags=emu:read16(p.weatherFlags)
    local turns=emu:read8(p.weatherDuration)
    result.field={weather=json.null,weatherTurnsRemaining=json.null}
    if flags==0 then result.field.weather=''
    else
      for _,weather in ipairs(p.weatherStates) do
        local mask=weather.temporary | weather.permanent
        if (flags & mask)~=0 and (flags & (~mask))==0 then
          result.field.weather=weather.name
          if (flags & weather.permanent)==0 and turns>=1 and turns<=8 then
            result.field.weatherTurnsRemaining=turns
          end
          break
        end
      end
    end

    local globalFlags=emu:read32(p.fieldStatus)
    local terrainFlags=globalFlags & 0x3c0
    result.field.terrain=json.null;result.field.terrainTurnsRemaining=json.null
    if terrainFlags==0 then result.field.terrain=''
    else
      for _,terrain in ipairs(p.terrainStates) do
        if terrainFlags==terrain.mask then
          result.field.terrain=terrain.name
          local duration=emu:read8(p.terrainDuration)
          if duration>=1 and duration<=8 then result.field.terrainTurnsRemaining=duration end
        end
      end
    end
    result.field.trickRoom=(globalFlags & p.trickRoomMask)~=0
    result.field.trickRoomTurnsRemaining=json.null
    local roomTurns=emu:read8(p.trickRoomDuration)
    if result.field.trickRoom and roomTurns>=1 and roomTurns<=5 then result.field.trickRoomTurnsRemaining=roomTurns end
    result.capabilities.field=true
    result.field.sides={}
    for side=0,1 do
      local flags=emu:read32(p.sideFlags+side*4)
      local base=p.sideTimers+side*p.sideTimerSize
      local effects={turns={},isSeeded=json.null}
      if count==2 then
        for _,mon in ipairs(active) do
          if mon.position%2==side then effects.isSeeded=(emu:read32(p.status3+mon.battlerId*4)&p.leechSeedMask)~=0 end
        end
      end
      for _,effect in ipairs(p.sideEffects) do
        local active=(flags & effect.mask)~=0
        local turns=emu:read8(base+effect.offset)
        effects[effect.name]=active
        effects.turns[effect.name]=json.null
        if active and turns>=1 and turns<=(effect.maxTurns or 8) then
          effects.turns[effect.name]=turns
        end
      end
      local spikes=emu:read8(base+p.spikesOffset)
      local rocks=emu:read8(base+p.stealthRockOffset)
      effects.spikes=spikes<=3 and spikes or json.null
      effects.isSR=rocks<=1 and (rocks==1) or json.null
      -- Lua's and/or expression cannot represent false; assign absence explicitly.
      if rocks==0 then effects.isSR=false end
      local toxicSpikes=emu:read8(base+p.toxicSpikesOffset)
      local stickyWeb=emu:read8(base+p.stickyWebOffset)
      effects.toxicSpikes=toxicSpikes<=2 and toxicSpikes or json.null
      if stickyWeb<=1 then effects.isStickyWeb=stickyWeb==1
      else effects.isStickyWeb=json.null end
      result.field.sides[side==0 and 'player' or 'enemy']=effects
    end
    b.typeFlags=emu:read32(p.battleTypeFlags)
    -- Classify ordinary single/double battles only; special modes stay unknown.
    if (b.typeFlags & (~p.ordinaryBattleFlagsMask))==0 then
      b.type=(b.typeFlags & p.trainerBattleMask)~=0 and 'trainer' or 'wild'
    end
    -- Store independent decoded records; battler animation overlays are not ending evidence.
    lastBattle={type=b.type,playerParty=party,enemyParty=b.enemyParty}
    return result
  end
  function R.snapshot(skipStorage)
    local ok,result=pcall(snapshot,skipStorage)
    if not ok then locationCandidate=nil;locationSamples=0;error(result,0) end
    return result
  end
  return R
end
