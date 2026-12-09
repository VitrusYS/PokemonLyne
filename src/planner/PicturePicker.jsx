import {useEffect,useRef,useState} from 'react';
import {folderPictures,pictureLink,pictureSupport} from '../pictures';

/**
 * Where a picture comes from: a file from anywhere (kept inside the app), a web link, or,
 * when a picture folder is chosen, a scrollable gallery of that folder.
 */
export function PicturePicker({folder,onFile,onLink,onFolderPicture,onChooseFolder,onClose}) {
  const fileInput=useRef(null);
  const [link,setLink]=useState(''), [error,setError]=useState('');
  const [items,setItems]=useState(null);
  useEffect(()=>{
    const key=e=>{if(e.key==='Escape')onClose();};
    window.addEventListener('keydown',key);
    return()=>window.removeEventListener('keydown',key);
  },[onClose]);
  // Gallery thumbnails: object URLs made once per folder and released on close.
  useEffect(()=>{
    if(!folder){setItems(null);return;}
    let live=true; const made=[];
    setItems(undefined);
    folderPictures(folder).then(async list=>{
      const out=[];
      for(const p of list){
        try{const url=URL.createObjectURL(await (await folder.getFileHandle(p.name)).getFile());made.push(url);out.push({...p,url});}catch{}
        if(!live)break;
      }
      if(live)setItems(out);
    }).catch(()=>live&&setItems([]));
    return()=>{live=false;made.forEach(u=>URL.revokeObjectURL(u));};
  },[folder]);
  const addLink=()=>{
    const url=pictureLink(link);
    if(!url){setError('That is not a web link (it should start with https://).');return;}
    onLink(url);
  };
  return <div className="picture-picker-backdrop" onPointerDown={e=>{if(e.target===e.currentTarget)onClose();}}>
    <section className="picture-picker" role="dialog" aria-label="Add a picture">
      <header><h2>Add a picture</h2><button className="minimal" aria-label="Close" onClick={onClose}>✕</button></header>
      <div className="picture-picker-row">
        <button className="primary" onClick={()=>fileInput.current.click()}>Pick a file…</button>
        <input ref={fileInput} type="file" accept="image/*" hidden onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)onFile(f);}}/>
        <span className="muted">Any picture or GIF on your computer. It is kept inside the app.</span>
      </div>
      <form className="picture-picker-row" onSubmit={e=>{e.preventDefault();addLink();}}>
        <input type="text" inputMode="url" placeholder="https://… link to a picture or GIF" value={link} onChange={e=>{setLink(e.target.value);setError('');}} aria-label="Picture link"/>
        <button type="submit" disabled={!link.trim()}>Add link</button>
      </form>
      {error && <p className="picture-picker-error" role="alert">{error}</p>}
      <p className="muted picture-picker-tip">Tip: you can also paste a picture (Ctrl+V) or drop one onto the canvas.</p>
      {pictureSupport() && <div className="picture-gallery-block">
        <div className="picture-picker-row">
          <b>{folder?'Folder “'+folder.name+'”':'Picture folder'}</b>
          <button onClick={onChooseFolder}>{folder?'Change folder':'Choose a folder…'}</button>
        </div>
        {!folder && <p className="muted">Choose a folder to browse its pictures here.</p>}
        {folder && items===undefined && <p className="muted">Loading pictures…</p>}
        {folder && items?.length===0 && <p className="muted">No pictures in this folder yet.</p>}
        {items?.length>0 && <ul className="picture-gallery">{items.map(p=><li key={p.name}>
          <button title={p.name} onClick={()=>onFolderPicture(p.name)}><img src={p.url} alt={p.name} loading="lazy"/></button>
        </li>)}</ul>}
      </div>}
    </section>
  </div>;
}
