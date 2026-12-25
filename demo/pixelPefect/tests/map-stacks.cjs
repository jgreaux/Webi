const vm=require('vm'),fs=require('fs'),assert=require('assert');const elements=new Map();const context={clearRect(){},drawImage(){},fillRect(){},getImageData(){return {data:[169,198,91,255]}}};function el(){return {value:'',style:{},dataset:{},classList:{toggle(){},add(){},remove(){}},parentElement:{clientWidth:800},clientWidth:800,firstChild:{},children:[],getContext:()=>context,append(...a){this.children.push(...a)},replaceChildren(){this.children=[]},setAttribute(){},addEventListener(){},removeAttribute(){},getBoundingClientRect(){return {left:0,top:0,width:448,height:448}},setPointerCapture(){},showModal(){this.open=true},close(){this.open=false},click(){this.onclick?.()},toBlob(fn){fn({})}}}const document={getElementById(id){if(!elements.has(id))elements.set(id,el());return elements.get(id)},createElement:el,createTextNode:s=>s,querySelectorAll(){return []},addEventListener(){}};const sandbox={PixelImport:require('../dist/pixel-import.js'),document,localStorage:{getItem(){return null},setItem(){}},window:{},setTimeout(){},setInterval(){},clearInterval(){},Blob,URL:{createObjectURL(){return 'blob:x'},revokeObjectURL(){}},prompt(){},console};vm.createContext(sandbox);vm.runInContext(fs.readFileSync(require('path').join(__dirname,'../dist/app.js'),'utf8'),sandbox);vm.runInContext(`
function check(condition,message){if(!condition)throw Error(message);}
setMode('map');
check(valid(state),'Legacy projects remain valid');
const beforeImport=JSON.stringify(state),spriteCountBefore=state.sprites.length;
importedResult=PixelImport.pixelate(new Uint8ClampedArray([255,0,0,255]),1,1,2);importedName='Test import';
$('confirmImage').onclick();check(state.sprites.length===spriteCountBefore+1,'Import creates a sprite');
check(current().layers[0].pixels.every(p=>p==='#ff0000'),'Imported pixels remain editable');
check(valid(state),'Imported sprite validates and can be saved');undo();check(JSON.stringify(state)===beforeImport,'Undo removes imported sprite');setMode('map');

state.map[0]=1; active=2; setTool('pencil');paint([0,0]);
check(state.map[0].join(',')==='1,2','Append over a legacy tile');
paint([0,0]);check(state.map[0].join(',')==='1,2,2','Repeated clicks can stack the same sprite');
canvas.onpointerdown({button:0,pointerId:1,clientX:100,clientY:10});
const length=state.map[1].length;
canvas.onpointermove({clientX:101,clientY:11});
canvas.onpointermove({clientX:160,clientY:11});
canvas.onpointermove({clientX:101,clientY:11});
check(state.map[1].length===length,'Only one addition per cell during a gesture');
finish();canvas.onpointerdown({button:0,pointerId:2,clientX:100,clientY:10});finish();
check(state.map[1].length===length+1,'New gesture allows another addition');
const beforeClear=JSON.stringify(state);$('mapClear').onclick();
canvas.onpointerdown({button:0,pointerId:3,clientX:100,clientY:10});finish();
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
