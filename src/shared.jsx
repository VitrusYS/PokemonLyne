import {useState} from 'react';
import {storageSpriteId,pokemonSpriteUrl} from './sprites';
import {trainerSpriteUrl} from './trainerSprites';
import {TYPE_COLORS} from './typeColors';

const pokemonArt='https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/pokemon/';
export const pathFor=(page,id)=>'#/'+page+(id ? '/'+encodeURIComponent(id) : '');
export function Sprite({name,battle=false}) {
  const [failed,setFailed]=useState('');
  const id=storageSpriteId(name);
  const icon=id ? (id<=809 ? 'versions/generation-vii/icons/' : 'versions/generation-viii/sword-shield/icons/')+id+'.png' : '';
  const src=battle ? (id ? pokemonArt+id+'.png' : pokemonSpriteUrl(name)) : icon && pokemonArt+icon;
  return <span className={'sprite'+(battle?' portrait':'')} role="img" aria-label={name} title={name}>
    {src && failed!==src ? <img loading="lazy" src={src} alt="" onError={()=>setFailed(src)}/> : <span aria-hidden="true">{name.slice(0,2)}</span>}
  </span>;
}
export function TrainerArt({name}) {
  const src=trainerSpriteUrl(name);
  return src ? <img className="trainer-art" alt="" loading="lazy" src={src} onError={e=>e.currentTarget.hidden=true}/> : null;
}
export function ItemArt({name}) {
  return name && <img className="item-art" alt="" loading="lazy" src={pokemonArt.replace('/pokemon/','/items/')+name.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.png'}
    onError={e=>e.currentTarget.hidden=true}/>;
}
export const colorStyle = type => ({'--move-color':TYPE_COLORS[type]||TYPE_COLORS.Normal});
export const Heading = ({title,children}) => <header className="page-heading"><h1>{title}</h1><div>{children}</div></header>;
export function Tags({items}) {
  return items.some(Boolean) && <div className="tags">{items.filter(Boolean).map((v,i)=><span key={i}>{v}</span>)}</div>;
}
