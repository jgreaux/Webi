/* WebDesk v2 — autonome ; voir docs/API.md */
if (!window.webdesk || window.webdesk.version !== 2) {
// Shared API validation. Native and browser transports use exactly the same wrappers.
(function (global) {
'use strict';
const bytes = s => new TextEncoder().encode(s).length;
function validUnicode(s){if(new TextDecoder().decode(new TextEncoder().encode(s))!==s)throw Error('Chaîne UTF-8 invalide');}
function key(s) { if(typeof s !== 'string' || !s.trim() || s.includes('\0') || bytes(s)>512) throw Error('Collection/id : chaîne non blanche de 512 octets maximum, sans NUL'); validUnicode(s); return s; }
function path(s) {
 if(typeof s !== 'string' || s.length>32768 || s.includes('\0') || s.includes('\\') || s.includes(':') || s.startsWith('/') || s.split('/').includes('..')) throw Error('Chemin relatif invalide');
 validUnicode(s); const parts=s.split('/').filter(Boolean);
 for(const p of parts) if(/[ .]$/.test(p) || /^(CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(?:\.|$)/i.test(p)) throw Error('Nom de fichier non portable');
 return parts.join('/');
}
function encoding(e) { if(e!=='utf8' && e!=='base64') throw Error('Encodage : utf8 ou base64'); return e; }
function create(send) {
 const space=scope=>Object.freeze({
  readFile:async(p,e='utf8')=>send(scope,'readFile',[path(p),encoding(e)]),
  writeFile:async(p,c,e='utf8')=>{if(typeof c!=='string') throw Error('Contenu chaîne attendu');encoding(e);const size=e==='utf8'?bytes(c):Math.floor(c.length*3/4)-(c.endsWith('==')?2:c.endsWith('=')?1:0);if(size>33554432)throw Error('Fichier supérieur à 32 Mio');return send(scope,'writeFile',[path(p),c,e]);},
  readDirectory:async(p='')=>send(scope,'readDirectory',[path(p)]),
  mkdir:async p=>send(scope,'mkdir',[path(p)]),
  exists:async p=>send(scope,'exists',[path(p)]),
  remove:async p=>{p=path(p);if(!p)throw Error('Suppression de la racine interdite');return send(scope,'remove',[p]);}
 });
 return Object.freeze({version:2,fs:space('fs'),source:space('source'),db:Object.freeze({
  set:async(c,id,payload)=>{key(c);key(id);const text=JSON.stringify(payload);if(text===undefined) throw Error('Payload JSON attendu');const p=JSON.parse(text);if(!p || typeof p!=='object' || Array.isArray(p)) throw Error('Payload : objet JSON attendu');if(bytes(text)>1048576)throw Error('Payload supérieur à 1 Mio');return send('db','set',[c,id,p]);},
  get:async(c,id)=>send('db','get',[key(c),key(id)]),
  del:async(c,id)=>send('db','del',[key(c),key(id)]),
  list:async function(c,options={}) {if(arguments.length===0)return send('db','list',[]);key(c);if(!options || typeof options!=='object' || Array.isArray(options))throw Error('Options : objet attendu');const {limit=100,offset=0}=options;if(!Number.isInteger(limit)||limit<1||limit>1000||!Number.isSafeInteger(offset)||offset<0)throw Error('Pagination invalide');return send('db','list',[c,{limit,offset}]);}
 })});
}
Object.defineProperty(global,'__webdeskCreate',{value:create,configurable:true});
})(window);

(function(){
'use strict';
if(window.webdesk?.version===2){delete window.__webdeskCreate;return;}
const script=document.currentScript;
const base=new URL('.',script.src || location.href);
const project=script.dataset.webdeskApp || location.origin+base.pathname;
let opened;
const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error || Error('Erreur IndexedDB'));});
function open(){
 if(!opened)opened=Promise.resolve().then(()=>{
  if(location.protocol==='file:')throw Error('Utilisez un serveur HTTP local : file:// ne permet pas un stockage fiable');
  const k='webdesk.project.'+project;
  const old=localStorage.getItem(k);if(old)JSON.parse(old);
  localStorage.setItem(k,JSON.stringify({version:2,project}));
  return new Promise((resolve,reject)=>{
   const r=indexedDB.open('webdesk.v2.'+project,1);
   r.onupgradeneeded=()=>{r.result.createObjectStore('files',{keyPath:['space','path']});r.result.createObjectStore('documents',{keyPath:['collection','id']});};
   r.onsuccess=()=>{r.result.onversionchange=()=>r.result.close();resolve(r.result);};
   r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('IndexedDB bloquée par un autre onglet'));
  });
 });
 return opened;
}
async function tx(store,mode,work){
 const db=await open();const t=db.transaction(store,mode);const s=t.objectStore(store);
 const done=new Promise((resolve,reject)=>{t.oncomplete=resolve;t.onabort=()=>reject(t.error || Error('Transaction annulée'));t.onerror=()=>{};});
 // Attach a rejection handler immediately, including when work fails before completion.
 done.catch(()=>{});
 try {const v=await work(s);await done;return v;}catch(e){try{t.abort();}catch{}await done.catch(()=>{});throw e;}
}
const encoder=new TextEncoder();
const compare=(a,b)=>{const x=encoder.encode(a),y=encoder.encode(b);for(let i=0;i<Math.min(x.length,y.length);i++){if(x[i]!==y[i])return x[i]-y[i];}return x.length-y.length;};
function response(v){if(encoder.encode(JSON.stringify(v)).length>8388608)throw Error('Réponse supérieure à 8 Mio ; réduire limit');return v;}
function decode(content,e){if(e==='utf8')return encoder.encode(content);const s=atob(content);if(btoa(s)!==content)throw Error('Base64 invalide');return Uint8Array.from(s,c=>c.charCodeAt(0));}
function encode(bytes,e){if(e==='utf8')return new TextDecoder('utf-8',{fatal:true}).decode(bytes);let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);}
async function parents(s,space,path){
 const parts=path.split('/');parts.pop();let p='';
 for(const part of parts){p=p?p+'/'+part:part;const old=await request(s.get([space,p]));if(old&&!old.isDirectory)throw Error('Un parent est un fichier');if(!old)await request(s.put({space,path:p,isDirectory:true}));}
}
async function files(space,method,args){
 const [path,content,enc]=args;
 if(method==='readFile'&&!path)throw Error('Le chemin est un dossier');
 if(method==='readFile'){
  let entry=await tx('files','readonly',s=>request(s.get([space,path])));
  if(!entry && space==='source'){
   const u=new URL(path.split('/').map(encodeURIComponent).join('/'),base);
   const r=await fetch(u,{redirect:'error',credentials:'same-origin'});if(!r.ok)throw Error('Lecture HTTP : '+r.status);
   const bytes=new Uint8Array(await r.arrayBuffer());if(bytes.length>33554432)throw Error('Fichier supérieur à 32 Mio');
   entry=await tx('files','readwrite',async s=>{const existing=await request(s.get([space,path]));if(existing)return existing;await parents(s,space,path);const value={space,path,isDirectory:false,bytes};await request(s.put(value));return value;});
  }
  if(!entry || entry.isDirectory)throw Error('Fichier absent ou chemin de dossier');
  return encode(entry.bytes,args[1]);
 }
 return tx('files',method==='exists'||method==='readDirectory'?'readonly':'readwrite',async s=>{
  const old=path?await request(s.get([space,path])):{isDirectory:true};
  if(method==='exists')return !!old;
  if(method==='writeFile'){
   if(!path || old?.isDirectory)throw Error('Le chemin est un dossier');
   const bytes=decode(content,enc);if(bytes.length>33554432)throw Error('Fichier supérieur à 32 Mio');await parents(s,space,path);await request(s.put({space,path,isDirectory:false,bytes}));return null;
  }
  if(method==='mkdir'){if(old&&!old.isDirectory)throw Error('Un fichier existe à ce chemin');if(path){await parents(s,space,path);await request(s.put({space,path,isDirectory:true}));}return null;}
  if(!old)throw Error('Chemin absent');
  if(method==='readDirectory' && !old.isDirectory)throw Error('Ce chemin est un fichier');
  const all=(await request(s.getAll())).filter(e=>e.space===space);
  if(method==='remove'){for(const e of all)if(e.path===path||e.path.startsWith(path+'/'))await request(s.delete([space,e.path]));return null;}
  if(method==='readDirectory'){const prefix=path?path+'/':'';return all.filter(e=>e.path.startsWith(prefix)&&!e.path.slice(prefix.length).includes('/')).map(e=>({name:e.path.slice(prefix.length),isDirectory:e.isDirectory})).sort((a,b)=>compare(a.name,b.name));}
  throw Error('Méthode inconnue');
 });
}
async function documents(method,args){
 return tx('documents',method==='set'||method==='del'?'readwrite':'readonly',async s=>{
  const [collection,id,payload]=args;
  if(method==='set'){await request(s.put({collection,id,payload}));return id;}
  if(method==='get')return (await request(s.get([collection,id])))?.payload ?? null;
  if(method==='del'){const old=await request(s.get([collection,id]));await request(s.delete([collection,id]));return !!old;}
  const all=await request(s.getAll());
  if(!args.length)return response([...new Set(all.map(e=>e.collection))].sort(compare));
  const {limit,offset}=id;
  return response(all.filter(e=>e.collection===collection).sort((a,b)=>compare(a.id,b.id)).slice(offset,offset+limit).map(({id,payload})=>({id,payload})));
 });
}
Object.defineProperty(window,'webdesk',{value:window.__webdeskCreate((scope,method,args)=>scope==='db'?documents(method,args):files(scope,method,args)),writable:false});
delete window.__webdeskCreate;
})();

}
