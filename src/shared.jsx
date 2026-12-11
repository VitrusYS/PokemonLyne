import {useEffect,useState} from 'react';
import {trimmed} from './trim';
import {storageSpriteId,pokemonSpriteUrl} from './sprites';
import {trainerSpriteUrl} from './trainerSprites';
import {TYPE_COLORS} from './typeColors';
import {genderOf,GENDER_SIGNS} from './gender';

export const pathFor=(page,id,sub)=>'#/'+page+(id ? '/'+encodeURIComponent(id) : '')+(id&&sub ? '/'+encodeURIComponent(sub) : '');
// PokéAPI sprites straight from GitHub. jsDelivr's GitHub mirror fails for files it has not
// cached, because the sprite repository is larger than its size limit.
const spriteBase='https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/';
/** Image candidates in order; the next one is tried when an image fails to load. */
export function spriteCandidates(name,battle=false) {
  const id=storageSpriteId(name), list=[];
  // Cosmetic forms without an icon of their own (e.g. Shellos-East): the form's icon, then the base Pokémon's.
  const dash=name.indexOf('-'), baseId=!id&&dash>0?storageSpriteId(name.slice(0,dash)):undefined;
  if(baseId&&!battle){
    const form=name.slice(dash+1).toLowerCase().replace(/[^a-z0-9-]/g,'');
    list.push(spriteBase+'pokemon/versions/generation-vii/icons/'+baseId+'-'+form+'.png');
    list.push(spriteBase+'pokemon/versions/generation-vii/icons/'+baseId+'.png');
  }
  if(baseId&&battle)list.push(spriteBase+'pokemon/'+baseId+'.png');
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
/** Small: box icon, trimmed and fitted to a square. `battle`: bigger battle sprite. `size` in px. */
export function Sprite({name,battle=false,size}) {
  const candidates=spriteCandidates(name,battle);
  const [state,setState]=useState({key:'',index:0,url:null});
  const key=name+'|'+battle;
  const index=state.key===key?state.index:0;
  useEffect(()=>{
    let live=true;
    (async()=>{
      for(let i=index;i<candidates.length;i++){
        const url=await trimmed(candidates[i]);
        if(!live)return;
        if(url){setState({key,index:i,url});return;}
      }
      if(live)setState({key,index:candidates.length,url:null});
    })();
    return()=>{live=false;};
  },[key]);
  const url=state.key===key?state.url:null, missing=state.key===key&&state.index>=candidates.length;
  return <span className={'sprite'+(battle?' portrait':'')} role="img" aria-label={name} title={name} style={size?{'--sprite-size':size+'px'}:undefined}>
    {url ? <img src={url} alt=""/> : missing && <span aria-hidden="true">{name.slice(0,2)}</span>}
  </span>;
}
/** Trainer picture, trimmed to the figure and fitted to a square (size from --art-size). */
export function TrainerArt({name}) {
  const src=trainerSpriteUrl(name);
  const [url,setUrl]=useState(null);
  useEffect(()=>{
    let live=true;setUrl(null);
    if(src)trimmed(src).then(u=>{if(live)setUrl(u||'');});
    return()=>{live=false;};
  },[src]);
  if(!src||url==='')return null;
  return <span className="trainer-art" aria-hidden="true">{url&&<img alt="" src={url}/>}</span>;
}
export function ItemArt({name}) {
  return name && <img className="item-art" alt="" loading="lazy" src={spriteBase+'items/'+name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.png'}
    onError={e=>e.currentTarget.hidden=true}/>;
}
export const colorStyle = type => ({'--move-color':TYPE_COLORS[type]||TYPE_COLORS.Normal});
export const Heading = ({title,children}) => <header className="page-heading"><h1>{title}</h1><div>{children}</div></header>;
/** ♂ or ♀ after a name when the gender is known; nothing for genderless or unknown. */
export function GenderSign({mon}) {
  const g=genderOf(mon);
  return g&&g!=='N'&&<span className="gender-sign" title={g==='M'?'Male':'Female'}>{GENDER_SIGNS[g]}</span>;
}
export function Tags({items}) {
  return items.some(Boolean) && <div className="tags">{items.filter(Boolean).map((v,i)=><span key={i}>{v}</span>)}</div>;
}
