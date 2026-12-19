import {createPortal} from 'react-dom';
// Information pieces shared by the drawer, the enemy column and the expanded turn view.
import {useMemo,useState} from 'react';
import {damage,matchup,MATCHUP_COLORS} from '../engine';
import {gen,keyOf} from '../catalog';
import {safePokemon} from '../calculator';
import {colorStyle,ItemArt,Sprite} from '../shared';

/** A one-on-one battle, used for markers between any of your Pokémon and any of theirs. */
export const duel=(battle,own,foe)=>({...battle,team:[own],foes:[foe],active:0,opponent:0,liveInfo:undefined});
export function verdict(battle,own,foe) {
  if(!own||!foe)return null;
  try{return matchup(duel(battle,own,foe));}catch{return null;}
}
export const speedMark={fast:'▲',slow:'▼',tie:'='};
export const speedWord={fast:'Faster',slow:'Slower',tie:'Speed tie'};
// Markers like the R&B calculator: the border tells speed, the fill tells the OHKO verdict.
const SPEED_BORDER={fast:'#5fc7ff',tie:'#b26bff',slow:'#111512'};
// Fill like the calculator's box view: left half = what you do to them (green always OHKOs,
// yellow might, dark nothing), right half = what they do to you (red always, orange might).
// Hard counter and walls fill the whole box in blue.
const G='#19c21f', Y='#f2e019', O='#ff8a00', R='#e01010', NONE='#1b211d';
const FILL={counter:['#2f9bff'],wall:['#2a2fe8'],ohko:[G,NONE],maybe:[Y,NONE],danger:[NONE,O],dead:[NONE,R],
  both:[G,R],bothMaybe:[Y,O],winRisk:[G,O],riskWin:[Y,R],neutral:[NONE,NONE],unknown:[NONE,NONE]};
/** Inline style for a marked Pokémon: --mark-border (speed) and --mark-fill (verdict). */
export function markerStyle(v) {
  if(!v)return undefined;
  const fill=FILL[v.code]||FILL.neutral;
  return {'--mark-border':SPEED_BORDER[v.speed]||'#506055',
    '--mark-fill':fill.length===1?fill[0]:`linear-gradient(90deg, ${fill[0]} 50%, ${fill[1]} 50%)`};
}
export function Hp({value,wide}) {
  const v=Math.max(0,Math.min(100,Math.round(value??100)));
  return <span className={'lyne-hp'+(wide?' wide':'')} title={v+'% HP'}><span style={{width:v+'%'}} data-tone={v>50?'high':v>20?'mid':'low'}/></span>;
}

/** Small card for a Pokémon with its marker colour against the current enemy. */
export function MonChip({mon,v,active,onClick,children,label,compact}) {
  const hint=[`${mon.nickname||mon.species} · Lv ${mon.level}`,mon.item,v&&`${v.label} · ${speedWord[v.speed]}`].filter(Boolean).join('\n');
  if(compact)return <div className="mon-chip compact" style={markerStyle(v)} data-marked={v?'':undefined} title={hint}>
    <button className="mon-chip-main" onClick={onClick} aria-label={label||mon.species}>
      <Sprite name={mon.species} size={36}/>
      {mon.item && <span className="mon-chip-item"><ItemArt name={mon.item}/></span>}
    </button>{children}
  </div>;
  return <div className="mon-chip" data-active={active||undefined} style={markerStyle(v)} data-marked={v?'':undefined} title={hint}>
    <button className="mon-chip-main" onClick={onClick} aria-label={label||mon.species}>
      <Sprite name={mon.species} size={40}/>
      <span className="mon-chip-text"><b>{mon.nickname||mon.species}</b><small>Lv {mon.level}{v&&<> · <span data-speed={v.speed}>{speedMark[v.speed]}</span></>}</small><Hp value={mon.hp}/></span>
      {mon.item && <span className="mon-chip-item" title={mon.item}><ItemArt name={mon.item}/></span>}
    </button>
    {children}
  </div>;
}

const typeOf=move=>gen.moves.get(keyOf(move))?.type||'Normal';
/** Readable sheet of a Pokémon: types, ability, item, stats and moves with damage against `target`. */
export function MonSheet({battle,mon,side,odds=[]}) {
  const p=safePokemon(mon);
  const rows=useMemo(()=>mon.moves.map(m=>{if(!m)return null;try{return damage(battle,side,m);}catch{return null;}}),[battle,mon,side]);
  return <div className="mon-sheet">
    <header><Sprite name={mon.species} battle size={64}/><div><b>{mon.nickname||mon.species}</b><span className="muted">Lv {mon.level} · {(p?.types||[]).join(' / ')}</span>
      <span>{mon.ability||'—'}{mon.item&&<> · <ItemArt name={mon.item}/> {mon.item}</>}</span>{mon.status&&<span className="tag">{mon.status}</span>}</div></header>
    {p && <div className="mon-sheet-stats">{['hp','atk','def','spa','spd','spe'].map(k=><span key={k}><small>{k.toUpperCase()}</small>{p.rawStats[k]}</span>)}</div>}
    <ul className="mon-sheet-moves">{mon.moves.map((m,i)=>m && <li key={i} style={colorStyle(typeOf(m))}>
      <span className="move-name">{m}</span>
      <span>{rows[i]&&!rows[i].error&&rows[i].maxPercent>0?`${rows[i].minPercent.toFixed(0)}–${rows[i].maxPercent.toFixed(0)}%`:rows[i]?.category==='Status'?'Status':'—'}</span>
      {odds.length>0 && <span className="muted">{(()=>{const o=odds.find(x=>x.slot===i);return o?Math.round(o.probability*100)+'%':'';})()}</span>}
    </li>)}</ul>
  </div>;
}
export {MATCHUP_COLORS};

const half=(l,r)=>({background:`linear-gradient(90deg,${l} 0 50%,${r} 50% 100%)`});
/** A small "?" that explains what the marker borders and fills mean on hover or focus. */
export function MarkerLegend() {
  const [at,setAt]=useState(null);
  const show=e=>{const r=e.currentTarget.getBoundingClientRect(), below=r.top<480;
    setAt({left:Math.min(window.innerWidth-310,Math.max(10,r.left+r.width/2-150)),...(below?{top:r.bottom+8}:{bottom:window.innerHeight-r.top+8})});};
  const sw=(style,border='#3a463d')=><i className="legend-swatch" style={{...style,borderColor:border}}/>;
  return <span className="marker-legend nodrag" tabIndex={0} aria-label="What the marker colours mean"
    onMouseEnter={show} onFocus={show} onMouseLeave={()=>setAt(null)} onBlur={()=>setAt(null)}>?
    {at && createPortal(<span className="marker-legend-tip" role="tooltip" style={at}>
      <b>Border: speed</b>
      <span>{sw({background:NONE},SPEED_BORDER.fast)} You move first</span>
      <span>{sw({background:NONE},SPEED_BORDER.tie)} Speed tie</span>
      <span>{sw({background:NONE},'#000')} They move first</span>
      <b>Left half: what you do to them</b>
      <span>{sw(half(G,NONE))} You always OHKO</span>
      <span>{sw(half(Y,NONE))} You might OHKO (high rolls)</span>
      <span>{sw(half(NONE,NONE))} No OHKO</span>
      <b>Right half: what they do to you</b>
      <span>{sw(half(NONE,R))} They always OHKO you</span>
      <span>{sw(half(NONE,O))} They might OHKO you</span>
      <span>{sw(half(NONE,NONE))} No OHKO</span>
      <b>Whole box</b>
      <span>{sw({background:FILL.counter[0]})} Hard counter: they need 3+ hits, you OHKO</span>
      <span>{sw({background:FILL.wall[0]})} Walls: they need 3+ hits, you win the trade</span>
    </span>,document.body)}
  </span>;
}
