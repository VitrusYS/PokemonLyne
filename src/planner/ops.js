import {activeProfile,currentAttempt,updateLynes} from '../workspace';
import {addTurns,createLyne,freeSpot,patchTurn,removeTurns} from '../lyne';

/** The lyne used for a fight key in the current attempt: the newest loaded one for that trainer/key. */
export function lyneForKey(ws,key) {
  const profile=activeProfile(ws), loaded=new Set(currentAttempt(ws).run.loadedLynes??[]);
  const lynes=profile.lynes??[];
  return lynes.find(l=>l.id===key) || lynes.filter(l=>loaded.has(l.id)&&l.trainerId===key).sort((a,b)=>b.updatedAt-a.updatedAt)[0];
}

/**
 * Changes one lyne of the active profile. With a label, the previous version can be restored
 * from the undo toast (a deleted lyne comes back at its old place).
 */
export function lyneUpdater(update,setUndo) {
  return (id,fn,label)=>update(w=>{
    const profile=activeProfile(w), list=profile.lynes??[], index=list.findIndex(l=>l.id===id), old=list[index];
    if(!old)return w;
    const changed=fn(old);
    if(changed===old)return w;
    if(label)setUndo({label,restore:ws=>updateLynes(ws,profile.id,ls=>{
      const rest=ls.filter(l=>l.id!==id);
      return [...rest.slice(0,index),old,...rest.slice(index)];
    })});
    return updateLynes(w,profile.id,ls=>changed?ls.map(l=>l.id===id?changed:l):ls.filter(l=>l.id!==id));
  });
}

/** Editing callbacks for the turns of one lyne (used under fights and in the calculator). */
export const lyneEditor=(updateLyne,lyneId)=>({
  patch:(id,patch)=>lyneId&&updateLyne(lyneId,l=>patchTurn(l,id,patch,Date.now())),
  remove:id=>lyneId&&updateLyne(lyneId,l=>removeTurns(l,id,Date.now()),'Planned turns deleted'),
});

/** Adds a new lyne to the active profile, below the others, loaded into the current attempt. */
export function addLyne(w,{name,trainerId,battle,id=crypto.randomUUID(),pos}) {
  const profile=activeProfile(w), attempt=currentAttempt(w);
  const lyne=createLyne({id,name,trainerId,battle,pos:pos??freeSpot(profile.lynes??[]),now:Date.now()});
  let next=updateLynes(w,profile.id,ls=>[...ls,lyne]);
  next={...next,profiles:next.profiles.map(p=>p.id!==profile.id?p:{...p,attempts:p.attempts.map(a=>a.id!==attempt.id?a:{...a,run:{...a.run,loadedLynes:[...(a.run.loadedLynes??[]),lyne.id]}})})};
  return {ws:next,lyne};
}
export const appendTurns=(lyne,nodes)=>addTurns(lyne,nodes.map(n=>({...n,parent:n.parent??'start'})),Date.now());
