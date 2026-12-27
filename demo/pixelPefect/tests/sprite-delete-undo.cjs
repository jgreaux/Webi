const keyListeners=[];
const vm=require('vm'),fs=require('fs'),assert=require('assert');const elements=new Map();const context={clearRect(){},drawImage(){},fillRect(){},getImageData(){return {data:[169,198,91,255]}}};function el(){return {value:'',style:{},dataset:{},classList:{toggle(){},add(){},remove(){}},parentElement:{clientWidth:800},clientWidth:800,firstChild:{},children:[],getContext:()=>context,append(...a){this.children.push(...a)},replaceChildren(){this.children=[]},setAttribute(){},addEventListener(){},removeAttribute(){},getBoundingClientRect(){return {left:0,top:0,width:448,height:448}},setPointerCapture(){},showModal(){this.open=true},close(){this.open=false},click(){this.onclick?.()},toBlob(fn){fn({})}}}const document={getElementById(id){if(!elements.has(id))elements.set(id,el());return elements.get(id)},createElement:el,createTextNode:s=>s,querySelectorAll(){return []},addEventListener(type,handler){if(type==='keydown')keyListeners.push(handler)}};const sandbox={PixelImport:require('../dist/pixel-import.js'),document,keyListeners,localStorage:{getItem(){return null},setItem(){}},window:{},setTimeout(){},setInterval(){},clearInterval(){},Blob,URL:{createObjectURL(){return 'blob:x'},revokeObjectURL(){}},prompt(){},console};vm.createContext(sandbox);vm.runInContext(fs.readFileSync(require('path').join(__dirname,'../dist/app.js'),'utf8'),sandbox);vm.runInContext(`
function check(value,message){if(!value)throw Error(message);}
function key({meta=false,shift=false,target={tagName:'BUTTON'}}={}){let prevented=false;const event={key:'z',code:'KeyZ',ctrlKey:!meta,metaKey:meta,shiftKey:shift,target,preventDefault(){prevented=true;}};keyListeners[0](event);return prevented;}
state.map[0]=[1,3,1,0];state.animation=[0,1,3];let saves=0;projectPersistence=()=>saves++;
const createElement=document.createElement;let scrolls=0;
document.createElement=tag=>Object.assign(createElement(tag),{scrollIntoView(){scrolls++;}});
for(const index of [0,1,3]){
 active=index;selectedLayer=current().layers.length-1;const original=JSON.stringify(state),layerBefore=selectedLayer;
 $('deleteSprite').onclick();const deleted=JSON.stringify(state);check(deleted!==original,'Delete must change project');
 const beforeScroll=scrolls;
 check(key({target:{tagName:'INPUT',type:'range'}}),'Ctrl Z should work when a slider has focus');
 check(JSON.stringify(state)===original,'Restore sprite, name, layer pixels, map stacks, order and animation membership');
 check(active===index&&selectedLayer===layerBefore,'Reselect restored sprite and layer');
 check(key({shift:true}),'Ctrl Shift Z is handled');check(JSON.stringify(state)===deleted,'Redo deletion');
 check(key({meta:true}),'Cmd Z is handled');check(JSON.stringify(state)===original,'Mac shortcut restores sprite');
 check(scrolls===beforeScroll,'Undo and redo must not call scrollIntoView');
}
$('deleteSprite').onclick();const beforeText=JSON.stringify(state);
check(!key({target:{tagName:'INPUT',type:'text'}}),'Keep native text undo');check(JSON.stringify(state)===beforeText,'Text shortcut must not restore sprite');
check(!key({target:{tagName:'DIV',isContentEditable:true}}),'Keep contenteditable undo');
check(key(),'Restore from button focus');check(saves>=13,'Restoration schedules project saving');
while(state.sprites.length>1)$('deleteSprite').onclick();const historyLength=history.length;$('deleteSprite').onclick();check(history.length===historyLength,'Refusing to delete last sprite must not create undo');
console.log('PASS: Ctrl/Cmd Z restores deleted sprites and selection, map/animation references, redo, saving and native text undo.');
`,sandbox);
