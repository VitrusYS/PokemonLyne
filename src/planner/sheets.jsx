// Information pieces shared by the drawer, the enemy column and the expanded turn view.
import {useMemo} from 'react';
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
// Markers like the R&B calculator: the border tells speed, the fill tells the OHKO verdict.
const SPEED_BORDER={fast:'#5fc7ff',tie:'#b26bff',slow:'#111512'};
const C=MATCHUP_COLORS;
// Verdicts about both sides are split in two colours (yours / theirs), like the calculator's legend.
const FILL={counter:[C.counter],wall:[C.wall],ohko:[C.ohko],maybe:[C.maybe],danger:[C.danger],dead:[C.dead],
  both:['#5fcf45','#e05555'],bothMaybe:['#e3d951','#efa354'],winRisk:['#5fcf45','#efa354'],riskWin:['#e3d951','#e05555']};
/** Inline style for a marked Pokémon: --mark-border (speed) and --mark-fill (verdict). */
export function markerStyle(v) {
  if(!v)return undefined;
  const fill=FILL[v.code], tint=c=>`color-mix(in srgb, ${c} 55%, #1b211d)`;
  return {'--mark-border':SPEED_BORDER[v.speed]||'#506055',
    '--mark-fill':!fill?'var(--surface)':fill.length===1?tint(fill[0]):`linear-gradient(90deg, ${tint(fill[0])} 50%, ${tint(fill[1])} 50%)`};
}
export const speedWord={fast:'Faster',slow:'Slower',tie:'Speed tie'};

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
