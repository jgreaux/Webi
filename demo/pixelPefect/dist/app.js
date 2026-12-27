'use strict';
const $=id=>document.getElementById(id), colors=['#f3ecd6','#dfcfad','#b7ae91','#827d67','#515743','#303b30','#e6c47b','#c49853','#a76b40','#79462e','#503226','#302725','#d69e94','#b76766','#884b5c','#583d52','#cde493','#a9c65b','#718d43','#49663c','#95c5c1','#609b9d','#436b80','#334559'];
const blank=()=>Array(4096).fill(null), layer=(name,pixels=blank())=>({name,pixels,visible:true,opacity:100});
function demo(kind){const p=blank();const rect=(x,y,w,h,c)=>{for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)if(i>=0&&j>=0&&i<64&&j<64)p[j*64+i]=c;};const outline='#303b30',green='#a9c65b',light='#cde493',dark='#718d43';if(kind<2){const d=kind?2:0;rect(22,49,9,4,outline);rect(35,49,9,4,outline);rect(23,45,7,5,dark);rect(36,45,7,5,dark);rect(18,25+d,30,23-d,outline);rect(16,29+d,34,14,outline);rect(19,25+d,28,19,green);rect(21,22+d,24,5,green);rect(24,20+d,18,5,light);rect(20,29+d,26,12,green);rect(19,39,28,5,dark);rect(23,26+d,5,5,light);rect(22,32+d,5,6,outline);rect(38,32+d,5,6,outline);rect(23,32+d,2,2,'#f3ecd6');rect(39,32+d,2,2,'#f3ecd6');rect(29,40+d,7,2,outline);rect(16,39,4,6,dark);rect(46,38,4,6,dark);rect(29,15+d,5,7,outline);rect(31,12+d,10,5,green);rect(33,11+d,7,3,light);rect(26,16+d,6,4,dark);rect(20,28+d,3,3,light);}else if(kind===2){rect(20,44,24,5,outline);rect(23,37,18,9,'#79462e');rect(21,36,22,3,'#c49853');rect(28,20,8,19,'#dfcfad');rect(17,21,30,9,outline);rect(20,17,24,12,'#b76766');rect(24,14,16,14,'#b76766');rect(28,12,8,4,'#d69e94');rect(17,25,30,5,'#79462e');rect(22,20,5,4,'#f3ecd6');rect(33,16,4,4,'#f3ecd6');rect(38,23,4,3,'#f3ecd6');}else{rect(26,42,13,7,outline);rect(28,24,9,20,'#79462e');rect(30,23,3,20,'#c49853');rect(16,23,32,10,outline);rect(20,15,24,20,dark);rect(24,10,16,22,green);rect(28,8,8,20,light);rect(16,27,32,8,dark);rect(20,20,8,8,green);rect(22,14,5,7,light);rect(38,22,5,8,green);}return p;}
let state={name:'Mon petit monde',sprites:[{name:'Petit gardien',layers:[layer('Détails',demo(0)),layer('Base')]},{name:'Gardien · pas',layers:[layer('Détails',demo(1)),layer('Base')]},{name:'Champignon',layers:[layer('Sprite',demo(2))]},{name:'Petit arbre',layers:[layer('Sprite',demo(3))]}],map:Array(48).fill(null)},active=0,selectedLayer=0,mode='sprite',tool='pencil',color=colors[17],brush=1,showGrid=true,onion=false,zoom=7,history=[],future=[],drawingPointer=null,last=null,start=null,lineBase=null,playing=false,playIndex=0,timer=null;
try{const saved=JSON.parse(localStorage.getItem('pixelatelier-v1'));if(valid(saved))state=saved;}catch{}function valid(s){return s&&typeof s.name==='string'&&Array.isArray(s.sprites)&&s.sprites.length>0&&s.sprites.length<=128&&s.sprites.every(a=>typeof a.name==='string'&&Array.isArray(a.layers)&&a.layers.length>0&&a.layers.length<=32&&a.layers.every(l=>typeof l.name==='string'&&Array.isArray(l.pixels)&&l.pixels.length===4096&&l.pixels.every(c=>c===null||/^#[0-9a-f]{6}$/i.test(c))&&typeof l.visible==='boolean'&&Number.isFinite(l.opacity)&&l.opacity>=0&&l.opacity<=100))&&(s.animation===undefined||(Array.isArray(s.animation)&&new Set(s.animation).size===s.animation.length&&s.animation.every(n=>Number.isInteger(n)&&n>=0&&n<s.sprites.length)))&&Array.isArray(s.map)&&s.map.length===48&&s.map.every(cell=>mapStack(cell).every(n=>Number.isInteger(n)&&n>=0&&n<s.sprites.length));}
function frames(){return state.animation??state.sprites.map((_,i)=>i);}function stopPlayback(){playing=false;clearInterval(timer);$('play').textContent='▶';}function toggleFrame(i){snapshot();const selected=frames();state.animation=selected.includes(i)?selected.filter(n=>n!==i):[...selected,i].sort((a,b)=>a-b);stopPlayback();persist();lists();}
const canvas=$('editor'),ctx=canvas.getContext('2d');function current(){return state.sprites[active]}function pixels(){return current().layers[selectedLayer].pixels}function historyEntry(){return {project:JSON.stringify(state),active,selectedLayer};}function snapshot(){history.push(historyEntry());if(history.length>50)history.shift();future=[];}let projectPersistence=null;function persist(){try{localStorage.setItem('pixelatelier-v1',JSON.stringify(state));$('saveState').textContent='Brouillon local';}catch{$('saveState').textContent='Stockage plein · exportez le projet';}projectPersistence?.();}
function layerCanvas(l){const c=document.createElement('canvas');c.width=c.height=64;const x=c.getContext('2d');l.pixels.forEach((v,i)=>{if(v){x.fillStyle=v;x.fillRect(i%64,Math.floor(i/64),1,1);}});return c;}function composite(sprite){const c=document.createElement('canvas');c.width=c.height=64;const x=c.getContext('2d');sprite.layers.slice().reverse().forEach(l=>{if(l.visible){x.globalAlpha=l.opacity/100;x.drawImage(layerCanvas(l),0,0);}});return c;}
function mapStack(cell){return cell===null?[]:Array.isArray(cell)?cell:[cell];}
const paintedCells=new Set();
function mapCanvas(){const c=document.createElement('canvas');c.width=512;c.height=384;const x=c.getContext('2d');state.map.forEach((cell,i)=>{mapStack(cell).forEach(n=>{if(state.sprites[n])x.drawImage(composite(state.sprites[n]),(i%8)*64,Math.floor(i/8)*64);});});return c;}
function renderCanvas(){ctx.clearRect(0,0,canvas.width,canvas.height);ctx.imageSmoothingEnabled=false;if(mode==='map')ctx.drawImage(mapCanvas(),0,0);else{if(onion&&active>0){ctx.globalAlpha=.22;ctx.drawImage(composite(state.sprites[active-1]),0,0);ctx.globalAlpha=1;}ctx.drawImage(composite(current()),0,0);}}
function render(){renderCanvas();renderPreview();document.querySelectorAll('.sprite-card canvas').forEach((c,i)=>{const x=c.getContext('2d');x.clearRect(0,0,64,64);x.drawImage(composite(state.sprites[i]),0,0);});document.querySelectorAll('.layer canvas').forEach((c,i)=>{const x=c.getContext('2d');x.clearRect(0,0,64,64);x.drawImage(layerCanvas(current().layers[i]),0,0);});}
function renderPreview(){const x=$('preview').getContext('2d');x.clearRect(0,0,64,64);x.drawImage(composite(state.sprites[playing?playIndex:active]),0,0);const sequence=frames(),position=sequence.indexOf(playing?playIndex:active);$('frameLabel').textContent=position<0?`${sequence.length} image(s) cochée(s)`:`Image ${position+1} / ${sequence.length}`;}
let draggedSprite=null;
function clearSpriteDrop(){document.querySelectorAll('.sprite-item').forEach(el=>{el.classList.remove('drop-before','drop-after','dragging');});}
// Reveal a moved sprite inside the strip without scrolling the page or its host.
function revealActiveSprite(){
  const strip=$('sprites'),view=strip.getBoundingClientRect(),card=strip.children[active].getBoundingClientRect();
  if(card.left<view.left)strip.scrollLeft+=card.left-view.left;
  else if(card.right>view.right)strip.scrollLeft+=card.right-view.right;
}
function reorderSprite(from,to){
  if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<0||from>=state.sprites.length||to>=state.sprites.length||from===to)return;
  finish();snapshot();stopPlayback();
  const order=state.sprites.map((_,i)=>i);order.splice(to,0,order.splice(from,1)[0]);
  const remap=new Map(order.map((old,index)=>[old,index]));
  state.sprites=order.map(old=>state.sprites[old]);
  state.map=state.map.map(cell=>Array.isArray(cell)?cell.map(old=>remap.get(old)):cell===null?null:remap.get(cell));
  if(state.animation)state.animation=state.animation.map(old=>remap.get(old)).sort((a,b)=>a-b);
  active=remap.get(active);playIndex=active;
  persist();lists();revealActiveSprite();
  toast('Sprite déplacé · position '+(to+1)+' / '+state.sprites.length);
}
$('spritePrevious').onclick=()=>reorderSprite(active,active-1);
$('spriteNext').onclick=()=>reorderSprite(active,active+1);
function lists(keepSpriteCards=false){$('projectName').value=state.name;$('canvasTitle').textContent=mode==='map'?'Map':current().name;$('spriteCount').textContent=state.sprites.length;$('spritePrevious').disabled=active===0;$('spriteNext').disabled=active===state.sprites.length-1;if(!keepSpriteCards){$('sprites').replaceChildren();state.sprites.forEach((s,i)=>{const b=document.createElement('button');b.className='sprite-card'+(i===active?' active':'');const c=document.createElement('canvas');c.width=c.height=64;const text=document.createElement('div'),strong=document.createElement('strong'),small=document.createElement('small');strong.textContent=s.name;small.textContent=`${String(i+1).padStart(2,'0')} · 64 × 64`;text.append(strong,small);b.append(c,text);b.onclick=()=>{if(active!==i){active=i;selectedLayer=0;}lists(true);};b.ondblclick=()=>openSpriteRename(i);const wrapper=document.createElement('div');wrapper.className='sprite-item';
const handle=document.createElement('button');handle.className='sprite-drag';handle.textContent='⠿';handle.draggable=true;handle.title='Glisser pour déplacer '+s.name;handle.setAttribute('aria-label','Déplacer '+s.name+' par glisser-déposer');
handle.ondragstart=e=>{draggedSprite=i;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(i));wrapper.classList.add('dragging');};
handle.ondragend=()=>{draggedSprite=null;clearSpriteDrop();};
wrapper.ondragover=e=>{if(draggedSprite===null)return;e.preventDefault();e.dataTransfer.dropEffect='move';clearSpriteDrop();const r=wrapper.getBoundingClientRect();wrapper.classList.add(e.clientX<r.left+r.width/2?'drop-before':'drop-after');};
wrapper.ondragleave=()=>wrapper.classList.remove('drop-before','drop-after');
wrapper.ondrop=e=>{if(draggedSprite===null)return;e.preventDefault();const from=draggedSprite,r=wrapper.getBoundingClientRect(),slot=i+(e.clientX<r.left+r.width/2?0:1);draggedSprite=null;clearSpriteDrop();reorderSprite(from,slot>from?slot-1:slot);};
wrapper.append(handle,b);if(mode==='animation'){const label=document.createElement('label');label.className='frame-select';const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.checked=frames().includes(i);checkbox.setAttribute('aria-label','Inclure '+s.name+' dans l’animation');checkbox.onchange=()=>toggleFrame(i);label.append(checkbox,document.createTextNode(' Animer'));wrapper.append(label);}$('sprites').append(wrapper);});}document.querySelectorAll('.sprite-card').forEach((card,i)=>{card.classList.toggle('active',i===active);card.setAttribute('aria-pressed',String(i===active));});$('layers').replaceChildren();current().layers.forEach((l,i)=>{const row=document.createElement('div');row.className='layer'+(i===selectedLayer?' active':'');const eye=document.createElement('button');eye.textContent=l.visible?'◉':'○';eye.title='Afficher / masquer';eye.onclick=e=>{e.stopPropagation();snapshot();l.visible=!l.visible;persist();lists();};const c=document.createElement('canvas');c.width=c.height=64;const name=document.createElement('span');name.textContent=l.name;row.append(eye,c,name);row.onclick=()=>{selectedLayer=i;lists();};row.ondblclick=()=>{const n=prompt('Nom du calque',l.name);if(n?.trim()){snapshot();l.name=n.trim().slice(0,60);persist();lists();}};$('layers').append(row);});$('opacity').value=current().layers[selectedLayer].opacity;$('opacityValue').textContent=$('opacity').value+' %';render();}
colors.forEach(c=>{const b=document.createElement('button');b.className='swatch';b.style.background=c;b.title=c;b.setAttribute('aria-label',c);b.onclick=()=>setColor(c);$('palette').append(b);});function setColor(c){color=c;$('color').value=c;$('hex').textContent=c.toUpperCase();document.querySelectorAll('.swatch').forEach((b,i)=>b.classList.toggle('active',colors[i]===c));}setColor(color);$('color').oninput=e=>setColor(e.target.value);$('brush').oninput=e=>{brush=+e.target.value;$('brushValue').textContent=brush+' px';};
const names={pencil:'Crayon',eraser:'Gomme',fill:'Remplissage',picker:'Pipette',line:'Ligne',rect:'Rectangle'};function setTool(t){tool=t;$('mapAdd').classList.toggle('selected',t!=='eraser');$('mapClear').classList.toggle('selected',t==='eraser');document.querySelectorAll('.tool').forEach(b=>b.classList.toggle('active',b.dataset.tool===t));$('toolName').textContent=names[t];}document.querySelectorAll('.tool').forEach(b=>b.onclick=()=>setTool(b.dataset.tool));$('mapAdd').onclick=()=>setTool('pencil');$('mapClear').onclick=()=>setTool('eraser');
function point(e){const r=canvas.getBoundingClientRect();return [Math.max(0,Math.min(canvas.width-1,Math.floor((e.clientX-r.left)/r.width*canvas.width))),Math.max(0,Math.min(canvas.height-1,Math.floor((e.clientY-r.top)/r.height*canvas.height)))];}function stamp(x,y,v){for(let dy=0;dy<brush;dy++)for(let dx=0;dx<brush;dx++){const a=x+dx,b=y+dy;if(a>=0&&a<64&&b>=0&&b<64)pixels()[b*64+a]=v;}}function line(a,b,v){let [x,y]=a;const [tx,ty]=b,dx=Math.abs(tx-x),sx=x<tx?1:-1,dy=-Math.abs(ty-y),sy=y<ty?1:-1;let err=dx+dy;for(;;){stamp(x,y,v);if(x===tx&&y===ty)break;const e=2*err;if(e>=dy){err+=dy;x+=sx;}if(e<=dx){err+=dx;y+=sy;}}}function fill(x,y){const p=pixels(),old=p[y*64+x];if(old===color)return;const stack=[y*64+x];while(stack.length){const i=stack.pop();if(p[i]!==old)continue;p[i]=color;const a=i%64,b=Math.floor(i/64);if(a)stack.push(i-1);if(a<63)stack.push(i+1);if(b)stack.push(i-64);if(b<63)stack.push(i+64);}}
function paint(p){
  if(mode==='map'){
    const index=Math.floor(p[1]/64)*8+Math.floor(p[0]/64);
    if(drawingPointer!==null){
      if(paintedCells.has(index))return false;
      paintedCells.add(index);
    }
    state.map[index]=tool==='eraser'?[]:[...mapStack(state.map[index]),active];
    return true;
  }
  if(tool==='pencil'||tool==='eraser')line(last||p,p,tool==='eraser'?null:color);
  if(tool==='line'||tool==='rect'){
    current().layers[selectedLayer].pixels=[...lineBase];
    if(tool==='line')line(start,p,color);
    else{line(start,[p[0],start[1]],color);line([p[0],start[1]],p,color);line(p,[start[0],p[1]],color);line([start[0],p[1]],start,color);}
  }
  last=p;
  return true;
}
// Some embedded browsers still pan on touch events despite touch-action: none.
function preventCanvasScroll(e){if(e.cancelable)e.preventDefault();}
for(const type of ['touchstart','touchmove'])$('canvasWrap').addEventListener(type,preventCanvasScroll,{passive:false});
canvas.oncontextmenu=e=>{if(drawingPointer!==null||e.pointerType==='touch')e.preventDefault();};
canvas.onpointerdown=e=>{
  if(e.button!==0||e.isPrimary===false||drawingPointer!==null)return;
  const p=point(e);
  if(mode!=='map'&&tool==='picker'){
    const v=composite(current()).getContext('2d').getImageData(...p,1,1).data;
    if(v[3])setColor('#'+Array.from(v.slice(0,3)).map(v=>v.toString(16).padStart(2,'0')).join(''));
    return;
  }
  canvas.setPointerCapture(e.pointerId);
  drawingPointer=e.pointerId;
  snapshot();paintedCells.clear();start=last=p;lineBase=[...pixels()];
  if(mode!=='map'&&tool==='fill')fill(...p);else paint(p);
  renderCanvas();
};
canvas.onpointermove=e=>{
  if(drawingPointer!==null&&e.pointerId!==drawingPointer)return;
  const p=point(e);
  $('coords').textContent=`X : ${p[0]}   Y : ${p[1]}`;
  if(drawingPointer===null||mode!=='map'&&tool==='fill')return;
  if(mode!=='map'&&p[0]===last[0]&&p[1]===last[1])return;
  if(paint(p))renderCanvas();
};
function finish(e){
  if(drawingPointer===null||e&&e.pointerId!==drawingPointer)return;
  drawingPointer=null;last=null;
  persist();render();
}
canvas.onpointerup=finish;
canvas.onpointercancel=finish;
canvas.onlostpointercapture=finish;
function restoreHistory(entry){
  const previous=active;
  state=JSON.parse(entry.project);active=entry.active;selectedLayer=entry.selectedLayer;
  clamp();persist();lists();
  if(active!==previous)revealActiveSprite();
}
function undo(){finish();if(!history.length)return;future.push(historyEntry());restoreHistory(history.pop());}function redo(){finish();if(!future.length)return;history.push(historyEntry());restoreHistory(future.pop());}function clamp(){stopPlayback();active=Math.min(active,state.sprites.length-1);selectedLayer=Math.min(selectedLayer,current().layers.length-1);playIndex=Math.min(playIndex,state.sprites.length-1);}$('undo').onclick=undo;$('redo').onclick=redo;
$('addLayer').onclick=()=>{if(current().layers.length>=32)return toast('Maximum : 32 calques');snapshot();current().layers.unshift(layer('Calque '+(current().layers.length+1)));selectedLayer=0;persist();lists();};$('duplicateLayer').onclick=()=>{if(current().layers.length>=32)return;snapshot();const l=JSON.parse(JSON.stringify(current().layers[selectedLayer]));l.name+=' · copie';current().layers.splice(selectedLayer,0,l);persist();lists();};$('deleteLayer').onclick=()=>{if(current().layers.length===1)return toast('Conservez au moins un calque');snapshot();current().layers.splice(selectedLayer,1);clamp();persist();lists();};function moveLayer(d){const n=selectedLayer+d,ls=current().layers;if(n<0||n>=ls.length)return;snapshot();[ls[n],ls[selectedLayer]]=[ls[selectedLayer],ls[n]];selectedLayer=n;persist();lists();}$('layerUp').onclick=()=>moveLayer(-1);$('layerDown').onclick=()=>moveLayer(1);$('opacity').onpointerdown=snapshot;$('opacity').onkeydown=e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key))snapshot();};$('opacity').oninput=e=>{current().layers[selectedLayer].opacity=+e.target.value;$('opacityValue').textContent=e.target.value+' %';render();persist();};
$('addSprite').onclick=()=>{if(state.sprites.length>=128)return toast('Maximum : 128 sprites');snapshot();const duplicate=mode==='animation';state.sprites.push(duplicate?JSON.parse(JSON.stringify(current())):{name:'Sprite '+(state.sprites.length+1),layers:[layer('Calque 1')]});active=state.sprites.length-1;if(duplicate&&state.animation)state.animation.push(active);if(duplicate)current().name='Image '+(active+1);selectedLayer=0;persist();lists();};
$('deleteSprite').onclick=()=>{if(state.sprites.length===1)return toast('Conservez au moins un sprite');finish();snapshot();const removed=active;state.sprites.splice(removed,1);state.map=state.map.map(cell=>mapStack(cell).filter(n=>n!==removed).map(n=>n>removed?n-1:n));if(state.animation)state.animation=state.animation.filter(n=>n!==removed).map(n=>n>removed?n-1:n);selectedLayer=0;clamp();persist();lists();toast('Sprite supprimé · Ctrl Z pour annuler');};
function setMode(m){finish();mode=m;$('mapTools').hidden=m!=='map';$('animationHelp').hidden=m!=='animation';document.querySelectorAll('.tab').forEach(b=>b.classList.toggle('active',b.dataset.mode===m));canvas.width=m==='map'?512:64;canvas.height=m==='map'?384:64;$('canvasWrap').style.aspectRatio=m==='map'?'4 / 3':'1';$('dimensions').textContent=m==='map'?'8 × 6 tuiles':'64 × 64 px';$('timelineTitle').firstChild.textContent=m==='animation'?'IMAGES DE L’ANIMATION ':'SPRITES ';$('addSprite').textContent=m==='animation'?'+ Dupliquer l’image':'+ Nouveau sprite';$('bottomHint').textContent=m==='map'?'Ajout par-dessus · Gomme : vider toute la case':'Glissez sur la toile pour dessiner';updateSize();lists();}document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>setMode(b.dataset.mode));
function maxZoom(){return Math.min(12,($('canvasWrap').parentElement.clientWidth-40)/64);}
function updateGrid(width,height){
  const board=$('checkerboard'),grid=$('gridOverlay');
  const cell=mode==='map'?64:1,cols=canvas.width/cell,rows=canvas.height/cell;
  // Scale the checkerboard exactly like the artwork, including at fractional zoom.
  if(board.width!==cols||board.height!==rows){
    board.width=cols;board.height=rows;
    const bg=board.getContext('2d');
    bg.fillStyle='#353b33';bg.fillRect(0,0,cols,rows);
    bg.fillStyle='#2e332d';
    for(let y=0;y<rows;y++)for(let x=1-y%2;x<cols;x+=2)bg.fillRect(x,y,1,1);
  }
  grid.style.display=showGrid?'block':'none';
  if(!showGrid)return;
  // Round each boundary independently, not the cell size (e.g. 350 / 64).
  const ratio=window.devicePixelRatio||1;
  grid.width=Math.round(width*ratio);grid.height=Math.round(height*ratio);
  const lines=grid.getContext('2d');
  lines.fillStyle='#c1d7a61a';
  for(let x=1;x<cols;x++)lines.fillRect(Math.round(x*grid.width/cols),0,1,grid.height);
  for(let y=1;y<rows;y++)lines.fillRect(0,Math.round(y*grid.height/rows),grid.width,1);
}
function updateSize(){
  const limit=maxZoom(),w=64*Math.min(zoom,limit),h=w*canvas.height/canvas.width;
  $('canvasWrap').style.width=w+'px';
  $('canvasWrap').style.height=h+'px';
  $('zoomLabel').textContent=Math.round(w/64*100)+' %';
  $('zoomIn').disabled=zoom>=limit;
  $('zoomOut').disabled=zoom<=2;
  updateGrid(w,h);
}
$('zoomIn').onclick=()=>{zoom=Math.min(12,zoom+1);updateSize();};
$('zoomOut').onclick=()=>{zoom=Math.max(2,Math.ceil(Math.min(zoom,maxZoom()))-1);updateSize();};
$('fit').onclick=()=>{zoom=7;updateSize();};
window.onresize=updateSize;
$('grid').onclick=()=>{showGrid=!showGrid;$('grid').classList.toggle('selected',showGrid);updateSize();};$('onion').onclick=()=>{onion=!onion;$('onion').classList.toggle('selected',onion);render();};function startTimer(){clearInterval(timer);if(playing)timer=setInterval(()=>{const sequence=frames();if(!sequence.length){stopPlayback();return;}playIndex=sequence[(sequence.indexOf(playIndex)+1)%sequence.length];renderPreview();},1000/Math.max(1,Math.min(30,+$('fps').value||6)));}$('play').onclick=()=>{const sequence=frames();if(!sequence.length)return toast('Cochez au moins un sprite dans Animation');playing=!playing;playIndex=sequence.includes(active)?active:sequence[0];$('play').textContent=playing?'Ⅱ':'▶';startTimer();renderPreview();};$('fps').onchange=()=>{$('fps').value=Math.max(1,Math.min(30,+$('fps').value||6));startTimer();};$('projectName').onchange=e=>{snapshot();state.name=e.target.value.trim()||'Sans titre';e.target.value=state.name;persist();};
function toast(s){$('toast').textContent=s;$('toast').classList.add('show');setTimeout(()=>$('toast').classList.remove('show'),2600);}function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}const filename=()=>state.name.replace(/[^a-z0-9à-ÿ_-]/gi,'-');$('exportProject').onclick=()=>{download(new Blob([JSON.stringify(state)],{type:'application/json'}),filename()+'.pixel.json');toast('Projet exporté avec ses calques');};$('importProject').onclick=()=>$('fileInput').click();$('fileInput').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{if(f.size>15000000)throw Error();const s=JSON.parse(await f.text());if(!valid(s))throw Error();await importProjectToLibrary(s);toast('Projet importé');}catch{toast('Fichier de projet invalide');}e.target.value='';};$('export').onclick=()=>{$('exportType').value=mode==='map'?'map':mode==='animation'?'animation':'sheet';$('exportDialog').showModal();};$('download').onclick=()=>{const type=$('exportType').value;let c;if(type==='map')c=mapCanvas();else if(type==='sprite')c=composite(current());else{const sprites=type==='animation'?frames().map(i=>state.sprites[i]):state.sprites;if(!sprites.length)return toast('Cochez au moins un sprite dans Animation');const n=Math.max(1,Math.min(32,Math.floor(+$('columns').value)||1));c=document.createElement('canvas');c.width=n*64;c.height=Math.ceil(sprites.length/n)*64;const x=c.getContext('2d');sprites.forEach((s,i)=>x.drawImage(composite(s),(i%n)*64,Math.floor(i/n)*64));}c.toBlob(b=>{if(b)download(b,filename()+'-'+type+'.png');});$('exportDialog').close();toast('Export PNG prêt');};function handleEditorKeydown(e){
  if((typeof projectBusy!=='undefined'&&projectBusy)||$('exportDialog').open||$('imageDialog').open||$('projectsDialog').open||$('renameSpriteDialog').open)return;
  const target=e.target,tag=target?.tagName;
  const editingText=target?.isContentEditable||tag==='TEXTAREA'||tag==='SELECT'||(tag==='INPUT'&&!['range','color','checkbox','radio','button'].includes(target.type));
  if(editingText)return;
  if((e.ctrlKey||e.metaKey)&&(e.key.toLowerCase()==='z'||e.code==='KeyZ')){e.preventDefault();e.shiftKey?redo():undo();return;}
  const t={b:'pencil',e:'eraser',f:'fill',i:'picker',l:'line',r:'rect'}[e.key.toLowerCase()];if(t)setTool(t);
  if(e.code==='Space'){e.preventDefault();$('play').click();}
}
document.addEventListener('keydown',handleEditorKeydown);lists();updateSize();

let importedSource=null,importedResult=null,importedName='',importedUrl=null,imageRequest=0;
function clearImageImport(){imageRequest++;importedSource=importedResult=null;if(importedUrl)URL.revokeObjectURL(importedUrl);importedUrl=null;$('imageOriginal').removeAttribute('src');}
function updateImagePreview(){
  if(!importedSource)return;
  try{
    importedResult=PixelImport.pixelate(importedSource.data,importedSource.width,importedSource.height,+$('imageColors').value);
    const x=$('imagePreview').getContext('2d');x.clearRect(0,0,64,64);x.drawImage(layerCanvas(layer('Import',importedResult.pixels)),0,0);
    $('imagePalette').replaceChildren();for(const c of importedResult.palette){const swatch=document.createElement('span');swatch.style.background=c;swatch.title=c;$('imagePalette').append(swatch);}
    $('imageSummary').textContent=importedResult.palette.length+' couleur(s) utilisée(s) · transparence conservée';
    $('imageError').textContent='';$('confirmImage').disabled=false;
  }catch{importedResult=null;$('confirmImage').disabled=true;$('imageError').textContent='La conversion de cette image a échoué.';}
}
$('importImage').onclick=()=>$('imageFile').click();
$('imageFile').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';if(!file)return;
  if(file.size>20*1024*1024)return toast('Choisissez une image de moins de 20 Mo');
  clearImageImport();const request=imageRequest;const url=URL.createObjectURL(file);importedUrl=url;
  $('importImage').disabled=true;
  try{
    const image=new Image();image.src=url;await image.decode();if(request!==imageRequest)return;
    const w=image.naturalWidth,h=image.naturalHeight;
    if(!w||!h||w*h>16000000)throw Error('size');
    const source=document.createElement('canvas');source.width=w;source.height=h;const x=source.getContext('2d',{willReadFrequently:true});x.drawImage(image,0,0);
    importedSource=x.getImageData(0,0,w,h);importedName=file.name.replace(/\.[^.]+$/,'').slice(0,60)||'Image importée';
    $('imageOriginal').src=url;$('confirmImage').disabled=true;$('imageDialog').showModal();updateImagePreview();
  }catch(error){if(request===imageRequest){clearImageImport();toast(error.message==='size'?'Image trop grande : maximum 16 millions de pixels':'Impossible de lire cette image');}}
  finally{if(request===imageRequest||!importedSource)$('importImage').disabled=false;}
};
$('imageColors').onchange=updateImagePreview;
$('imageDialog').addEventListener('close',clearImageImport);
$('confirmImage').onclick=()=>{
  if(!importedResult)return;if(state.sprites.length>=128)return toast('Maximum : 128 sprites');
  finish();snapshot();stopPlayback();state.sprites.push({name:importedName,layers:[layer('Image importée',[...importedResult.pixels])]});active=state.sprites.length-1;selectedLayer=0;
  if(importedResult.palette.length)setColor(importedResult.palette[0]);
  persist();setMode('sprite');$('imageDialog').close();toast('Image convertie en sprite 64 × 64');
};

let spriteRenameTarget=null;
function openSpriteRename(index=active){
  finish();spriteRenameTarget=state.sprites[index];if(!spriteRenameTarget)return;
  $('spriteNameInput').value=spriteRenameTarget.name;$('spriteNameError').textContent='';
  $('renameSpriteDialog').showModal();$('spriteNameInput').focus();$('spriteNameInput').select();
}
$('renameSprite').onclick=()=>openSpriteRename();
$('cancelSpriteRename').onclick=()=>$('renameSpriteDialog').close();
$('spriteNameInput').oninput=()=>{$('spriteNameError').textContent='';};
$('spriteRenameForm').onsubmit=e=>{
  e.preventDefault();const name=$('spriteNameInput').value.trim().slice(0,60);
  if(!name){$('spriteNameError').textContent='Saisissez un nom pour ce sprite.';$('spriteNameInput').focus();return;}
  if(!state.sprites.includes(spriteRenameTarget)){$('renameSpriteDialog').close();return;}
  if(spriteRenameTarget.name!==name){snapshot();spriteRenameTarget.name=name;persist();lists();toast('Sprite renommé');}
  $('renameSpriteDialog').close();
};
$('renameSpriteDialog').addEventListener('close',()=>{spriteRenameTarget=null;});
