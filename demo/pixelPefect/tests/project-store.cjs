const {ProjectStore}=require('../dist/project-store.js');
const assert=require('node:assert/strict');
function fakeFs(){const files=new Map(),dirs=new Set();return {files,dirs,fail:false,calls:[],async exists(p){return dirs.has(p)||files.has(p)},async mkdir(p){dirs.add(p)},async readDirectory(p){return [...files.keys()].filter(k=>k.startsWith(p+'/')).map(path=>({name:path.split('/').pop()}))},async readFile(p,encoding){assert.equal(encoding,'utf8');if(!files.has(p))throw Error('missing');return files.get(p)},async writeFile(p,text,encoding){assert.equal(encoding,'utf8');if(this.fail)throw Error('offline');files.set(p,text);this.calls.push(p)},async remove(p){if(!files.delete(p))throw Error('missing')}};}
function localStore(){const data=new Map();return {get length(){return data.size},key(i){return [...data.keys()][i]},getItem(k){return data.get(k)||null},setItem(k,v){data.set(k,v)},removeItem(k){data.delete(k)}};}
async function main(){
 const fs=fakeFs(),local=localStore(),valid=p=>p&&typeof p.name==='string',store=new ProjectStore(fs,local,valid);
 const first={name:'A',sprites:[{layers:[{pixels:['#ff0000']}]}],map:[[0,0]],animation:[0]};
 await store.save('p-one',first);first.name='changed';
 await store.save('p-two',{name:'B'});assert.equal((await store.list()).records.length,2);
 assert.equal((await store.read('p-one')).project.name,'A','Saved documents are isolated');
 assert.deepEqual((await store.read('p-one')).project.map,[[0,0]]);
 await Promise.all([store.save('p-one',{name:'old'}),store.save('p-one',{name:'new'})]);assert.equal((await store.read('p-one')).project.name,'new','Writes serialize');
 fs.fail=true;await assert.rejects(store.save('p-one',{name:'failure'}));assert.equal((await store.read('p-one')).project.name,'new','Failed write preserves old saved state');fs.fail=false;
 await store.save('p-one',{name:'recovered'});assert.equal((await store.read('p-one')).project.name,'recovered','Queue recovers after failure');
 fs.files.set('pixelatelier/projects/p-bad.pixel.json','broken');assert.deepEqual((await store.list()).errors,['p-bad']);
 await store.remove('p-two');await assert.rejects(store.read('p-two'));await assert.rejects(store.read('../outside'));
 assert.ok(fs.dirs.has('pixelatelier/projects'));
 const fallback=new ProjectStore(null,local,valid);await fallback.save('p-local',{name:'Local'});assert.equal((await fallback.list()).records.length,1);await fallback.remove('p-local');assert.equal((await fallback.list()).records.length,0);
 console.log('PASS: Webdesk calls, independent projects, ordered writes, failure recovery, corrupt files, deletion and browser fallback.');
}
module.exports={fakeFs,localStore};if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
