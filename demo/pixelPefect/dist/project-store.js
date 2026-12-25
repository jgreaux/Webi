(function(root){
'use strict';
const directory='pixelatelier/projects';
class ProjectStore {
  constructor(fs,local,validate){this.fs=fs;this.local=local;this.validate=validate;this.queue=Promise.resolve();}
  get backend(){return this.fs?'Webdesk':'Navigateur';}
  serial(action){const result=this.queue.then(action);this.queue=result.catch(()=>{});return result;}
  id(){return 'p-'+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));}
  path(id){if(!/^p-[a-z0-9-]+$/i.test(id))throw Error('Identifiant invalide');return directory+'/'+id+'.pixel.json';}
  async ready(){if(!this.fs)return;for(const path of ['pixelatelier',directory])if(!await this.fs.exists(path))await this.fs.mkdir(path);}
  decode(text,id){const record=JSON.parse(text);if(record.id!==id||record.version!==1||!this.validate(record.project))throw Error('Projet invalide');return record;}
  read(id){return this.serial(async()=>{const path=this.path(id);const text=this.fs?await this.fs.readFile(path,'utf8'):this.local.getItem('pixelatelier-project:'+id);if(!text)throw Error('Projet introuvable');return this.decode(text,id);});}
  save(id,project){const snapshot=JSON.parse(JSON.stringify(project));return this.serial(async()=>{if(!this.validate(snapshot))throw Error('Projet invalide');const path=this.path(id);const record={version:1,id,updatedAt:new Date().toISOString(),project:snapshot};const text=JSON.stringify(record);if(this.fs){await this.ready();await this.fs.writeFile(path,text,'utf8');}else this.local.setItem('pixelatelier-project:'+id,text);return record;});}
  remove(id){return this.serial(async()=>{const path=this.path(id);if(this.fs)await this.fs.remove(path);else this.local.removeItem('pixelatelier-project:'+id);});}
  list(){return this.serial(async()=>{
    let ids=[];
    if(this.fs){await this.ready();const result=await this.fs.readDirectory(directory);const entries=Array.isArray(result)?result:result?.entries;if(!Array.isArray(entries))throw Error('Liste de fichiers non reconnue');ids=entries.map(entry=>typeof entry==='string'?entry:entry.name||entry.path||'').map(name=>name.split('/').pop()).filter(name=>/^p-[a-z0-9-]+\.pixel\.json$/i.test(name)).map(name=>name.slice(0,-11));}
    else for(let i=0;i<this.local.length;i++){const key=this.local.key(i);if(key?.startsWith('pixelatelier-project:'))ids.push(key.slice(21));}
    const records=[],errors=[];
    for(const id of ids){try{const text=this.fs?await this.fs.readFile(this.path(id),'utf8'):this.local.getItem('pixelatelier-project:'+id);records.push(this.decode(text,id));}catch{errors.push(id);}}
    return {records:records.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)),errors};
  });}
}
if(typeof module!=='undefined'&&module.exports)module.exports={ProjectStore};else root.ProjectStore=ProjectStore;
})(globalThis);
