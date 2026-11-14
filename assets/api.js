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
