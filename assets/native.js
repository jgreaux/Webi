(function(){
'use strict';
if(window!==window.top || !__WEBDESK_ALLOWED__) { delete window.__webdeskCreate; return; }
const sendNative=window.ipc.postMessage.bind(window.ipc);
let serial=0;const pending=new Map();
Object.defineProperty(window,'__webdeskReply',{value:r=>{const p=pending.get(r.id);if(!p)return;pending.delete(r.id);r.error?p.reject(Error(r.error)):p.resolve(r.value);}});
const api=window.__webdeskCreate(async(scope,method,args)=>{
 const original=method,hasCollection=args.length>0;
 // JSON text crosses the bridge as a string: this preserves JSON.stringify's
 // exact number spelling and escaped lone surrogates without decoding in Rust.
 if(scope==='db' && ['set','get','list'].includes(method)){
  if(method==='set')args=[args[0],args[1],JSON.stringify(args[2])];
  method+='Serialized';
 }
 // Encode file bytes before JSON transport so control characters cannot expand
 // a valid 32 MiB file beyond the IPC envelope limit.
 if((scope==='fs'||scope==='source')&&method==='writeFile'&&args[2]==='utf8'){
  const bytes=new TextEncoder().encode(args[1]);let binary='';
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  args=[args[0],btoa(binary),'base64'];
 }
 const result=await new Promise((resolve,reject)=>{
  const id=++serial;pending.set(id,{resolve,reject});
  try{sendNative(JSON.stringify({id,scope,method,args}));}catch(e){pending.delete(id);reject(e);}
 });
 if(scope==='db'&&original==='get')return result===null?null:JSON.parse(result);
 if(scope==='db'&&original==='list'&&hasCollection)return result.map(({id,payload})=>({id,payload:JSON.parse(payload)}));
 return result;
});
Object.defineProperty(window,'webdesk',{value:api,writable:false,configurable:false});
delete window.__webdeskCreate;
})();
