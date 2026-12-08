// Box icons carry a lot of transparent space, and different icon sets frame Pokémon differently.
// Trimming to the visible pixels lets every icon fill its square the same way.
const cache=new Map();
/** Resolves to a data URL of the image without its transparent border, or the source if that fails. */
export function trimmed(src) {
  if(!cache.has(src))cache.set(src,new Promise(resolve=>{
    const img=new Image();
    img.crossOrigin='anonymous';
    img.onload=()=>{
      try{
        const {naturalWidth:w,naturalHeight:h}=img, canvas=document.createElement('canvas');
        canvas.width=w;canvas.height=h;
        const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
        const data=ctx.getImageData(0,0,w,h).data;
        let x0=w,y0=h,x1=-1,y1=-1;
        for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(data[(y*w+x)*4+3]>8){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;}
        if(x1<0)return resolve(src);
        const out=document.createElement('canvas');out.width=x1-x0+1;out.height=y1-y0+1;
        out.getContext('2d').drawImage(canvas,x0,y0,out.width,out.height,0,0,out.width,out.height);
        resolve(out.toDataURL());
      }catch{resolve(src);}
    };
    // A site that doesn't allow reading its pixels fails the cross-origin load; show the image untrimmed.
    img.onerror=()=>{const plain=new Image();plain.onload=()=>resolve(src);plain.onerror=()=>resolve(null);plain.src=src;};
    img.src=src;
  }));
  return cache.get(src);
}
