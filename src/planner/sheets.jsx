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
export const speedWord={fast:'Faster',slow:'Slower',tie:'Speed tie'};

export function Hp({value,wide}) {
  const v=Math.max(0,Math.min(100,Math.round(value??100)));
  return <span className={'lyne-hp'+(wide?' wide':'')} title={v+'% HP'}><span style={{width:v+'%'}} data-tone={v>50?'high':v>20?'mid':'low'}/></span>;
}

/** Small card for a Pokémon with its marker colour against the current enemy. */
export function MonChip({mon,v,active,onClick,children,label,compact}) {
  const hint=[`${mon.nickname||mon.species} · Lv ${mon.level}`,mon.item,v&&`${v.label} · ${speedWord[v.speed]}`].filter(Boolean).join('\n');
  if(compact)return <div className="mon-chip compact" style={v?{'--verdict':v.color}:undefined} title={hint}>
    <button className="mon-chip-main" onClick={onClick} aria-label={label||mon.species}>
      <Sprite name={mon.species} size={36}/>
      {mon.item && <span className="mon-chip-item"><ItemArt name={mon.item}/></span>}
    </button>{children}
  </div>;
  return <div className="mon-chip" data-active={active||undefined} style={v?{'--verdict':v.color}:undefined} title={hint}>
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
