const vm=require('vm'),fs=require('fs'),assert=require('assert');const elements=new Map();const context={clearRect(){},drawImage(){},fillRect(){},getImageData(){return {data:[169,198,91,255]}}};function el(){return {value:'',style:{},dataset:{},classList:{toggle(){},add(){},remove(){}},parentElement:{clientWidth:800},clientWidth:800,firstChild:{},children:[],getContext:()=>context,append(...a){this.children.push(...a)},replaceChildren(){this.children=[]},setAttribute(){},addEventListener(){},removeAttribute(){},getBoundingClientRect(){return {left:0,top:0,width:448,height:448}},setPointerCapture(){},showModal(){this.open=true},close(){this.open=false},click(){this.onclick?.()},toBlob(fn){fn({})}}}const document={getElementById(id){if(!elements.has(id))elements.set(id,el());return elements.get(id)},createElement:el,createTextNode:s=>s,querySelectorAll(){return []},addEventListener(){}};const sandbox={PixelImport:require('../dist/pixel-import.js'),document,localStorage:{getItem(){return null},setItem(){}},window:{},setTimeout(){},setInterval(){},clearInterval(){},Blob,URL:{createObjectURL(){return 'blob:x'},revokeObjectURL(){}},prompt(){},console};vm.createContext(sandbox);vm.runInContext(fs.readFileSync(require('path').join(__dirname,'../dist/app.js'),'utf8'),sandbox);vm.runInContext(`
function check(condition,message){if(!condition)throw Error(message);}
function touch(pointerId,clientX){return {pointerId,pointerType:'touch',button:0,clientX,clientY:1,preventDefault(){}};}
function checkGrid(cols,rows,width,height){
  const board=$('checkerboard'),grid=$('gridOverlay'),lines=[];
  const getContext=grid.getContext;
  grid.getContext=()=>({fillRect(...args){lines.push(args);}});
  updateSize();grid.getContext=getContext;
  check(board.width===cols&&board.height===rows,'One checker square per editable cell');
  check(grid.width===width&&grid.height===height,'Grid follows the displayed canvas resolution');
  check(lines.length===cols+rows-2,'One line per internal boundary');
  for(let x=1;x<cols;x++)check(lines[x-1].join() === [Math.round(width*x/cols),0,1,height].join(),'Column drift at '+x);
  for(let y=1;y<rows;y++)check(lines[cols+y-2].join() === [0,Math.round(height*y/rows),width,1].join(),'Row drift at '+y);
}
setMode('sprite');
checkGrid(64,64,448,448);
$('canvasWrap').parentElement.clientWidth=390;updateSize();
checkGrid(64,64,350,350);
const fittedWidth=$('canvasWrap').style.width;
check($('zoomIn').disabled,'Zoom in stops at the available width');
$('zoomOut').click();
checkGrid(64,64,320,320);
check(parseFloat($('canvasWrap').style.width)<parseFloat(fittedWidth),'First tap must zoom out on narrow screens');
$('zoomIn').click();check($('canvasWrap').style.width===fittedWidth,'Zoom in restores the fitted canvas');
window.devicePixelRatio=2;setMode('animation');checkGrid(64,64,700,700);
$('grid').click();check($('gridOverlay').style.display==='none','Grid lines can be hidden');
$('grid').click();check($('gridOverlay').style.display==='block','Grid lines can be restored');
window.devicePixelRatio=1;setMode('sprite');
$('canvasWrap').parentElement.clientWidth=800;$('fit').click();
// The mock canvas displays each sprite pixel at 7 CSS pixels.
for(const end of ['onpointerup','onpointercancel','onlostpointercapture']){
  let saves=0;projectPersistence=()=>saves++;
  canvas.onpointerdown(touch(1,1));
  canvas.onpointerdown(touch(2,71));canvas.onpointermove(touch(2,78));
  check(pixels()[10]===null&&pixels()[11]===null,'A second finger must not draw');
  canvas[end](touch(2,78));canvas.onpointermove(touch(1,15));
  check(saves===0,'A second finger must not commit the stroke');
  check(pixels()[0]===color&&pixels()[2]===color,end+' from another finger must not end the stroke');
  canvas[end](touch(1,15));canvas.onpointermove(touch(1,22));
  check(pixels()[3]===null,end+' from the active finger must end the stroke');
  check(history.length===1&&saves===1,'One history entry and one save per stroke');
  undo();check(pixels()[0]===null&&pixels()[2]===null,'Undo removes the entire stroke');
}
projectPersistence=null;

setMode('map');
checkGrid(8,6,448,336);
check(valid(state),'Legacy projects remain valid');
const beforeImport=JSON.stringify(state),spriteCountBefore=state.sprites.length;
importedResult=PixelImport.pixelate(new Uint8ClampedArray([255,0,0,255]),1,1,2);importedName='Test import';
$('confirmImage').onclick();check(state.sprites.length===spriteCountBefore+1,'Import creates a sprite');
check(current().layers[0].pixels.every(p=>p==='#ff0000'),'Imported pixels remain editable');
check(valid(state),'Imported sprite validates and can be saved');undo();check(JSON.stringify(state)===beforeImport,'Undo removes imported sprite');setMode('map');

state.map[0]=1; active=2; setTool('pencil');paint([0,0]);
check(state.map[0].join(',')==='1,2','Append over a legacy tile');
paint([0,0]);check(state.map[0].join(',')==='1,2,2','Repeated clicks can stack the same sprite');
canvas.onpointerdown(touch(1,100));
const length=state.map[1].length;
canvas.onpointermove(touch(1,101));
canvas.onpointermove(touch(1,160));
canvas.onpointermove(touch(1,101));
check(state.map[1].length===length,'Only one addition per cell during a gesture');
canvas.onpointerup(touch(1,101));canvas.onpointerdown(touch(2,100));canvas.onpointerup(touch(2,100));
check(state.map[1].length===length+1,'New gesture allows another addition');
const beforeClear=JSON.stringify(state);$('mapClear').onclick();
canvas.onpointerdown(touch(3,100));canvas.onpointerup(touch(3,100));
check(state.map[1].length===0,'Clear removes the whole stack');
undo();check(JSON.stringify(state)===beforeClear,'Undo restores the complete stack');redo();
check(state.map[1].length===0,'Redo clears the complete stack');
state.map[0]=[2,1,2,0,3];active=1;$('deleteSprite').onclick();
check(state.map[0].join(',')==='1,1,0,2','Delete sprite updates every stack reference in order');
check(valid(JSON.parse(JSON.stringify(state))),'Stacked maps survive project serialization');
const bad=JSON.parse(JSON.stringify(state));bad.map[0]=[999];check(!valid(bad),'Reject invalid stack references');bad.map[0]={};check(!valid(bad),'Reject invalid cells');
// The same compositor feeds the editor and PNG export. Record its draw order.
state.map=Array.from({length:48},()=>[]);state.map[0]=[2,0,2,1];
const originalComposite=composite,draws=[];composite=sprite=>({sprite:state.sprites.indexOf(sprite)});
const mapContext=mapCanvas().getContext('2d'),originalDraw=mapContext.drawImage;
mapContext.drawImage=(image,x,y)=>draws.push([image.sprite,x,y]);mapCanvas();
check(JSON.stringify(draws)===JSON.stringify([[2,0,0],[0,0,0],[2,0,0],[1,0,0]]),'Render/export respect insertion order, including duplicates');
mapContext.drawImage=originalDraw;composite=originalComposite;
`,sandbox);
console.log('PASS: legacy maps, stacking, gesture deduplication, clearing, undo/redo, deletion, serialization and render/export order.');
