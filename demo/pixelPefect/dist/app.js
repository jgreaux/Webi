'use strict';
const $=id=>document.getElementById(id), colors=['#f3ecd6','#dfcfad','#b7ae91','#827d67','#515743','#303b30','#e6c47b','#c49853','#a76b40','#79462e','#503226','#302725','#d69e94','#b76766','#884b5c','#583d52','#cde493','#a9c65b','#718d43','#49663c','#95c5c1','#609b9d','#436b80','#334559'];
const blank=()=>Array(4096).fill(null), layer=(name,pixels=blank())=>({name,pixels,visible:true,opacity:100});
function demo(kind){const p=blank();const rect=(x,y,w,h,c)=>{for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)if(i>=0&&j>=0&&i<64&&j<64)p[j*64+i]=c;};const outline='#303b30',green='#a9c65b',light='#cde493',dark='#718d43';if(kind<2){const d=kind?2:0;rect(22,49,9,4,outline);rect(35,49,9,4,outline);rect(23,45,7,5,dark);rect(36,45,7,5,dark);rect(18,25+d,30,23-d,outline);rect(16,29+d,34,14,outline);rect(19,25+d,28,19,green);rect(21,22+d,24,5,green);rect(24,20+d,18,5,light);rect(20,29+d,26,12,green);rect(19,39,28,5,dark);rect(23,26+d,5,5,light);rect(22,32+d,5,6,outline);rect(38,32+d,5,6,outline);rect(23,32+d,2,2,'#f3ecd6');rect(39,32+d,2,2,'#f3ecd6');rect(29,40+d,7,2,outline);rect(16,39,4,6,dark);rect(46,38,4,6,dark);rect(29,15+d,5,7,outline);rect(31,12+d,10,5,green);rect(33,11+d,7,3,light);rect(26,16+d,6,4,dark);rect(20,28+d,3,3,light);}else if(kind===2){rect(20,44,24,5,outline);rect(23,37,18,9,'#79462e');rect(21,36,22,3,'#c49853');rect(28,20,8,19,'#dfcfad');rect(17,21,30,9,outline);rect(20,17,24,12,'#b76766');rect(24,14,16,14,'#b76766');rect(28,12,8,4,'#d69e94');rect(17,25,30,5,'#79462e');rect(22,20,5,4,'#f3ecd6');rect(33,16,4,4,'#f3ecd6');rect(38,23,4,3,'#f3ecd6');}else{rect(26,42,13,7,outline);rect(28,24,9,20,'#79462e');rect(30,23,3,20,'#c49853');rect(16,23,32,10,outline);rect(20,15,24,20,dark);rect(24,10,16,22,green);rect(28,8,8,20,light);rect(16,27,32,8,dark);rect(20,20,8,8,green);rect(22,14,5,7,light);rect(38,22,5,8,green);}return p;}
let state={name:'Mon petit monde',sprites:[{name:'Petit gardien',layers:[layer('Détails',demo(0)),layer('Base')]},{name:'Gardien · pas',layers:[layer('Détails',demo(1)),layer('Base')]},{name:'Champignon',layers:[layer('Sprite',demo(2))]},{name:'Petit arbre',layers:[layer('Sprite',demo(3))]}],map:Array(48).fill(null)},active=0,selectedLayer=0,mode='sprite',tool='pencil',color=colors[17],brush=1,showGrid=true,onion=false,history=[],future=[],mirrorX=false,mirrorY=false,playing=false,playIndex=0,timer=null;
try{const saved=JSON.parse(localStorage.getItem('pixelatelier-v1'));if(valid(saved))state=saved;}catch{}function valid(s){return s&&typeof s.name==='string'&&Array.isArray(s.sprites)&&s.sprites.length>0&&s.sprites.length<=128&&s.sprites.every(a=>typeof a.name==='string'&&Array.isArray(a.layers)&&a.layers.length>0&&a.layers.length<=32&&a.layers.every(l=>typeof l.name==='string'&&Array.isArray(l.pixels)&&l.pixels.length===4096&&l.pixels.every(c=>c===null||/^#[0-9a-f]{6}$/i.test(c))&&typeof l.visible==='boolean'&&Number.isFinite(l.opacity)&&l.opacity>=0&&l.opacity<=100))&&(s.animation===undefined||(Array.isArray(s.animation)&&new Set(s.animation).size===s.animation.length&&s.animation.every(n=>Number.isInteger(n)&&n>=0&&n<s.sprites.length)))&&Array.isArray(s.map)&&s.map.length===48&&s.map.every(cell=>mapStack(cell).every(n=>Number.isInteger(n)&&n>=0&&n<s.sprites.length));}
function frames(){return state.animation??state.sprites.map((_,i)=>i);}function stopPlayback(){playing=false;clearInterval(timer);$('play').textContent='▶';}function toggleFrame(i){snapshot();const selected=frames();state.animation=selected.includes(i)?selected.filter(n=>n!==i):[...selected,i].sort((a,b)=>a-b);stopPlayback();persist();lists();}
const canvas=$('editor'),ctx=canvas.getContext('2d');function current(){return state.sprites[active]}function pixels(){return current().layers[selectedLayer].pixels}function historyEntry(){return {project:JSON.stringify(state),active,selectedLayer};}function snapshot(){history.push(historyEntry());if(history.length>50)history.shift();future=[];}let projectPersistence=null;function persist(){try{localStorage.setItem('pixelatelier-v1',JSON.stringify(state));$('saveState').textContent='Brouillon local';}catch{$('saveState').textContent='Stockage plein · exportez le projet';}projectPersistence?.();}
function layerCanvas(l){const c=document.createElement('canvas');c.width=c.height=64;const x=c.getContext('2d');l.pixels.forEach((v,i)=>{if(v){x.fillStyle=v;x.fillRect(i%64,Math.floor(i/64),1,1);}});return c;}function composite(sprite){const c=document.createElement('canvas');c.width=c.height=64;const x=c.getContext('2d');sprite.layers.slice().reverse().forEach(l=>{if(l.visible){x.globalAlpha=l.opacity/100;x.drawImage(layerCanvas(l),0,0);}});return c;}
function mapStack(cell){return cell===null?[]:Array.isArray(cell)?cell:[cell];}
function mapCanvas(tiles=state.map){const c=document.createElement('canvas');c.width=512;c.height=384;const x=c.getContext('2d');tiles.forEach((cell,i)=>{mapStack(cell).forEach(n=>{if(state.sprites[n])x.drawImage(composite(state.sprites[n]),(i%8)*64,Math.floor(i/8)*64);});});return c;}
// Only the editor sees a draft. Thumbnails, exports and saves read committed pixels.
function renderCanvas(draft = selection.preview()) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;
  if (mode === 'map') {
    ctx.drawImage(mapCanvas(draft), 0, 0);
    return;
  }
  if (onion && active > 0) {
    ctx.globalAlpha = .22;
    ctx.drawImage(composite(state.sprites[active - 1]), 0, 0);
    ctx.globalAlpha = 1;
  }
  const sprite = current();
  const layers = draft ? sprite.layers.map((l, i) => i === selectedLayer ? {...l, pixels: draft} : l) : sprite.layers;
  ctx.drawImage(composite({layers}), 0, 0);
}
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
function lists(keepSpriteCards=false){
  selection.sync();
  updateLayerClipboard();
  $('projectName').value=state.name;$('canvasTitle').textContent=mode==='map'?'Map':current().name;$('spriteCount').textContent=state.sprites.length;$('spritePrevious').disabled=active===0;$('spriteNext').disabled=active===state.sprites.length-1;if(!keepSpriteCards){$('sprites').replaceChildren();state.sprites.forEach((s,i)=>{const b=document.createElement('button');b.className='sprite-card'+(i===active?' active':'');const c=document.createElement('canvas');c.width=c.height=64;const text=document.createElement('div'),strong=document.createElement('strong'),small=document.createElement('small');strong.textContent=s.name;small.textContent=`${String(i+1).padStart(2,'0')} · 64 × 64`;text.append(strong,small);b.append(c,text);b.onclick=()=>{if(active!==i){active=i;selectedLayer=0;}lists(true);};b.ondblclick=()=>openSpriteRename(i);const wrapper=document.createElement('div');wrapper.className='sprite-item';
const handle=document.createElement('button');handle.className='sprite-drag';handle.textContent='⠿';handle.draggable=true;handle.title='Glisser pour déplacer '+s.name;handle.setAttribute('aria-label','Déplacer '+s.name+' par glisser-déposer');
handle.ondragstart=e=>{draggedSprite=i;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(i));wrapper.classList.add('dragging');};
handle.ondragend=()=>{draggedSprite=null;clearSpriteDrop();};
wrapper.ondragover=e=>{if(draggedSprite===null)return;e.preventDefault();e.dataTransfer.dropEffect='move';clearSpriteDrop();const r=wrapper.getBoundingClientRect();wrapper.classList.add(e.clientX<r.left+r.width/2?'drop-before':'drop-after');};
wrapper.ondragleave=()=>wrapper.classList.remove('drop-before','drop-after');
wrapper.ondrop=e=>{if(draggedSprite===null)return;e.preventDefault();const from=draggedSprite,r=wrapper.getBoundingClientRect(),slot=i+(e.clientX<r.left+r.width/2?0:1);draggedSprite=null;clearSpriteDrop();reorderSprite(from,slot>from?slot-1:slot);};
wrapper.append(handle,b);if(mode==='animation'){const label=document.createElement('label');label.className='frame-select';const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.checked=frames().includes(i);checkbox.setAttribute('aria-label','Inclure '+s.name+' dans l’animation');checkbox.onchange=()=>toggleFrame(i);label.append(checkbox,document.createTextNode(' Animer'));wrapper.append(label);}$('sprites').append(wrapper);});}document.querySelectorAll('.sprite-card').forEach((card,i)=>{card.classList.toggle('active',i===active);card.setAttribute('aria-pressed',String(i===active));});$('layers').replaceChildren();current().layers.forEach((l,i)=>{const row=document.createElement('div');row.className='layer'+(i===selectedLayer?' active':'');const eye=document.createElement('button');eye.textContent=l.visible?'◉':'○';eye.title='Afficher / masquer';eye.onclick=e=>{e.stopPropagation();snapshot();l.visible=!l.visible;persist();lists();};const c=document.createElement('canvas');c.width=c.height=64;const name=document.createElement('span');name.textContent=l.name;row.append(eye,c,name);row.onclick=()=>{selectedLayer=i;lists();};row.ondblclick=()=>{const n=prompt('Nom du calque',l.name);if(n?.trim()){snapshot();l.name=n.trim().slice(0,60);persist();lists();}};$('layers').append(row);});
  $('opacity').value = current().layers[selectedLayer].opacity;
  $('opacityValue').textContent = $('opacity').value + ' %';
  const panel = $('layers');
  if (panel.scrollHeight > panel.clientHeight) {
    const bounds = panel.getBoundingClientRect();
    const row = panel.children[selectedLayer].getBoundingClientRect();
    if (row.top < bounds.top) panel.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) panel.scrollTop += row.bottom - bounds.bottom;
  }
  render();
}
colors.forEach(c=>{const b=document.createElement('button');b.className='swatch';b.style.background=c;b.title=c;b.setAttribute('aria-label',c);b.onclick=()=>setColor(c);$('palette').append(b);});function setColor(c){color=c;$('color').value=c;$('hex').textContent=c.toUpperCase();document.querySelectorAll('.swatch').forEach((b,i)=>b.classList.toggle('active',colors[i]===c));}setColor(color);$('color').oninput=e=>setColor(e.target.value);$('brush').oninput=e=>{brush=+e.target.value;$('brushValue').textContent=brush+' px';};
const names = {pencil:'Crayon', eraser:'Gomme', fill:'Remplissage', picker:'Pipette', line:'Ligne', rect:'Rectangle', select:'Sélection'};
function setTool(t) {
  if (t === 'select' && mode === 'map') return;
  finish();
  tool = t;
  $('mapAdd').classList.toggle('selected', t !== 'eraser');
  $('mapClear').classList.toggle('selected', t === 'eraser');
  document.querySelectorAll('.tool').forEach(b => {
    b.classList.toggle('active', b.dataset.tool === t);
    b.setAttribute('aria-pressed', String(b.dataset.tool === t));
  });
  $('toolName').textContent = names[t];
  updateMirrors();
  selection.sync();
  renderCanvas();
}
document.querySelectorAll('.tool').forEach(b => b.onclick = () => setTool(b.dataset.tool));
$('mapAdd').onclick = () => setTool('pencil');
$('mapClear').onclick = () => setTool('eraser');

function updateMirrors() {
  const enabled = mode !== 'map' && tool !== 'picker' && tool !== 'select';
  $('mirrorX').setAttribute('aria-pressed', String(mirrorX));
  $('mirrorY').setAttribute('aria-pressed', String(mirrorY));
  $('canvasWrap').classList.toggle('mirror-x', enabled && mirrorX);
  $('canvasWrap').classList.toggle('mirror-y', enabled && mirrorY);
}
$('mirrorX').onclick = () => { mirrorX = !mirrorX; updateMirrors(); };
$('mirrorY').onclick = () => { mirrorY = !mirrorY; updateMirrors(); };

function commitPixels(next) {
  const target = current().layers[selectedLayer];
  if (!next.some((pixel, i) => pixel !== target.pixels[i])) return renderCanvas();
  snapshot();
  target.pixels = next;
  persist();
  render();
}

function beginMapStroke(start) {
  const tiles = state.map.slice(), visited = new Set();
  function move([x, y]) {
    const i = Math.floor(y / 64) * 8 + Math.floor(x / 64);
    if (visited.has(i)) return;
    visited.add(i);
    if (tool === 'eraser' && !mapStack(tiles[i]).length) return;
    tiles[i] = tool === 'eraser' ? [] : [...mapStack(tiles[i]), active];
    renderCanvas(tiles);
  }
  move(start);
  return {
    move, cancel: () => renderCanvas(),
    finish() {
      if (!tiles.some((v, i) => v !== state.map[i])) return;
      snapshot();
      state.map = tiles;
      persist();
      render();
    }
  };
}

function beginStroke(start) {
  if (mode === 'map') return beginMapStroke(start);
  if (tool === 'select') return selection.begin(start);
  const stroke = createPaintStroke(pixels(), start, tool, color, brush, mirrorX, mirrorY);
  renderCanvas(stroke.pixels);
  return {
    move(p) { stroke.move(p); renderCanvas(stroke.pixels); },
    finish() { commitPixels(stroke.pixels); },
    cancel() { renderCanvas(); }
  };
}
function finish() { input.finish(); }
function restoreHistory(entry){
  const previous=active;
  state=JSON.parse(entry.project);active=entry.active;selectedLayer=entry.selectedLayer;
  clamp();persist();lists();
  if(active!==previous)revealActiveSprite();
}
function undo() {
  finish();
  if (selection.cancelPaste() || !history.length) return;
  future.push(historyEntry());
  restoreHistory(history.pop());
}
function redo() {
  finish();
  if (selection.cancelPaste() || !future.length) return;
  history.push(historyEntry());
  restoreHistory(future.pop());
}
function clamp(){stopPlayback();active=Math.min(active,state.sprites.length-1);selectedLayer=Math.min(selectedLayer,current().layers.length-1);playIndex=Math.min(playIndex,state.sprites.length-1);}$('undo').onclick=undo;$('redo').onclick=redo;
// Layer copies and pixel selections have independent, project-local clipboards.
let layerClipboard = null;
function updateLayerClipboard() {
  const full = current().layers.length >= 32;
  $('pasteLayer').disabled = !layerClipboard || full;
  const info = $('layerClipboardInfo');
  info.textContent = layerClipboard ? 'Copié : ' + layerClipboard.name : '';
  $('pasteLayer').title = layerClipboard ? 'Coller « ' + layerClipboard.name + ' » au-dessus du calque actif' : 'Copiez d’abord un calque';
  if (full) info.textContent = $('pasteLayer').title = 'Maximum : 32 calques';
}

function insertLayer(next, index) {
  if (current().layers.length >= 32) return toast('Maximum : 32 calques');
  if (selection.preview()) return toast('Validez ou annulez le collage en cours');
  finish();
  stopPlayback();
  snapshot();
  current().layers.splice(index, 0, next);
  selectedLayer = index;
  persist();
  lists(true);
  return true;
}

$('addLayer').onclick = () => insertLayer(layer('Calque ' + (current().layers.length + 1)), 0);
$('duplicateLayer').onclick = () => {
  const next = cloneLayer(current().layers[selectedLayer]);
  next.name = copyName(next.name, current().layers);
  insertLayer(next, selectedLayer);
};
$('copyLayer').onclick = () => {
  if (selection.preview()) return toast('Validez ou annulez le collage en cours');
  finish();
  layerClipboard = cloneLayer(current().layers[selectedLayer]);
  updateLayerClipboard();
  toast('Calque copié · Choisissez un sprite puis « Coller »');
};
$('pasteLayer').onclick = () => {
  if (!layerClipboard) return;
  if (insertLayer(cloneLayer(layerClipboard), selectedLayer)) {
    toast(layerClipboard.visible ? 'Calque collé' : 'Calque collé · masqué');
  }
};
$('deleteLayer').onclick=()=>{if(current().layers.length===1)return toast('Conservez au moins un calque');snapshot();current().layers.splice(selectedLayer,1);clamp();persist();lists();};function moveLayer(d){const n=selectedLayer+d,ls=current().layers;if(n<0||n>=ls.length)return;snapshot();[ls[n],ls[selectedLayer]]=[ls[selectedLayer],ls[n]];selectedLayer=n;persist();lists();}$('layerUp').onclick=()=>moveLayer(-1);$('layerDown').onclick=()=>moveLayer(1);$('opacity').onpointerdown=snapshot;$('opacity').onkeydown=e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key))snapshot();};$('opacity').oninput=e=>{current().layers[selectedLayer].opacity=+e.target.value;$('opacityValue').textContent=e.target.value+' %';render();persist();};
function cloneLayer(source) {
  return {...source, pixels: source.pixels.slice()};
}

function copyName(name, items) {
  const base = name.replace(/ · copie(?: \d+)?$/, '');
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? ' · copie' : ` · copie ${n}`;
    const candidate = base.slice(0, 60 - suffix.length).trimEnd() + suffix;
    if (!items.some(item => item.name === candidate)) return candidate;
  }
}

function addSprite(duplicate) {
  if (state.sprites.length >= 128) return toast('Maximum : 128 sprites');
  if (selection.preview()) return toast('Validez ou annulez le collage en cours');
  finish();
  stopPlayback();
  snapshot();
  const animation = mode === 'animation';
  const number = state.sprites.length + 1;
  let name = `Sprite ${number}`;
  if (animation) name = `Image ${number}`;
  else if (duplicate) name = copyName(current().name, state.sprites);
  const layers = duplicate ? current().layers.map(cloneLayer) : [layer('Calque 1')];
  // In older projects all sprites implicitly play. Keep the original sequence
  // when making a standalone copy, and append so map indices stay unchanged.
  if (duplicate && !animation && !state.animation) state.animation = frames();
  state.sprites.push({name, layers});
  active = playIndex = state.sprites.length - 1;
  if (animation && state.animation) state.animation.push(active);
  if (!duplicate || animation) selectedLayer = 0;
  persist();
  lists();
  revealActiveSprite();
  if (duplicate) toast(animation ? 'Image dupliquée' : 'Sprite dupliqué avec ses calques');
}
$('addSprite').onclick = () => addSprite(mode === 'animation');
$('duplicateSprite').onclick = () => addSprite(true);
$('deleteSprite').onclick=()=>{if(state.sprites.length===1)return toast('Conservez au moins un sprite');finish();snapshot();const removed=active;state.sprites.splice(removed,1);state.map=state.map.map(cell=>mapStack(cell).filter(n=>n!==removed).map(n=>n>removed?n-1:n));if(state.animation)state.animation=state.animation.filter(n=>n!==removed).map(n=>n>removed?n-1:n);selectedLayer=0;clamp();persist();lists();toast('Sprite supprimé · Ctrl Z pour annuler');};
function setMode(m) {
  finish();
  const map = m === 'map', animation = m === 'animation';
  if (map && tool === 'select') setTool('pencil');
  mode = m;
  updateMirrors();
  $('mapTools').hidden = !map;
  $('animationHelp').hidden = !animation;
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.mode === m));
  canvas.width = map ? 512 : 64;
  canvas.height = map ? 384 : 64;
  $('dimensions').textContent = map ? '8 × 6 tuiles' : '64 × 64 px';
  $('timelineTitle').firstChild.textContent = animation ? 'IMAGES DE L’ANIMATION ' : 'SPRITES ';
  $('duplicateSprite').hidden = animation;
  $('addSprite').textContent = animation ? '+ Dupliquer l’image' : '+ Nouveau sprite';
  $('bottomHint').textContent = map ? 'Ajout par-dessus · Gomme : vider toute la case' : 'Alt + glisser pour déplacer la vue';
  lists();
  view.reset();
}
document.querySelectorAll('.tab').forEach(b => b.onclick = () => setMode(b.dataset.mode));
$('onion').onclick=()=>{onion=!onion;$('onion').classList.toggle('selected',onion);render();};function startTimer(){clearInterval(timer);if(playing)timer=setInterval(()=>{const sequence=frames();if(!sequence.length){stopPlayback();return;}playIndex=sequence[(sequence.indexOf(playIndex)+1)%sequence.length];renderPreview();},1000/Math.max(1,Math.min(30,+$('fps').value||6)));}$('play').onclick=()=>{const sequence=frames();if(!sequence.length)return toast('Cochez au moins un sprite dans Animation');playing=!playing;playIndex=sequence.includes(active)?active:sequence[0];$('play').textContent=playing?'Ⅱ':'▶';startTimer();renderPreview();};$('fps').onchange=()=>{$('fps').value=Math.max(1,Math.min(30,+$('fps').value||6));startTimer();};$('projectName').onchange=e=>{snapshot();state.name=e.target.value.trim()||'Sans titre';e.target.value=state.name;persist();};
let toastTimer;
function toast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').classList.add('show');
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2200);
}
function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}const filename=()=>state.name.replace(/[^a-z0-9à-ÿ_-]/gi,'-');$('exportProject').onclick=()=>{download(new Blob([JSON.stringify(state)],{type:'application/json'}),filename()+'.pixel.json');toast('Projet exporté avec ses calques');};$('importProject').onclick=()=>$('fileInput').click();$('fileInput').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{if(f.size>15000000)throw Error();const s=JSON.parse(await f.text());if(!valid(s))throw Error();await importProjectToLibrary(s);toast('Projet importé');}catch{toast('Fichier de projet invalide');}e.target.value='';};$('export').onclick=()=>{$('exportType').value=mode==='map'?'map':mode==='animation'?'animation':'sheet';$('exportDialog').showModal();};$('download').onclick=()=>{const type=$('exportType').value;let c;if(type==='map')c=mapCanvas();else if(type==='sprite')c=composite(current());else{const sprites=type==='animation'?frames().map(i=>state.sprites[i]):state.sprites;if(!sprites.length)return toast('Cochez au moins un sprite dans Animation');const n=Math.max(1,Math.min(32,Math.floor(+$('columns').value)||1));c=document.createElement('canvas');c.width=n*64;c.height=Math.ceil(sprites.length/n)*64;const x=c.getContext('2d');sprites.forEach((s,i)=>x.drawImage(composite(s),(i%n)*64,Math.floor(i/n)*64));}c.toBlob(b=>{if(b)download(b,filename()+'-'+type+'.png');});$('exportDialog').close();toast('Export PNG prêt');};
function handleEditorKeydown(e) {
  if ((typeof projectBusy !== 'undefined' && projectBusy) || $('exportDialog').open || $('imageDialog').open || $('projectsDialog').open || $('renameSpriteDialog').open) return;
  const target = e.target, tag = target?.tagName;
  const editingText = target?.isContentEditable || tag === 'TEXTAREA' || tag === 'SELECT' ||
    (tag === 'INPUT' && !['range', 'color', 'checkbox', 'radio', 'button'].includes(target.type));
  if (editingText) return;
  if (selection.keydown(e) || (e.key === 'Escape' && view.exit())) {
    e.preventDefault();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'z' || e.code === 'KeyZ')) {
    e.preventDefault();
    e.shiftKey ? redo() : undo();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const t = {b:'pencil', e:'eraser', f:'fill', i:'picker', l:'line', r:'rect', m:'select'}[e.key.toLowerCase()];
  if (t) setTool(t);
  if (e.code === 'Space' && tag !== 'BUTTON') {
    e.preventDefault();
    $('play').click();
  }
}
const view = createCanvasView(canvas, $('canvasViewport'), $('canvasWrap'));
const selection = createSelectionTool();
const input = createCanvasInput(canvas, $('canvasViewport'), view);
document.addEventListener('keydown',handleEditorKeydown);
lists();
view.reset();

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
