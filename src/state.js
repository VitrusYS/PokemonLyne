import {useCallback, useEffect, useRef, useState} from 'react';
import {ConflictError, loadWorkspace, openDatabase, saveWorkspace} from './storage';
import {initialWorkspace,migrateLines} from './workspace';
import {trainers} from './catalog';
import {importLiveSnapshot} from './live';
import {LiveObservationQueue} from './liveJournal';

// Workspace store: applies updates synchronously to a ref so rapid live observations and
// clicks never overwrite each other, then saves the result to IndexedDB shortly after.
export function useWorkspace() {
  const ref=useRef(null), saved=useRef({ws:undefined,rev:0}), db=useRef(null), timer=useRef(null), blocked=useRef(false);
  const [ws,setWs]=useState(null);
  const [status,setStatus]=useState({error:'',notice:''});
  const flush=useCallback(async()=>{
    clearTimeout(timer.current);timer.current=null;
    const next=ref.current;
    if(!db.current||blocked.current||!next||next===saved.current.ws)return;
    try{
      const rev=await saveWorkspace(db.current,next,saved.current.ws,saved.current.rev);
      saved.current={ws:next,rev};
      setStatus(s=>s.error?{...s,error:''}:s);
    }catch(error){
      if(error instanceof ConflictError)blocked.current=true;
      setStatus(s=>({...s,error:error instanceof ConflictError?error.message:'Could not save changes in this browser. Export a backup to keep your work.'}));
    }
  },[]);
  useEffect(()=>{
    let cancelled=false;
    (async()=>{
      try{
        db.current=await openDatabase();
        const loaded=await loadWorkspace(db.current,localStorage);
        if(cancelled)return;
        const before=loaded.ws;
        loaded.ws=migrateLines(loaded.ws,{
          battleFor:(key,nodes)=>nodes.find(n=>!nodes.some(m=>m.id===n.parent))?.battle||nodes[0].battle,
          nameFor:key=>trainers.find(t=>t.id===key)?.name||(key.startsWith('wild:')?'Wild '+key.slice(5):'Battle plan'),
          trainerIdFor:key=>trainers.some(t=>t.id===key)?key:undefined,
          newId:()=>crypto.randomUUID(),now:Date.now(),
        });
        if(loaded.ws!==before)loaded.fullWrite=true;
        saved.current={ws:loaded.rev&&!loaded.fullWrite?loaded.ws:undefined,rev:loaded.rev};
        ref.current=loaded.ws;setWs(loaded.ws);
        if(loaded.migrated)setStatus(s=>({...s,notice:'Your earlier run was moved into profile “Main”.'}));
        if(!loaded.rev||loaded.fullWrite)flush();
      }catch{
        const fallback=initialWorkspace();
        ref.current=fallback;setWs(fallback);
        setStatus({error:'Browser storage is unavailable. Changes in this tab will not be kept; export a backup before closing.',notice:''});
      }
    })();
    const hidden=()=>{if(document.visibilityState==='hidden')flush();};
    document.addEventListener('visibilitychange',hidden);
    return()=>{cancelled=true;document.removeEventListener('visibilitychange',hidden);};
  },[flush]);
  const update=useCallback(fn=>{
    if(!ref.current)return;
    const next=fn(ref.current);
    if(next===ref.current)return;
    ref.current=next;setWs(next);
    if(!timer.current)timer.current=setTimeout(flush,400);
  },[flush]);
  /** Replaces everything (backup restore) and writes it at once. */
  const replace=useCallback(async next=>{
    ref.current=next;setWs(next);
    saved.current={ws:undefined,rev:saved.current.rev};
    await flush();
  },[flush]);
  const dismissNotice=useCallback(()=>setStatus(s=>({...s,notice:''})),[]);
  return {ws,update,replace,status,dismissNotice};
}

export function useBridge(enabled) {
  const [feed,setFeed]=useState({label:'Disconnected',state:null});
  const journal=useRef(null);
  useEffect(() => {
    if (!enabled) {setFeed({label:'Disconnected',state:null});return;}
    setFeed({label:'Connecting',state:null});
    journal.current=new LiveObservationQueue();
    let events, retry, stopped=false, wait=1000;
    // Browsers give up on an event stream for good when the first answer is an error (e.g. the
    // bridge is still starting), so the connection is reopened by hand, a little slower each time.
    const open=()=>{
      events=new EventSource('/bridge/v1/events');
      events.addEventListener('state',event=>{
        wait=1000;
        try {
          const envelope=JSON.parse(event.data);
          if (envelope.apiVersion !== 1) throw new Error('Unsupported bridge response');
          // Recording and the live view fail separately: a broken observation buffer only loses
          // recorded turns, it doesn't hide a readable current state.
          try {
            if(envelope.connection==='live') journal.current.push(envelope.snapshot);
            else if(envelope.observationSnapshot) journal.current.push(envelope.observationSnapshot);
          } catch {}
          setFeed({label:envelope.connection==='live'?'Connected':envelope.connection,
            state:envelope.connection==='live'?importLiveSnapshot(envelope.snapshot):null});
        } catch {setFeed({label:'Invalid bridge response',state:null});}
      });
      events.onerror=()=>{
        setFeed({label:'Bridge unavailable',state:null});
        if(events.readyState===EventSource.CLOSED&&!stopped){
          clearTimeout(retry);
          retry=setTimeout(open,wait);
          wait=Math.min(wait*2,15000);
        }
      };
    };
    open();
    return ()=>{stopped=true;clearTimeout(retry);events?.close();};
  },[enabled]);
  return {...feed,drainObservations:()=>journal.current?.drain()||[]};
}
