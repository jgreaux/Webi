const vm=require('vm'),fs=require('fs'),assert=require('assert');const elements=new Map();const context={clearRect(){},drawImage(){},fillRect(){},getImageData(){return {data:[169,198,91,255]}}};function el(){return {value:'',style:{},dataset:{},classList:{toggle(){},add(){},remove(){}},parentElement:{clientWidth:800},clientWidth:800,firstChild:{},children:[],getContext:()=>context,append(...a){this.children.push(...a)},replaceChildren(){this.children=[]},setAttribute(){},addEventListener(){},removeAttribute(){},getBoundingClientRect(){return {left:0,top:0,width:448,height:448}},setPointerCapture(){},showModal(){this.open=true},close(){this.open=false},click(){this.onclick?.()},toBlob(fn){fn({})}}}const document={getElementById(id){if(!elements.has(id))elements.set(id,el());return elements.get(id)},createElement:el,createTextNode:s=>s,querySelectorAll(){return []},addEventListener(){}};const sandbox={PixelImport:require('../dist/pixel-import.js'),document,localStorage:{getItem(){return null},setItem(){}},window:{},setTimeout(){},setInterval(){},clearInterval(){},Blob,URL:{createObjectURL(){return 'blob:x'},revokeObjectURL(){}},prompt(){},console};vm.createContext(sandbox);vm.runInContext(fs.readFileSync(require('path').join(__dirname,'../dist/app.js'),'utf8'),sandbox);vm.runInContext(`
function check(value,message){if(!value)throw Error(message);}
const originals=[...state.sprites];state.map[0]=[3,0,2,0];state.map[1]=1;state.animation=[0,2];active=0;selectedLayer=1;
let saves=0;projectPersistence=()=>saves++;
const before=JSON.stringify(state);
reorderSprite(0,3);
check(state.sprites.map(s=>s.name).join('|')===[originals[1],originals[2],originals[3],originals[0]].map(s=>s.name).join('|'),'Move first to last');
check(current()===originals[0]&&active===3&&selectedLayer===1,'Keep active sprite and layer');
check(state.map[0].join(',')==='2,3,1,3'&&state.map[1]===0,'Remap stacked, duplicate and legacy map references');
check(state.map[2]===null,'Preserve empty legacy cells');
check(state.animation.join(',')==='1,3','Keep animation membership in new collection order');
check(valid(state)&&saves===1,'Save valid reordered project');
undo();check(JSON.stringify(state)===before,'Undo entire reordering');redo();check(state.map[0].join(',')==='2,3,1,3','Redo reordering');
reorderSprite(3,1);check(state.sprites[1].name===originals[0].name,'Move last into middle');
const unchanged=JSON.stringify(state),count=history.length;
reorderSprite(1,1);reorderSprite(-1,1);reorderSprite(1,999);
check(JSON.stringify(state)===unchanged&&history.length===count,'Invalid and unchanged moves are no-ops');
active=1;$('spritePrevious').onclick();check(active===0,'Previous button tracks active sprite');$('spriteNext').onclick();check(active===1,'Next button tracks active sprite');
// Exercise insertion on both sides of a drag target through the actual UI handlers.
lists();const firstWrapper=$('sprites').children[0],lastWrapper=$('sprites').children[3],firstName=state.sprites[0].name;
const transfer={setData(){}};firstWrapper.children[0].ondragstart({dataTransfer:transfer});
lastWrapper.ondrop({preventDefault(){},clientX:448});check(state.sprites[3].name===firstName,'Drop after target');
lists();const movedWrapper=$('sprites').children[3],target=$('sprites').children[0];
movedWrapper.children[0].ondragstart({dataTransfer:transfer});target.ondrop({preventDefault(){},clientX:0});
check(state.sprites[0].name===firstName,'Drop before target');
check(valid(JSON.parse(JSON.stringify(state))),'Reordered projects remain exportable/importable');
console.log('PASS: reorder buttons and drag insertion, active sprite, maps and stack order, animation membership, undo/redo and persistence.');
`,sandbox);
