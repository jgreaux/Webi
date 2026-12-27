const vm = require('node:vm');
const sandbox = require('./editor.cjs')();
vm.runInContext(`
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
