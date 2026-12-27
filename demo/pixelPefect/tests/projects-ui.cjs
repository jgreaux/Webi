const vm=require('vm'),fs=require('fs'),assert=require('assert');const elements=new Map();const context={clearRect(){},drawImage(){},fillRect(){},getImageData(){return {data:[169,198,91,255]}}};function el(){return {value:'',style:{},dataset:{},classList:{toggle(){},add(){},remove(){}},parentElement:{clientWidth:800},clientWidth:800,firstChild:{},children:[],getContext:()=>context,append(...a){this.children.push(...a)},replaceChildren(){this.children=[]},setAttribute(){},addEventListener(){},removeAttribute(){},getBoundingClientRect(){return {left:0,top:0,width:448,height:448}},setPointerCapture(){},showModal(){this.open=true},close(){this.open=false},click(){this.onclick?.()},toBlob(fn){fn({})}}}const document={getElementById(id){if(!elements.has(id))elements.set(id,el());return elements.get(id)},createElement:el,createTextNode:s=>s,querySelector(){return null},querySelectorAll(){return []},addEventListener(){}};const {fakeFs,localStore}=require('./project-store.cjs');const fsMock=fakeFs();const sandbox={webdesk:{fs:fsMock},ProjectStore:require('../dist/project-store.js').ProjectStore,PixelImport:require('../dist/pixel-import.js'),document,localStorage:localStore(),window:{addEventListener(){}},setTimeout(){},clearTimeout(){},setInterval(){},clearInterval(){},Blob,URL:{createObjectURL(){return 'blob:x'},revokeObjectURL(){}},prompt(){},console};vm.createContext(sandbox);vm.runInContext(fs.readFileSync(require('path').join(__dirname,'../dist/app.js'),'utf8'),sandbox);vm.runInContext(fs.readFileSync(require('path').join(__dirname,'../dist/projects-ui.js'),'utf8'),sandbox);
vm.runInContext(`(async()=>{
 await saveCurrentProject();const originalId=projectId,original=JSON.stringify(state);
 const second=newProjectState('Deuxième');const secondId=projectStore.id();await projectStore.save(secondId,second);
 activateProject(secondId,second);state.map[0]=[0,0];persist();await saveCurrentProject();
 const firstSaved=await projectStore.read(originalId);activateProject(firstSaved.id,firstSaved.project);
 if(JSON.stringify(state)!==original)throw Error('Project data leaked across documents');
 if(history.length||future.length)throw Error('History leaked across documents');
 const imported=newProjectState('Import JSON');await importProjectToLibrary(imported);
 if(state.name!=='Import JSON'||projectId===originalId)throw Error('Import must create a separate project');
 const listing=await projectStore.list();if(listing.records.length!==3)throw Error('Missing projects');
 if(typeof $('exportProject').onclick!=='function'||typeof $('download').onclick!=='function')throw Error('Exports missing');

 const timers=new Set();
 setTimeout=(fn,ms)=>{if(ms===700)timers.add(fn);return fn;};
 clearTimeout=id=>timers.delete(id);
 function tick700(){for(const fn of [...timers]){timers.delete(fn);fn();}}
 const touch=(pointerId,x)=>({pointerId,pointerType:'touch',button:0,clientX:x*7+1,clientY:1,preventDefault(){}});
 canvas.onpointerdown(touch(1,0));canvas.onpointerup(touch(1,0));
 if(timers.size!==1)throw Error('The first stroke should schedule a 700 ms autosave');
 canvas.onpointerdown(touch(2,2));tick700();await projectStore.queue;
 canvas.onpointermove(touch(2,4));canvas.onpointerup(touch(2,4));
 if(pixels()[3]!==color||pixels()[4]!==color||history.length!==2)throw Error('Autosave interrupted the next stroke');
 tick700();const saved=await projectStore.read(projectId);
 if(JSON.stringify(saved.project)!==JSON.stringify(state))throw Error('Autosave missed the completed stroke');

 webdesk.fs.fail=true;const beforeFailure=projectId;const ok=await projectAction(async()=>{await saveCurrentProject();activateProject(secondId,second);});
 if(ok||projectId!==beforeFailure)throw Error('Failed save must prevent switching');
 console.log('PASS: project switching, independent history, JSON import, preserved exports and failed-save protection.');
})()`,sandbox).catch(e=>{console.error(e);process.exitCode=1});
