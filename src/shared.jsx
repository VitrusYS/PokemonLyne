import {useState} from 'react';
import {storageSpriteId,pokemonSpriteUrl} from './sprites';
import {trainerSpriteUrl} from './trainerSprites';
import {TYPE_COLORS} from './typeColors';

export const pathFor=(page,id)=>'#/'+page+(id ? '/'+encodeURIComponent(id) : '');
// PokéAPI sprites straight from GitHub. jsDelivr's GitHub mirror fails for files it has not
// cached, because the sprite repository is larger than its size limit.
const spriteBase='https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/';
/** Image candidates in order; the next one is tried when an image fails to load. */
export function spriteCandidates(name,battle=false) {
  const id=storageSpriteId(name), list=[];
  if(id){
    if(!battle){
      if(id<=809||id>=10000)list.push(spriteBase+'pokemon/versions/generation-vii/icons/'+id+'.png');
      list.push(spriteBase+'pokemon/versions/generation-viii/sword-shield/icons/'+id+'.png');
    }
    list.push(spriteBase+'pokemon/'+id+'.png');
  }
  list.push(pokemonSpriteUrl(name));
  return [...new Set(list)];
}
export function Sprite({name,battle=false}) {
  const candidates=spriteCandidates(name,battle);
  const [failed,setFailed]=useState({name,count:0});
  const count=failed.name===name?failed.count:0;
  const src=candidates[count];
  return <span className={'sprite'+(battle?' portrait':'')} role="img" aria-label={name} title={name}>
    {src ? <img loading="lazy" src={src} alt="" onError={()=>setFailed({name,count:count+1})}/> : <span aria-hidden="true">{name.slice(0,2)}</span>}
  </span>;
}
export function TrainerArt({name}) {
  const src=trainerSpriteUrl(name);
  return src ? <img className="trainer-art" alt="" loading="lazy" src={src} onError={e=>e.currentTarget.hidden=true}/> : null;
}
export function ItemArt({name}) {
  return name && <img className="item-art" alt="" loading="lazy" src={spriteBase+'items/'+name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.png'}
    onError={e=>e.currentTarget.hidden=true}/>;
}
export const colorStyle = type => ({'--move-color':TYPE_COLORS[type]||TYPE_COLORS.Normal});
export const Heading = ({title,children}) => <header className="page-heading"><h1>{title}</h1><div>{children}</div></header>;
export function Tags({items}) {
  return items.some(Boolean) && <div className="tags">{items.filter(Boolean).map((v,i)=><span key={i}>{v}</span>)}</div>;
}
