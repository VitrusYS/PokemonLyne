import {doublesSeats} from '../battle-pages';
import {isEmpty} from '../lyne';
import {predictDoublesEnemyMoves} from '../aiDoubles';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Background,BackgroundVariant,Controls,MiniMap,Panel,ReactFlow,ReactFlowProvider,useNodesState,useReactFlow} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './planner.css';
import {activeProfile,currentAttempt,setLoaded,setPlannerSettings,updateLynes} from '../workspace';
import {readiness} from '../readiness';
import {LibraryPanel} from './LibraryPanel';
import {addTurns,childPos,applyToTeam,recordedToLyne,exportLibrary,exportLyne,freeSpot,importLibrary,importLyne,moveItem,nodeBattle,sendIn,removeAnnotation,removeTurns,setNodeBattle,shiftLyne,snap,teamChanges,upsertAnnotation} from '../lyne';
import {TeamDrawer} from './TeamDrawer';
import {EnemyColumn} from './EnemyColumn';
import {PlannerActions,nodeTypes} from './nodes';
import {ContextMenu,Swatches,TEXT_COLORS,NOTE_COLORS,FONTS,SIZES} from './ContextMenu';
import {edgeTypes} from './StepsEdge';
import {TrainerPicker} from './TrainerPicker';
import {addLyne,lyneUpdater} from './ops';
import {planFor} from './planFor';
import {withStartTeam} from '../rnbFields';
import {planTurn} from '../battle-pages';
import {aiOdds,DamageModeSelect} from '../calculator';
import {openDatabase} from '../storage';
import {cachePicture,cachedPictureUrl,chooseFolder,folderHandle,isCached,pictureLink,pictureSupport,pictureUrl,PICTURE_TYPES} from '../pictures';
import {PicturePicker} from './PicturePicker';

let database;
const db=()=>(database??=openDatabase());
/** Fits a picture (a file or a link) into 360×360 at most, keeping its shape. */
function imageSize(source) {
  return new Promise(resolve=>{
    const img=new Image(), own=typeof source!=='string', url=own?URL.createObjectURL(source):source;
    const done=size=>{resolve(size);if(own)URL.revokeObjectURL(url);};
    img.onload=()=>{const k=Math.min(1,360/Math.max(img.naturalWidth,img.naturalHeight));done({w:Math.round(img.naturalWidth*k),h:Math.round(img.naturalHeight*k)});};
    img.onerror=()=>done({w:320,h:220});
    img.src=url;
  });
}

const GRID=24, NONE=[];
const flowId=(lyne,kind,id)=>lyne.id+'|'+kind+'|'+id;
const parseId=id=>{const [lyneId,kind,item]=id.split('|');return {lyneId,kind,item};};

const overlaps=(a1,a2,b1,b2)=>a1<b2&&b1<a2;
/**
 * Canvas nodes for all lynes. An expanded (level 2) node grows; nodes to its right and below
 * move out of its way on screen only, their saved positions stay.
 */
function buildFlow(lynes,focus,copied,expanded,grow,sizes,loaded,ghosts=[],editing=null) {
  const nodes=[],edges=[];
  for(const l of lynes){
    const sel=l.id===focus?.lyneId, isExp=id=>expanded&&expanded.lyneId===l.id&&expanded.nodeId===id;
    nodes.push({id:flowId(l,'start','start'),type:'start',position:l.start.pos,data:{lyne:l,selected:sel,copied:copied===l.id,expanded:isExp('start'),loaded:loaded.has(l.id)}});
    const ids=new Set(l.nodes.map(n=>n.id));
    for(const n of l.nodes){
      const id=flowId(l,'turn',n.id), parent=n.parent&&ids.has(n.parent)?flowId(l,'turn',n.parent):flowId(l,'start','start');
      nodes.push({id,type:'turn',position:n.pos??{x:l.start.pos.x+380,y:l.start.pos.y},data:{lyne:l,node:n,selected:sel,expanded:isExp(n.id)}});
      edges.push({id:parent+'>'+id,source:parent,target:id,type:'steps',data:{plan:n.plan,steps:n.events},className:n.tag?'tag-'+n.tag:undefined});
    }
    for(const a of l.annotations)nodes.push({id:flowId(l,'note',a.id),type:a.kind,position:a.pos,zIndex:a.z??0,data:{lyne:l,annotation:a,editing:editing===a.id}});
  }
  // See-through next turns of the focused node, from the actions picked in it.
  ghosts.forEach((g,i)=>{
    const id='ghost|'+i, parent=g.parentId==='start'?flowId({id:g.lyneId},'start','start'):flowId({id:g.lyneId},'turn',g.parentId);
    nodes.push({id,type:'ghost',position:g.pos,data:{node:g.node,index:i},draggable:false,selectable:false});
    edges.push({id:parent+'>'+id,source:parent,target:id,type:'steps',data:{plan:g.node.plan,steps:g.node.events},className:'ghost-edge',animated:true});
  });
  const ex=expanded&&nodes.find(n=>n.id===flowId({id:expanded.lyneId},expanded.nodeId==='start'?'start':'turn',expanded.nodeId));
  if(ex&&grow.base&&(grow.dw>0||grow.dh>0)){
    const {x,y}=ex.position, {w,h}=grow.base;
    for(const n of nodes){
      if(n===ex)continue;
      const size=sizes.get(n.id)||{w:300,h:200}, p={...n.position};
      if(p.x>=x+w-1&&overlaps(p.y,p.y+size.h,y,y+h+grow.dh))p.x+=grow.dw;
      if(p.y>=y+h-1&&overlaps(p.x,p.x+size.w,x,x+w+grow.dw))p.y+=grow.dh;
      if(p.x!==n.position.x||p.y!==n.position.y){n.position=p;n.data={...n.data,shifted:true};}
    }
    ex.zIndex=10;
  }
  return {nodes,edges};
}

function Canvas({ws,update,party,box,setUndo,planFrom,confirm}) {
  const profile=activeProfile(ws), lynes=profile.lynes??NONE, grid=profile.planner?.grid??true;
  const attempt=currentAttempt(ws), run=attempt.run, damageMode=ws.settings?.damageMode||'high';
  const loaded=useMemo(()=>new Set(run.loadedLynes??[]),[run.loadedLynes]);
  const onlyLoaded=!!profile.planner?.onlyLoaded;
  const shown=useMemo(()=>onlyLoaded?lynes.filter(l=>loaded.has(l.id)||l.readOnly):lynes,[lynes,loaded,onlyLoaded]);
  const [library,setLibrary]=useState(false),[takeInto,setTakeInto]=useState(null);
  useEffect(()=>{if(!takeInto)return;const esc=e=>e.key==='Escape'&&setTakeInto(null);window.addEventListener('keydown',esc);return()=>window.removeEventListener('keydown',esc);},[takeInto]);
  const [focus,setFocus]=useState(null),[copied,setCopied]=useState(null),[expanded,setExpanded]=useState(null),[drawer,setDrawer]=useState(true);
  const selectedLyne=focus?.lyneId;
  const setSelectedLyne=id=>setFocus(id?{lyneId:id,nodeId:'start'}:null);
  const sizes=useRef(new Map()), base=useRef(null), snapshot=useRef(null);
  const [picker,setPicker]=useState(false),[importing,setImporting]=useState(false),[importText,setImportText]=useState(''),[message,setMessage]=useState('');
  const [nodes,setNodes,onNodesChange]=useNodesState([]);
  const expandedFlowId=expanded&&expanded.lyneId+'|'+(expanded.nodeId==='start'?'start':'turn')+'|'+expanded.nodeId;
  const measured=expandedFlowId&&nodes.find(n=>n.id===expandedFlowId)?.measured;
  const dw=measured&&base.current?Math.max(0,Math.round(measured.width-base.current.w)):0, dh=measured&&base.current?Math.max(0,Math.round(measured.height-base.current.h)):0;
  for(const n of nodes)if(n.measured&&n.id!==expandedFlowId)sizes.current.set(n.id,{w:n.measured.width,h:n.measured.height});
  // Actions picked in the focused node, one per side; together they make the ghost next turn(s).
  const [picks,setPicks]=useState({});
  const [menu,setMenu]=useState(null),[editing,setEditing]=useState(null),[pictures,setPictures]=useState(false);
  const placeAt=useRef(null);
  const ghostSource=expanded&&lynes.find(l=>l.id===expanded.lyneId);
  const {ghosts,ghostError}=useMemo(()=>{
    if(!ghostSource||ghostSource.readOnly)return {ghosts:[],ghostError:''};
    const nb=nodeBattle(ghostSource,expanded.nodeId);
    if(!nb||isEmpty(nb,'player')||isEmpty(nb,'foe'))return {ghosts:[],ghostError:''};
    // Doubles: the next turn shows once all four have an action; singles: one per side.
    if(nb.doubles?doublesSeats(nb).some(s=>!picks[s.key]):!picks.player||!picks.foe)return {ghosts:[],ghostError:''};
    const turn=planTurn(nb,picks,false,damageMode);
    if(!turn.result.length)return {ghosts:[],ghostError:turn.error};
    const spots=childPos(ghostSource,expanded.nodeId,turn.result.length);
    return {ghostError:'',ghosts:turn.result.map((node,i)=>({lyneId:ghostSource.id,parentId:expanded.nodeId,node,pos:snap(spots[i],GRID,grid)}))};
  },[ghostSource,expanded,picks,grid,damageMode]);
  const flow=useMemo(()=>buildFlow(shown,focus,copied,expanded,{dw,dh,base:base.current},sizes.current,loaded,ghosts,editing),[shown,focus,copied,expanded,dw,dh,loaded,ghosts,editing]);
  const rf=useReactFlow(), wrapper=useRef();
  const [folder,setFolder]=useState(null),[folderVersion,setFolderVersion]=useState(0);
  useEffect(()=>{if(pictureSupport())db().then(d=>folderHandle(d,false)).then(h=>h&&setFolder(h)).catch(()=>{});},[]);
  // Keep selection and measured sizes when the lynes change, so nothing jumps.
  useEffect(()=>{setNodes(old=>{const prev=new Map(old.map(n=>[n.id,n]));return flow.nodes.map(n=>{const o=prev.get(n.id);return o?{...n,selected:o.selected,measured:o.measured}:n;});});},[flow]);
  const updateLyne=lyneUpdater(update,setUndo), now=()=>Date.now();
  const center=()=>{const r=wrapper.current.getBoundingClientRect();return snap(rf.screenToFlowPosition({x:r.left+r.width/2,y:r.top+r.height/2}),GRID,grid);};
  const targetLyne=()=>selectedLyne&&lynes.some(l=>l.id===selectedLyne)?selectedLyne:lynes.at(-1)?.id;

  const actions={
    rename:(id,name)=>updateLyne(id,l=>({...l,name,updatedAt:now()})),
    planFrom,
    useGameTeam:id=>updateLyne(id,l=>({...l,updatedAt:now(),start:{...l.start,battle:withStartTeam(l.start.battle,structuredClone(party),structuredClone(box))}}),'Team replaced with the game team'),
    exportLyne:lyne=>navigator.clipboard?.writeText(exportLyne(lyne)).then(()=>{setCopied(lyne.id);setTimeout(()=>setCopied(null),2000);}),
    removeLyne:async lyne=>{if(await confirm(`Delete the lyne “${lyne.name}” with ${lyne.nodes.length} planned turns?`,'Delete lyne',true))updateLyne(lyne.id,()=>null,'Lyne deleted');},
    removeTurn:(lyneId,id)=>updateLyne(lyneId,l=>removeTurns(l,id,now()),'Planned turns deleted'),
    saveAnnotation:(lyneId,a)=>updateLyne(lyneId,l=>upsertAnnotation(l,a,now())),
    removeAnnotation:(lyneId,id)=>updateLyne(lyneId,l=>removeAnnotation(l,id,now()),'Note removed'),
    editBattle:(lyneId,nodeId,battle)=>updateLyne(lyneId,l=>setNodeBattle(l,nodeId,battle,now())),
    sendIn:(lyneId,nodeId,side,i,slot=0)=>updateLyne(lyneId,l=>setNodeBattle(l,nodeId,sendIn(nodeBattle(l,nodeId),side,i,slot),now())),
    doneEditing:()=>setEditing(null),
    picks,ghostCount:ghosts.length,ghostError,
    ghostEffects:[...new Set(ghosts.flatMap(g=>g.node.events.filter(t=>/flinch|Berry|fails|Focus Sash|Sturdy|chance|paralyzed|burned|poisoned|asleep|frozen|lowered|\(now [+-]|simulated|wakes|Defiant|Competitive/.test(t)).map(t=>t.replace(/\s*\d+ → \d+ \/ \d+ HP \([\d.]+%\)\.?/,''))))],
    pick:(side,action)=>setPicks(p=>({...p,[side]:action||undefined})),
    assume:(side,value)=>setPicks(p=>({...p,assume:{...p.assume,[side]:value}})),
    addGhosts:()=>{
      if(!ghosts.length)return;
      const {lyneId,parentId}=ghosts[0];
      updateLyne(lyneId,l=>addTurns(l,ghosts.map(g=>({...g.node,id:crypto.randomUUID(),parent:parentId,pos:g.pos})),now()));
      setPicks(p=>({foe:p.foe,foe2:p.foe2}));
    },
    expand:(lyneId,nodeId)=>{
      const id=lyneId+'|'+(nodeId==='start'?'start':'turn')+'|'+nodeId, m=nodes.find(n=>n.id===id)?.measured;
      base.current=m?{w:m.width,h:m.height}:{w:300,h:200};
      snapshot.current=structuredClone(nodeBattle(lynes.find(l=>l.id===lyneId),nodeId));
      setExpanded({lyneId,nodeId});setFocus({lyneId,nodeId});
      // Their action starts on the AI's most likely move (doubles: and target); yours is up to you.
      setPicks(defaultEnemyPicks(snapshot.current));
      // Bring the grown card fully into view once it has opened.
      setTimeout(()=>rf.fitView({nodes:[{id}],padding:{top:0.25,bottom:0.3,left:0.1,right:0.1},maxZoom:1,duration:400}),320);
    },
    collapse:async(lyne,nodeId)=>{
      setExpanded(null);
      const before=snapshot.current, after=nodeBattle(lyne,nodeId);
      snapshot.current=null;
      if(!before||lyne.readOnly)return;
      const changed=after.team.map(m=>({m,fields:teamChanges(before.team.find(b=>b.id===m.id),m)})).filter(c=>c.fields.length);
      if(!changed.length)return;
      const text=changed.map(c=>`${c.m.nickname||c.m.species}: ${c.fields.join(', ')}`).join('; ');
      if(await confirm(`Save these changes to this lyne's team, so the start and every turn use them? ${text}`,'Save to team'))
        updateLyne(lyne.id,l=>changed.reduce((acc,c)=>applyToTeam(acc,c.m.id,Object.fromEntries(c.fields.map(f=>[f,c.m[f]])),now()),l));
    },
    folderVersion,
    anyMove:!!profile.planner?.anyMove,
    toggleLoaded:lyne=>toggleLoaded(lyne),
    takeStateFrom:lyne=>{setTakeInto(lyne.id);setMessage('');},
    checkReady:lyne=>readiness(lyne.start.battle.team,party,lyne.start.battle.active??0),
    pictureFor:async a=>{
      if(a.url)return pictureLink(a.url);
      if(!a.file)return undefined;
      if(isCached(a.file))return cachedPictureUrl(await db(),a.file);
      const h=folder??(pictureSupport()?await folderHandle(await db(),false):undefined);
      return h?pictureUrl(h,a.file):undefined;
    },
    chooseFolder:()=>pickFolder(),
  };
  /** Copies your side of another lyne's turn (HP, status, items, team and box) into a start node. */
  async function takeState(sourceLyneId,nodeId) {
    const target=lynes.find(l=>l.id===takeInto), source=lynes.find(l=>l.id===sourceLyneId);
    if(!target||!source)return setTakeInto(null);
    if(source.id===target.id&&nodeId==='start')return;
    const from=nodeBattle(source,nodeId), node=source.nodes.find(n=>n.id===nodeId);
    setTakeInto(null);
    if(!await confirm(`Use your team as it is after ${node?.title||(node?'turn '+(from.turn??''):'the start')} of “${source.name}” as the start of “${target.name}”? HP, status and items are copied.`,'Take state'))return;
    updateLyne(target.id,l=>({...l,updatedAt:now(),start:{...l.start,battle:{...l.start.battle,team:structuredClone(from.team),box:structuredClone(from.box??l.start.battle.box??[]),active:from.active??0}}}),'Start state replaced');
  }
  async function toggleLoaded(lyne) {
    const on=loaded.has(lyne.id);
    const ok=await confirm(on?`Unload “${lyne.name}” from attempt ${attempt.number}? It stays in the library.`:`Load “${lyne.name}” into attempt ${attempt.number}? It will be used as the plan for ${lyne.name} in this attempt.`,on?'Unload':'Load');
    if(ok)update(w=>setLoaded(w,attempt.id,on?[...loaded].filter(id=>id!==lyne.id):[...loaded,lyne.id]));
  }
  function show(lyne) {
    setLibrary(false);setFocus({lyneId:lyne.id,nodeId:'start'});
    if(onlyLoaded&&!loaded.has(lyne.id)&&!lyne.readOnly)update(w=>setPlannerSettings(w,profile.id,{onlyLoaded:false}));
    setTimeout(()=>rf.setCenter(lyne.start.pos.x+350,lyne.start.pos.y+160,{zoom:0.9,duration:500}),60);
  }
  const recorded=Object.values(run.recorded??{}).filter(r=>r?.length>1).map(r=>{
    const open=lynes.find(l=>l.recordedFrom===r[0].id);
    return {id:r[0].id,rec:r,open,turns:r.length-1,name:(r[0].battle.trainerName||'Wild '+(r[0].battle.foes[0]?.species||''))+' (recorded)'};
  }).reverse();
  function openRecorded(r) {
    if(r.open)return show(r.open);
    const lyne=recordedToLyne(r.rec,{id:crypto.randomUUID(),name:r.name,trainerId:r.rec[0].key,pos:freeSpot(lynes),now:now()});
    update(w=>updateLynes(w,profile.id,ls=>[...ls,lyne]));show(lyne);
  }
  async function pickFolder() {
    if(!pictureSupport()){setMessage('Pictures need Chrome or Edge (folder access).');return undefined;}
    try{const h=await chooseFolder(await db());setFolder(h);setFolderVersion(v=>v+1);return h;}catch{return undefined;}
  }
  // Pictures: a file from anywhere is kept inside the app, a link stays a link, and a picture
  // from the chosen folder is referenced by its file name.
  function openPictures(at) {
    if(!targetLyne()){setMessage('Create a start node first; pictures belong to a lyne.');return;}
    placeAt.current=at??null;
    setPictures(true);
  }
  function placePicture(fields,size,at) {
    const id=targetLyne();
    if(!id){setMessage('Create a start node first; pictures belong to a lyne.');return;}
    const c=at??center();
    updateLyne(id,l=>upsertAnnotation(l,{id:crypto.randomUUID(),kind:'image',pos:snap({x:c.x-size.w/2,y:c.y-size.h/2},GRID,grid),size,...fields},now()));
  }
  const takePlace=()=>{const at=placeAt.current;placeAt.current=null;setPictures(false);return at??undefined;};
  async function addPictureFile(file,at=takePlace()) {
    if(!file?.type?.startsWith('image/')){setMessage('That file is not a picture.');return;}
    try{
      const [ref,size]=await Promise.all([db().then(d=>cachePicture(d,file)),imageSize(file)]);
      placePicture({file:ref,text:file.name||'Picture'},size,at);
    }catch{setMessage('The picture could not be saved.');}
  }
  async function addPictureLink(url) {
    const at=takePlace();
    placePicture({url,text:url},await imageSize(url),at);
  }
  async function addFolderPicture(name) {
    const at=takePlace();
    try{placePicture({file:name,text:name},await imageSize(await (await folder.getFileHandle(name)).getFile()),at);}
    catch{setMessage('That picture could not be opened.');}
  }
  // Paste (Ctrl+V) or drop a picture straight onto the canvas.
  function pastePicture(e) {
    if(e.target.closest?.('input,textarea,[contenteditable]'))return;
    const file=[...(e.clipboardData?.files??[])].find(f=>f.type.startsWith('image/'));
    const text=e.clipboardData?.getData('text');
    if(file){e.preventDefault();addPictureFile(file,undefined);}
    else if(text&&pictureLink(text)&&PICTURE_TYPES.test(new URL(pictureLink(text),location.href).pathname)){e.preventDefault();placeAt.current=null;addPictureLink(pictureLink(text));}
  }
  function dropPicture(e) {
    const file=[...(e.dataTransfer?.files??[])].find(f=>f.type.startsWith('image/'));
    if(!file)return;
    e.preventDefault();
    addPictureFile(file,rf.screenToFlowPosition({x:e.clientX,y:e.clientY}));
  }
  function addAnnotation(kind,at) {
    const id=targetLyne();
    if(!id){setMessage('Create a start node first; notes belong to a lyne.');return;}
    // Each new note lands a little below the previous one so they never cover each other.
    const n=lynes.find(l=>l.id===id).annotations.length, c=center();
    const created={id:crypto.randomUUID(),kind,pos:snap(at??{x:c.x+(n%4)*40,y:c.y+(n%4)*110},GRID,grid),text:''};
    updateLyne(id,l=>upsertAnnotation(l,created,now()));
    if(at)setEditing(created.id);
  }
  // Right-click menus: one for the empty canvas, one for notes, text and pictures.
  const closeMenu=useCallback(()=>setMenu(null),[]);
  function canvasMenu(e) {
    e.preventDefault();
    const at=rf.screenToFlowPosition({x:e.clientX,y:e.clientY});
    setMenu({x:e.clientX,y:e.clientY,items:[
      {label:'New start node here',onSelect:()=>{placeAt.current=snap(at,GRID,grid);setPicker(true);}},
      'divider',
      {label:'Add note here',onSelect:()=>addAnnotation('note',at)},
      {label:'Add text here',onSelect:()=>addAnnotation('text',at)},
      {label:'Add picture here',onSelect:()=>openPictures(at)},
      'divider',
      {label:'Snap to grid',checked:grid,onSelect:()=>update(w=>setPlannerSettings(w,profile.id,{grid:!grid}))},
      {label:'Fit view',onSelect:()=>rf.fitView({padding:0.2,maxZoom:1,duration:400})},
    ]});
  }
  function annotationMenu(e,lyneId,a) {
    e.preventDefault();
    const lyne=lynes.find(l=>l.id===lyneId);
    if(!lyne)return;
    const save=patch=>updateLyne(lyneId,l=>upsertAnnotation(l,{...l.annotations.find(x=>x.id===a.id),...patch},now()));
    const zs=lyne.annotations.map(x=>x.z??0);
    const textual=a.kind!=='image';
    const Style=()=>{
      const [cur,setCur]=useState(a);
      const set=patch=>{setCur(c=>({...c,...patch}));save(patch);};
      return <div className="context-style">
        <Swatches label="Text" colors={TEXT_COLORS} value={cur.color} onPick={c=>set({color:c??undefined})}/>
        {a.kind==='note' && <Swatches label="Note" colors={NOTE_COLORS} value={cur.bg} onPick={c=>set({bg:c??undefined})}/>}
        {a.kind==='text' && <Swatches label="Behind" colors={[null,...NOTE_COLORS.slice(1)]} value={cur.bg} onPick={c=>set({bg:c??undefined})}/>}
        <div className="chip-row" role="group" aria-label="Font"><span className="muted">Font</span>{FONTS.map(([f,label])=><button key={label} type="button" aria-pressed={(cur.font??null)===f} style={f?{fontFamily:f}:undefined} onClick={()=>set({font:f??undefined})}>{label}</button>)}</div>
        <div className="chip-row" role="group" aria-label="Size"><span className="muted">Size</span>{SIZES.map(n=><button key={n} type="button" aria-pressed={(cur.fontSize??(a.kind==='note'?13:20))===n} onClick={()=>set({fontSize:n})}>{n}</button>)}</div>
      </div>;
    };
    setMenu({x:e.clientX,y:e.clientY,items:[
      textual&&!lyne.readOnly&&{label:'Edit',hint:'double-click',onSelect:()=>setEditing(a.id)},
      a.kind==='text'&&{label:'Fit frame to text',disabled:!a.size,onSelect:()=>save({size:undefined})},
      textual&&{custom:<Style/>},
      textual&&'divider',
      {label:'Bring to front',onSelect:()=>save({z:Math.max(0,...zs)+1})},
      {label:'Send to back',onSelect:()=>save({z:Math.min(0,...zs)-1})},
      {label:'Duplicate',onSelect:()=>updateLyne(lyneId,l=>upsertAnnotation(l,{...l.annotations.find(x=>x.id===a.id),id:crypto.randomUUID(),pos:snap({x:a.pos.x+GRID*2,y:a.pos.y+GRID*2},GRID,grid)},now()))},
      'divider',
      {label:'Delete',danger:true,onSelect:()=>actions.removeAnnotation(lyneId,a.id)},
    ]});
  }
  function pick(trainer) {
    setPicker(false);
    let created;
    const pos=placeAt.current;placeAt.current=null;
    update(w=>{const r=addLyne(w,{name:trainer.name,trainerId:trainer.id,battle:planFor(trainer,party,box),pos});created=r.lyne;return r.ws;});
    if(created){setFocus({lyneId:created.id,nodeId:'start'});if(!pos)setTimeout(()=>rf.setCenter(created.start.pos.x+300,created.start.pos.y+120,{zoom:1,duration:500}),50);}
  }
  function onDragStop(_,__,dragged) {
    const moves=new Map();
    for(const n of dragged){const {lyneId,kind,item}=parseId(n.id);if(!moves.has(lyneId))moves.set(lyneId,[]);moves.get(lyneId).push([kind==='start'?'start':item,snap(n.position,GRID,grid)]);}
    update(w=>updateLynes(w,profile.id,ls=>ls.map(l=>moves.has(l.id)?moves.get(l.id).reduce((acc,[id,pos])=>moveItem(acc,id,pos,now()),l):l)));
  }
  function doImport(text) {
    try{
      const opts={newId:()=>crypto.randomUUID(),now:now(),takenNames:new Set(lynes.map(l=>l.name))};
      const t=text.trim(), incoming=t.startsWith('{')?importLibrary(t,opts):[importLyne(t,opts)];
      update(w=>updateLynes(w,profile.id,ls=>{
        const out=[...ls];
        for(const l of incoming){const spot=freeSpot(out), top=Math.min(l.start.pos.y,...l.nodes.map(n=>n.pos?.y??l.start.pos.y));out.push(shiftLyne(l,spot.x-l.start.pos.x,spot.y-top));}
        return out;
      }));
      setMessage(`Imported ${incoming.map(l=>'“'+l.name+'”').join(', ')||'nothing'}.`);setImportText('');setImporting(false);
    }catch(error){setMessage(error.message);}
  }
  function downloadLibrary() {
    const url=URL.createObjectURL(new Blob([exportLibrary(lynes)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download=`pokemon-lyne-${profile.name.replace(/[^\w -]/g,'')}-lynes.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  const focusLyne=lynes.find(l=>l.id===focus?.lyneId), focusBattle=focusLyne&&nodeBattle(focusLyne,focus.nodeId);
  const editFocus=fn=>focusLyne&&!focusLyne.readOnly&&updateLyne(focusLyne.id,l=>setNodeBattle(l,focus.nodeId,fn(nodeBattle(l,focus.nodeId)),now()));
  return <PlannerActions.Provider value={actions}>
    <div className="planner-layout" data-drawer={drawer||undefined}>
    <div className="planner-canvas" ref={wrapper} data-taking={takeInto||undefined} onPaste={pastePicture} onDragOver={e=>{if([...e.dataTransfer.items].some(i=>i.type.startsWith('image/')))e.preventDefault();}} onDrop={dropPicture} tabIndex={-1}>
      <TeamDrawer open={drawer} setOpen={setDrawer} lyne={focusLyne} battle={focusBattle} isStart={focus?.nodeId==='start'} readOnly={focusLyne?.readOnly}
        onActive={i=>editFocus(b=>sendIn(b,'player',i,openSlot(b,'player')))}
        onAdd={mon=>focusBattle.team.length>=6?setMessage('The team is full. Move one Pokémon to the box first (↓).'):editFocus(b=>({...b,team:[...b.team,structuredClone(mon)]}))}
        onRemove={i=>editFocus(b=>{const team=b.team.filter((_,j)=>j!==i);return {...b,team,box:[...(b.box||[]).filter(m=>m.id!==b.team[i].id),b.team[i]],active:Math.min(b.active>i?b.active-1:b.active,team.length-1)};})}
        onGameTeam={()=>actions.useGameTeam(focusLyne.id)}/>
      <ReactFlow nodes={nodes} edges={flow.edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onNodesChange={onNodesChange} onNodeDragStop={onDragStop}
        onNodeClick={(_,n)=>{
          if(n.type==='ghost'){actions.addGhosts();return;}
          const {lyneId,kind,item}=parseId(n.id);
          if(takeInto&&(kind==='turn'||kind==='start')){takeState(lyneId,kind==='start'?'start':item);return;}
          if(kind==='start'||kind==='turn'){
            // Clicking a node focuses it and opens its details; the previously focused one closes.
            const nodeId=kind==='start'?'start':item;
            if(expanded?.lyneId===lyneId&&expanded?.nodeId===nodeId)return;
            if(expanded){const prev=lynes.find(l=>l.id===expanded.lyneId);if(prev)actions.collapse(prev,expanded.nodeId);}
            actions.expand(lyneId,nodeId);
          }else setSelectedLyne(lyneId);}}
        onPaneContextMenu={canvasMenu}
        onNodeContextMenu={(e,n)=>{const {lyneId,kind,item}=parseId(n.id);if(kind==='note'){const a=lynes.find(l=>l.id===lyneId)?.annotations.find(x=>x.id===item);if(a)return annotationMenu(e,lyneId,a);}canvasMenu(e);}}
        onPaneClick={()=>{if(expanded){const prev=lynes.find(l=>l.id===expanded.lyneId);if(prev)actions.collapse(prev,expanded.nodeId);}}} snapToGrid={grid} snapGrid={[GRID,GRID]}
        nodesConnectable={false} minZoom={0.15} maxZoom={2} fitView fitViewOptions={{padding:0.2,maxZoom:1}} className="dark" proOptions={{hideAttribution:false}}
        deleteKeyCode={null}>
        <Background variant={grid?BackgroundVariant.Dots:BackgroundVariant.Lines} gap={GRID} size={1.4} color={grid?'#4a554d':'#2b322d'}/>
        <Controls showInteractive={false}/>
        <MiniMap pannable zoomable nodeColor={n=>n.type==='start'?'#8fd16a':n.type==='turn'?'#5fb3e8':'#e8d35f'} maskColor="rgba(20,24,21,.7)"/>
        <Panel position="bottom-center" className="planner-toolbar">
          <button className="primary" onClick={()=>setPicker(true)}>New start node</button>
          <button onClick={()=>addAnnotation('note')}>Add note</button>
          <button onClick={()=>addAnnotation('text')}>Add text</button>
          <button onClick={()=>openPictures()}>Add picture</button>
          <label className="toggle"><input type="checkbox" checked={grid} onChange={e=>update(w=>setPlannerSettings(w,profile.id,{grid:e.target.checked}))}/>Snap to grid</label>
          <button onClick={()=>setLibrary(v=>!v)} aria-expanded={library}>Library</button>
          <label className="toggle" title={'Show only lynes loaded into attempt '+attempt.number}><input type="checkbox" checked={onlyLoaded} onChange={e=>update(w=>setPlannerSettings(w,profile.id,{onlyLoaded:e.target.checked}))}/>Only loaded</label>
          <DamageModeSelect value={damageMode} change={m=>update(w=>({...w,settings:{...w.settings,damageMode:m}}))}/>
          <details className="planner-more">
            <summary className="button">More</summary>
            <div className="planner-more-menu" onClick={e=>e.target.closest('button')&&e.currentTarget.parentElement.removeAttribute('open')}>
              <button onClick={()=>setImporting(v=>!v)} aria-expanded={importing}>Import…</button>
              <button onClick={downloadLibrary} disabled={!lynes.length}>Export all lynes</button>
              <label className="toggle" title="Off: move lists only offer what the Pokémon can learn by its level (Run & Bun learnsets, incl. earlier evolutions)"><input type="checkbox" checked={!!profile.planner?.anyMove} onChange={e=>update(w=>setPlannerSettings(w,profile.id,{anyMove:e.target.checked}))}/>Allow any move</label>
              {pictureSupport() && <button onClick={pickFolder} title="Folder whose pictures show in Add picture">{folder?'Picture folder: '+folder.name:'Choose picture folder…'}</button>}
            </div>
          </details>
          {message && <span className="muted planner-message" role="status">{message}<button className="minimal" aria-label="Dismiss" onClick={()=>setMessage('')}>✕</button></span>}
        </Panel>
        <Panel position="bottom-center" className="planner-import" data-open={importing||undefined} aria-hidden={!importing}>
          <textarea rows={3} placeholder="Paste a shared lyne (LYNE2:… or LYNE1:…)" value={importText} onChange={e=>setImportText(e.target.value)} inert={!importing||undefined}/>
          <div className="row-end" inert={!importing||undefined}>
            <label className="button minimal">Choose file…<input type="file" accept=".json,.txt,application/json,text/plain" hidden onChange={async e=>{const f=e.target.files?.[0];if(f)doImport(await f.text());e.target.value='';}}/></label>
            <button className="primary" disabled={!importText.trim()} onClick={()=>doImport(importText)}>Import</button>
          </div>
        </Panel>
        {takeInto && <Panel position="bottom-center" className="take-banner" role="status">Click a turn (in any lyne) to use your team from that moment as the start of “{lynes.find(l=>l.id===takeInto)?.name}”. <button onClick={()=>setTakeInto(null)}>Cancel</button></Panel>}
        {!lynes.length && <Panel position="top-center" className="planner-empty"><p>No lynes yet.</p><button className="primary" onClick={()=>setPicker(true)}>Pick a trainer to start</button></Panel>}
      </ReactFlow>
      <TrainerPicker run={run} open={picker} onPick={pick} onClose={()=>{setPicker(false);placeAt.current=null;}}/>
      {menu && <ContextMenu {...menu} onClose={closeMenu}/>}
      {pictures && <PicturePicker folder={folder} onFile={f=>addPictureFile(f)} onLink={addPictureLink} onFolderPicture={addFolderPicture}
        onChooseFolder={pickFolder} onClose={()=>{setPictures(false);placeAt.current=null;}}/>}
      <LibraryPanel open={library} onClose={()=>setLibrary(false)} lynes={lynes} loaded={loaded} attempt={attempt} onShow={show} onToggle={toggleLoaded} recorded={recorded} onOpenRecorded={openRecorded}/>
    </div>
    <EnemyColumn lyne={focusLyne} battle={focusBattle} readOnly={focusLyne?.readOnly} onPick={i=>editFocus(b=>sendIn(b,'foe',i,openSlot(b,'foe')))}/>
    </div>
  </PlannerActions.Provider>;
}

/** The lyne planner: a full-tab canvas of fight plans for the active profile. */
/** The AI's most likely move for each enemy out (doubles: with its most likely target). */
/** Doubles: the slot a picked Pokémon goes to — the empty one, else the left. */
const openSlot=(b,side)=>b?.doubles&&(side==='player'?b.emptyPlayer2&&!b.emptyPlayer:b.emptyFoe2&&!b.emptyFoe)?1:0;
function defaultEnemyPicks(battle) {
  if(!battle)return {};
  if(battle.doubles){
    let odds;try{odds=predictDoublesEnemyMoves(battle,{options:{},excluded:[],acceptUnknown:true});}catch{return {};}
    const picks={};
    for(const e of odds.enemies){
      const best=e.moves.reduce((top,m)=>!top||m.probability>top.probability?m:top,null);
      if(!best||!(best.probability>0))continue;
      const target=best.targets&&Object.entries(best.targets).reduce((t,x)=>!t||x[1]>t[1]?x:t,null);
      // Aimed at its own partner (Weakness Policy plan, Fling, Role Play) more often than at either of yours.
      const atAlly=best.ally>0&&(!target||best.ally>target[1]);
      picks[e.slot?'foe2':'foe']={kind:'move',slot:best.slot,...(atAlly?{target:{side:'foe',slot:e.slot?0:1}}:target?{target:{side:'player',slot:+target[0]}}:{})};
    }
    return picks;
  }
  const best=aiOdds(battle).reduce((top,o)=>!top||o.probability>top.probability?o:top,null);
  return best&&best.slot!==undefined?{foe:{kind:'move',slot:best.slot}}:{};
}
export function PlannerPage(props) {
  return <ReactFlowProvider><Canvas {...props}/></ReactFlowProvider>;
}
