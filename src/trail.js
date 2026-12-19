// The pages you came through in this tab, so "Back" returns to exactly where you were:
// the page, its scroll position and any view it remembered (e.g. the timeline's position).
import {useEffect,useState} from 'react';

const KEY='pokemon-lyne-trail';
const read=()=>{try{return JSON.parse(sessionStorage.getItem(KEY))||[];}catch{return [];}};
const write=trail=>{try{sessionStorage.setItem(KEY,JSON.stringify(trail.slice(-50)));}catch{}};
const here=()=>window.location.hash||'#/overview';

/** Called on every page change: going back pops the trail, anything else adds to it. */
export function recordVisit() {
  const trail=read(), hash=here();
  if(trail.length>1&&trail[trail.length-2].hash===hash){trail.pop();write(trail);return trail[trail.length-1];}
  if(trail.at(-1)?.hash!==hash)trail.push({hash,scroll:0,views:{}});
  write(trail);
  return null;
}
/** Remembers something about the current page (scroll, a view) for when you come back to it. */
export function remember(key,value) {
  const trail=read();
  if(!trail.length||trail.at(-1).hash!==here())return;
  if(key==='scroll')trail.at(-1).scroll=value;else trail.at(-1).views={...trail.at(-1).views,[key]:value};
  write(trail);
}
/** What this page remembered last time, if you came back to it. */
export const recall=key=>{const top=read().at(-1);return top?.hash===here()?(key==='scroll'?top.scroll:top.views?.[key]):undefined;};
export const previous=()=>{const t=read();return t.length>1?t[t.length-2]:null;};

/** The page before this one, updated on every page change. */
export function usePrevious(page) {
  const [prev,setPrev]=useState(previous);
  useEffect(()=>{setPrev(previous());},[page]);
  return prev;
}
