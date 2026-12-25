const vm=require('vm'),fs=require('fs'),assert=require('assert');const elements=new Map();const context={clearRect(){},drawImage(){},fillRect(){},getImageData(){return {data:[169,198,91,255]}}};function el(){return {value:'',style:{},dataset:{},classList:{toggle(){},add(){},remove(){}},parentElement:{clientWidth:800},clientWidth:800,firstChild:{},children:[],getContext:()=>context,append(...a){this.children.push(...a)},replaceChildren(){this.children=[]},setAttribute(){},focus(){},select(){},addEventListener(){},removeAttribute(){},getBoundingClientRect(){return {left:0,top:0,width:448,height:448}},setPointerCapture(){},showModal(){this.open=true},close(){this.open=false},click(){this.onclick?.()},toBlob(fn){fn({})}}}const document={getElementById(id){if(!elements.has(id))elements.set(id,el());return elements.get(id)},createElement:el,createTextNode:s=>s,querySelectorAll(){return []},addEventListener(){}};const sandbox={PixelImport:require('../dist/pixel-import.js'),document,localStorage:{getItem(){return null},setItem(){}},window:{},setTimeout(){},setInterval(){},clearInterval(){},Blob,URL:{createObjectURL(){return 'blob:x'},revokeObjectURL(){}},prompt(){},console};vm.createContext(sandbox);vm.runInContext(fs.readFileSync(require('path').join(__dirname,'../dist/app.js'),'utf8'),sandbox);vm.runInContext(`
function check(value,message){if(!value)throw Error(message);}
const card=$('sprites').children[1].children[1];
card.onclick();check(active===1,'Select another sprite');
check($('sprites').children[1].children[1]===card,'First click must preserve the card for native double-click');
card.onclick();check($('sprites').children[1].children[1]===card,'Second click must preserve the card');
card.ondblclick();check($('renameSpriteDialog').open,'Double-click opens rename dialog');
check($('spriteNameInput').value===state.sprites[1].name,'Prefill the selected name');
const original=JSON.stringify(state);let saves=0;projectPersistence=()=>saves++;
$('spriteNameInput').value='  ';$('spriteRenameForm').onsubmit({preventDefault(){}});
check(JSON.stringify(state)===original&&$('renameSpriteDialog').open,'Reject blank names without closing');
$('spriteNameInput').value='  Mon gardien  ';$('spriteRenameForm').onsubmit({preventDefault(){}});
check(state.sprites[1].name==='Mon gardien'&&!$('renameSpriteDialog').open,'Save trimmed name');
check($('canvasTitle').textContent==='Mon gardien'&&saves===1,'Refresh editor and schedule project persistence');
check(valid(state),'Renamed project remains valid');
undo();check(JSON.stringify(state)===original,'Undo restores previous name');redo();check(state.sprites[1].name==='Mon gardien','Redo name change');
const beforeCancel=JSON.stringify(state);$('renameSprite').onclick();$('spriteNameInput').value='Annulé';$('cancelSpriteRename').onclick();
check(JSON.stringify(state)===beforeCancel&&!$('renameSpriteDialog').open,'Cancel preserves data');
$('renameSprite').onclick();$('spriteNameInput').value=current().name;const count=history.length;$('spriteRenameForm').onsubmit({preventDefault(){}});check(history.length===count,'Unchanged names do not create history');
console.log('PASS: persistent cards for double-click, rename button, validation, cancellation, undo/redo and saving.');
`,sandbox);
