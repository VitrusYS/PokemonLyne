import {useEffect,useMemo,useRef,useState} from 'react';
import {Background,BackgroundVariant,Controls,MiniMap,Panel,ReactFlow,ReactFlowProvider,useNodesState,useReactFlow} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './planner.css';
import {activeProfile,setPlannerSettings,updateLynes} from '../workspace';
import {exportLibrary,exportLyne,freeSpot,importLibrary,importLyne,moveItem,removeAnnotation,removeTurns,shiftLyne,snap,upsertAnnotation} from '../lyne';
import {PlannerActions,nodeTypes} from './nodes';
import {TrainerPicker} from './TrainerPicker';
import {addLyne,lyneUpdater} from './ops';
import {planFor} from './planFor';
import {openDatabase} from '../storage';
import {chooseFolder,folderHandle,pictureSupport,pictureUrl,savePicture} from '../pictures';

let database;
const db=()=>(database??=openDatabase());
/** Fits a picture into 360×360 at most, keeping its shape. */
function imageSize(file) {
  return new Promise(resolve=>{
    const img=new Image(), url=URL.createObjectURL(file);
    img.onload=()=>{const k=Math.min(1,360/Math.max(img.naturalWidth,img.naturalHeight));resolve({w:Math.round(img.naturalWidth*k),h:Math.round(img.naturalHeight*k)});URL.revokeObjectURL(url);};
    img.onerror=()=>{resolve({w:320,h:220});URL.revokeObjectURL(url);};
    img.src=url;
  });
}

const GRID=24, NONE=[];
const flowId=(lyne,kind,id)=>lyne.id+'|'+kind+'|'+id;
const parseId=id=>{const [lyneId,kind,item]=id.split('|');return {lyneId,kind,item};};

function buildFlow(lynes,selectedLyne,copied) {
  const nodes=[],edges=[];
  for(const l of lynes){
    const sel=l.id===selectedLyne;
    nodes.push({id:flowId(l,'start','start'),type:'start',position:l.start.pos,data:{lyne:l,selected:sel,copied:copied===l.id}});
    const ids=new Set(l.nodes.map(n=>n.id));
    for(const n of l.nodes){
      const id=flowId(l,'turn',n.id), parent=n.parent&&ids.has(n.parent)?flowId(l,'turn',n.parent):flowId(l,'start','start');
      nodes.push({id,type:'turn',position:n.pos??{x:l.start.pos.x+380,y:l.start.pos.y},data:{lyne:l,node:n,selected:sel}});
      edges.push({id:parent+'>'+id,source:parent,target:id,className:n.tag?'tag-'+n.tag:undefined});
    }
    for(const a of l.annotations)nodes.push({id:flowId(l,'note',a.id),type:a.kind,position:a.pos,data:{lyne:l,annotation:a},dragHandle:a.kind==='note'?'.lyne-sticky':undefined});
  }
  return {nodes,edges};
}

function Canvas({ws,update,party,box,setUndo,planFrom,confirm}) {
  const profile=activeProfile(ws), lynes=profile.lynes??NONE, grid=profile.planner?.grid??true;
  const run=ws.profiles.find(p=>p.id===profile.id).attempts.at(-1).run;
  const [selectedLyne,setSelectedLyne]=useState(null),[copied,setCopied]=useState(null);
  const [picker,setPicker]=useState(false),[importing,setImporting]=useState(false),[importText,setImportText]=useState(''),[message,setMessage]=useState('');
  const flow=useMemo(()=>buildFlow(lynes,selectedLyne,copied),[lynes,selectedLyne,copied]);
  const [nodes,setNodes,onNodesChange]=useNodesState(flow.nodes);
  const rf=useReactFlow(), wrapper=useRef(), fileInput=useRef();
  const [folder,setFolder]=useState(null),[folderVersion,setFolderVersion]=useState(0);
  useEffect(()=>{if(pictureSupport())db().then(d=>folderHandle(d,false)).then(h=>h&&setFolder(h)).catch(()=>{});},[]);
  useEffect(()=>{setNodes(old=>{const sel=new Set(old.filter(n=>n.selected).map(n=>n.id));return flow.nodes.map(n=>sel.has(n.id)?{...n,selected:true}:n);});},[flow]);
  const updateLyne=lyneUpdater(update,setUndo), now=()=>Date.now();
  const center=()=>{const r=wrapper.current.getBoundingClientRect();return snap(rf.screenToFlowPosition({x:r.left+r.width/2,y:r.top+r.height/2}),GRID,grid);};
  const targetLyne=()=>selectedLyne&&lynes.some(l=>l.id===selectedLyne)?selectedLyne:lynes.at(-1)?.id;

  const actions={
    rename:(id,name)=>updateLyne(id,l=>({...l,name,updatedAt:now()})),
    planFrom,
    useGameTeam:id=>updateLyne(id,l=>({...l,updatedAt:now(),start:{...l.start,battle:{...l.start.battle,team:structuredClone(party),box:structuredClone(box),active:0}}}),'Team replaced with the game team'),
    exportLyne:lyne=>navigator.clipboard?.writeText(exportLyne(lyne)).then(()=>{setCopied(lyne.id);setTimeout(()=>setCopied(null),2000);}),
    removeLyne:async lyne=>{if(await confirm(`Delete the lyne “${lyne.name}” with ${lyne.nodes.length} planned turns?`,'Delete lyne',true))updateLyne(lyne.id,()=>null,'Lyne deleted');},
    removeTurn:(lyneId,id)=>updateLyne(lyneId,l=>removeTurns(l,id,now()),'Planned turns deleted'),
    saveAnnotation:(lyneId,a)=>updateLyne(lyneId,l=>upsertAnnotation(l,a,now())),
    removeAnnotation:(lyneId,id)=>updateLyne(lyneId,l=>removeAnnotation(l,id,now()),'Note removed'),
    folderVersion,
    pictureFor:async name=>{
      if(!name)return undefined;
      const h=folder??(pictureSupport()?await folderHandle(await db(),false):undefined);
      return h?pictureUrl(h,name):undefined;
    },
    chooseFolder:()=>pickFolder(),
  };
  async function pickFolder() {
    if(!pictureSupport()){setMessage('Pictures need Chrome or Edge (folder access).');return undefined;}
    try{const h=await chooseFolder(await db());setFolder(h);setFolderVersion(v=>v+1);return h;}catch{return undefined;}
  }
  async function addPicture(file) {
    const id=targetLyne();
    if(!id){setMessage('Create a start node first; pictures belong to a lyne.');return;}
    let h=folder??await folderHandle(await db(),true);
    if(!h)h=await pickFolder();
    if(!h)return;
    setFolder(h);
    try{
      const [name,size]=await Promise.all([savePicture(h,file),imageSize(file)]);
      const c=center();
      updateLyne(id,l=>upsertAnnotation(l,{id:crypto.randomUUID(),kind:'image',pos:snap({x:c.x-size.w/2,y:c.y-size.h/2},GRID,grid),size,file:name,text:file.name},now()));
    }catch{setMessage('The picture could not be saved in the folder.');}
  }
  function addAnnotation(kind) {
    const id=targetLyne();
    if(!id){setMessage('Create a start node first; notes belong to a lyne.');return;}
    // Each new note lands a little below the previous one so they never cover each other.
    const n=lynes.find(l=>l.id===id).annotations.length, c=center();
    updateLyne(id,l=>upsertAnnotation(l,{id:crypto.randomUUID(),kind,pos:snap({x:c.x+(n%4)*40,y:c.y+(n%4)*110},GRID,grid),text:''},now()));
  }
  function pick(trainer) {
    setPicker(false);
    let created;
    update(w=>{const r=addLyne(w,{name:trainer.name,trainerId:trainer.id,battle:planFor(trainer,party,box)});created=r.lyne;return r.ws;});
    if(created){setSelectedLyne(created.id);setTimeout(()=>rf.setCenter(created.start.pos.x+300,created.start.pos.y+120,{zoom:1,duration:500}),50);}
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

  return <PlannerActions.Provider value={actions}>
    <div className="planner-canvas" ref={wrapper}>
      <ReactFlow nodes={nodes} edges={flow.edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onNodeDragStop={onDragStop}
        onNodeClick={(_,n)=>setSelectedLyne(parseId(n.id).lyneId)} snapToGrid={grid} snapGrid={[GRID,GRID]}
        nodesConnectable={false} minZoom={0.15} maxZoom={2} fitView fitViewOptions={{padding:0.2,maxZoom:1}} className="dark" proOptions={{hideAttribution:false}}
        deleteKeyCode={null}>
        <Background variant={grid?BackgroundVariant.Dots:BackgroundVariant.Lines} gap={GRID} size={1.4} color={grid?'#4a554d':'#2b322d'}/>
        <Controls showInteractive={false}/>
        <MiniMap pannable zoomable nodeColor={n=>n.type==='start'?'#8fd16a':n.type==='turn'?'#5fb3e8':'#e8d35f'} maskColor="rgba(20,24,21,.7)"/>
        <Panel position="top-left" className="planner-toolbar">
          <button className="primary" onClick={()=>setPicker(true)}>New start node</button>
          <button onClick={()=>addAnnotation('note')}>Add note</button>
          <button onClick={()=>addAnnotation('text')}>Add text</button>
          <button onClick={()=>pictureSupport()?fileInput.current.click():setMessage('Pictures need Chrome or Edge (folder access).')}
            title={folder?'Saved in folder “'+folder.name+'”':'You will be asked for a folder to keep pictures in'}>Add picture</button>
          <input ref={fileInput} type="file" accept="image/*" hidden onChange={e=>{const f=e.target.files?.[0];if(f)addPicture(f);e.target.value='';}}/>
          <label className="toggle"><input type="checkbox" checked={grid} onChange={e=>update(w=>setPlannerSettings(w,profile.id,{grid:e.target.checked}))}/>Snap to grid</label>
          <button onClick={()=>setImporting(v=>!v)} aria-expanded={importing}>Import</button>
          <button onClick={downloadLibrary} disabled={!lynes.length}>Export all</button>
          {pictureSupport() && <button className="minimal" onClick={pickFolder} title="Folder for pictures on the canvas">{folder?'Pictures: '+folder.name:'Picture folder…'}</button>}
          {message && <span className="muted planner-message" role="status">{message}<button className="minimal" aria-label="Dismiss" onClick={()=>setMessage('')}>✕</button></span>}
        </Panel>
        <Panel position="top-center" className="planner-import" data-open={importing||undefined} aria-hidden={!importing}>
          <textarea rows={3} placeholder="Paste a shared lyne (LYNE2:… or LYNE1:…)" value={importText} onChange={e=>setImportText(e.target.value)} inert={!importing||undefined}/>
          <div className="row-end" inert={!importing||undefined}>
            <label className="button minimal">Choose file…<input type="file" accept=".json,.txt,application/json,text/plain" hidden onChange={async e=>{const f=e.target.files?.[0];if(f)doImport(await f.text());e.target.value='';}}/></label>
            <button className="primary" disabled={!importText.trim()} onClick={()=>doImport(importText)}>Import</button>
          </div>
        </Panel>
        {!lynes.length && <Panel position="top-center" className="planner-empty"><p>No lynes yet.</p><button className="primary" onClick={()=>setPicker(true)}>Pick a trainer to start</button></Panel>}
      </ReactFlow>
      <TrainerPicker run={run} open={picker} onPick={pick} onClose={()=>setPicker(false)}/>
    </div>
  </PlannerActions.Provider>;
}

/** The lyne planner: a full-tab canvas of fight plans for the active profile. */
export function PlannerPage(props) {
  return <ReactFlowProvider><Canvas {...props}/></ReactFlowProvider>;
}
