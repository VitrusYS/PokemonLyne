import {useEffect, useRef, useState} from 'react';
import {importLiveSnapshot} from './live';
import {LiveObservationQueue} from './liveJournal';

const runKey='pokemon-lyne-v2.run';
export const initialRun = {cursor:0,wins:{},visited:{},claims:{},collected:{},party:[],box:[],enabledMethods:{},lines:{},recorded:{},useLive:false};

export function useRun() {
  const [run, setRun] = useState(() => {
    try {
      const saved=JSON.parse(localStorage.getItem(runKey));
      return saved && typeof saved==='object' ? {...initialRun,...saved} : initialRun;
    } catch { return initialRun; }
  });
  const [storageError,setStorageError]=useState('');
  useEffect(() => {
    try { localStorage.setItem(runKey, JSON.stringify(run)); setStorageError(''); }
    catch { setStorageError('Could not save changes locally.'); }
  },[run]);
  return [run,setRun,storageError];
}

export function useBridge(enabled) {
  const [feed,setFeed]=useState({label:'Disconnected',state:null});
  const journal=useRef(null);
  useEffect(() => {
    if (!enabled) {setFeed({label:'Disconnected',state:null});return;}
    setFeed({label:'Connecting',state:null});
    journal.current=new LiveObservationQueue();
    const events=new EventSource('/bridge/v1/events');
    events.addEventListener('state',event=>{
      try {
        const envelope=JSON.parse(event.data);
        if (envelope.apiVersion !== 1) throw new Error('Unsupported bridge response');
        if(envelope.connection==='live') journal.current.push(envelope.snapshot);
        else if(envelope.observationSnapshot) journal.current.push(envelope.observationSnapshot);
        setFeed({label:envelope.connection==='live'?'Connected':envelope.connection,
          state:envelope.connection==='live'?importLiveSnapshot(envelope.snapshot):null});
      } catch {setFeed({label:'Invalid bridge response',state:null});}
    });
    events.onerror=()=>setFeed({label:'Bridge unavailable',state:null});
    return ()=>events.close();
  },[enabled]);
  return {...feed,drainObservations:()=>journal.current?.drain()||[]};
}
