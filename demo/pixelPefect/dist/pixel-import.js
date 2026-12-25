/* Area-weighted block averaging followed by a weighted median-cut palette. */
(function(root){
'use strict';
function pixelate(data,width,height,maxColors=8){
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||data.length!==width*height*4)throw Error('Dimensions invalides');
  const limit=Math.max(2,Math.min(16,Math.floor(Number(maxColors))||8));
  const size=64,scale=Math.min(size/width,size/height),drawW=width*scale,drawH=height*scale,offsetX=(size-drawW)/2,offsetY=(size-drawH)/2;
  const samples=Array(size*size).fill(null);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    // Each target pixel integrates the source rectangle that it covers.
    const left=Math.max(0,(x-offsetX)/scale),right=Math.min(width,(x+1-offsetX)/scale);
    const top=Math.max(0,(y-offsetY)/scale),bottom=Math.min(height,(y+1-offsetY)/scale);
    if(right<=left||bottom<=top)continue;
    let red=0,green=0,blue=0,alpha=0;
    for(let sy=Math.floor(top);sy<Math.ceil(bottom);sy++)for(let sx=Math.floor(left);sx<Math.ceil(right);sx++){
      const weight=(Math.min(right,sx+1)-Math.max(left,sx))*(Math.min(bottom,sy+1)-Math.max(top,sy));
      const i=(sy*width+sx)*4,a=data[i+3]/255*weight;
      alpha+=a;red+=data[i]*a;green+=data[i+1]*a;blue+=data[i+2]*a;
    }
    // Binary transparency matches the editor's transparent-or-hex pixel model.
    if(alpha*scale*scale>=.5)samples[y*size+x]=[Math.round(red/alpha),Math.round(green/alpha),Math.round(blue/alpha)];
  }
  const histogram=new Map();
  for(const rgb of samples){if(!rgb)continue;const key=rgb.join(',');if(histogram.has(key))histogram.get(key).weight++;else histogram.set(key,{rgb,weight:1});}
  const measure=items=>{const ranges=[0,1,2].map(c=>Math.max(...items.map(v=>v.rgb[c]))-Math.min(...items.map(v=>v.rgb[c])));return {items,ranges,weight:items.reduce((sum,v)=>sum+v.weight,0)};};
  const boxes=histogram.size?[measure([...histogram.values()])]:[];
  while(boxes.length<limit){
    let index=-1,score=-1;
    boxes.forEach((box,i)=>{const value=Math.max(...box.ranges)*box.weight;if(box.items.length>1&&value>score){index=i;score=value;}});
    if(index<0)break;
    const box=boxes[index],channel=box.ranges.indexOf(Math.max(...box.ranges));
    const sorted=[...box.items].sort((a,b)=>a.rgb[channel]-b.rgb[channel]);
    let total=0,cut=1;
    for(let i=0;i<sorted.length-1;i++){total+=sorted[i].weight;cut=i+1;if(total>=box.weight/2)break;}
    boxes.splice(index,1,measure(sorted.slice(0,cut)),measure(sorted.slice(cut)));
  }
  const palette=boxes.map(box=>[0,1,2].map(c=>Math.round(box.items.reduce((sum,v)=>sum+v.rgb[c]*v.weight,0)/box.weight)));
  const hex=rgb=>'#'+rgb.map(v=>v.toString(16).padStart(2,'0')).join('');
  const pixels=samples.map(rgb=>{if(!rgb)return null;let best=palette[0],distance=Infinity;for(const candidate of palette){const d=rgb.reduce((sum,v,c)=>sum+(v-candidate[c])**2,0);if(d<distance){distance=d;best=candidate;}}return hex(best);});
  return {pixels,palette:[...new Set(pixels.filter(Boolean))]};
}
if(typeof module!=='undefined'&&module.exports)module.exports={pixelate};else root.PixelImport={pixelate};
})(typeof globalThis!=='undefined'?globalThis:this);
