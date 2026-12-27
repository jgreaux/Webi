const vm = require('node:vm');
const {fakeFs,localStore} = require('./project-store.cjs');
const fsMock = fakeFs();
const sandbox = require('./editor.cjs')({webdesk: {fs: fsMock}, localStorage: localStore()});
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
 const firstStroke=JSON.stringify(state);
 canvas.onpointerdown(touch(2,2));canvas.onpointermove(touch(2,3));tick700();await projectStore.queue;
 if(JSON.stringify((await projectStore.read(projectId)).project)!==firstStroke)throw Error('Autosave included an uncommitted stroke');
 canvas.onpointermove(touch(2,4));canvas.onpointerup(touch(2,4));
 if(pixels()[3]!==color||pixels()[4]!==color||history.length!==2)throw Error('Autosave interrupted the next stroke');
 tick700();const saved=await projectStore.read(projectId);
 if(JSON.stringify(saved.project)!==JSON.stringify(state))throw Error('Autosave missed the completed stroke');

 $('copyLayer').click();$('duplicateSprite').click();$('pasteLayer').click();
 tick700();const layered=await projectStore.read(projectId);
 if(layered.project.sprites.length!==2||layered.project.sprites[1].layers.length!==2)throw Error('Missing sprite and layer copies');
 if(JSON.stringify(layered.project)!==JSON.stringify(state)||'layerClipboard' in state)throw Error('Layer clipboard must stay out of the project');
 setTool('select');canvas.onpointerdown(touch(3,0));canvas.onpointerup(touch(3,0));
 $('copySelection').click();$('pasteSelection').click();
 canvas.onpointerdown(touch(4,10));canvas.onpointerup(touch(4,10));
 if(selection.preview()[10]!==color)throw Error('Missing floating copy');
 await saveCurrentProject();
 if(JSON.stringify((await projectStore.read(projectId)).project)!==JSON.stringify(layered.project))throw Error('Saved a floating paste');
 activateProject(secondId,second);
 if(!$('pasteLayer').disabled||layerClipboard!==null)throw Error('Layer clipboard leaked into another project');
 if(!$('pasteSelection').disabled||!$('selectionBox').hidden||selection.preview())throw Error('Selection leaked into another project');

 webdesk.fs.fail=true;const beforeFailure=projectId;const ok=await projectAction(async()=>{await saveCurrentProject();activateProject(firstSaved.id,firstSaved.project);});
 if(ok||projectId!==beforeFailure)throw Error('Failed save must prevent switching');
 console.log('PASS: project switching, independent history, JSON import, preserved exports and failed-save protection.');
})()`,sandbox).catch(e=>{console.error(e);process.exitCode=1});
