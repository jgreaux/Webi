window.addEventListener('DOMContentLoaded',async()=>{
 if(location.protocol!=='webdesk:')return;
 const check=(v,m)=>{if(!v)throw Error(m);};
 try {
  check(webdesk.version===2,'version');
  const phase=window.__webdeskSmokePhase;
  if(phase===0){
   check(localStorage.getItem('smoke')===null,'profil neuf');localStorage.setItem('smoke','persistant');
   await webdesk.fs.writeFile('nested/check.txt','été');
   check(await webdesk.fs.readFile('nested/check.txt')==='été','UTF-8');
   check(await webdesk.fs.readFile('nested/check.txt','base64')==='w6l0w6k=','base64');
   check(!(await webdesk.source.exists('nested/check.txt')),'isolation fs/source');
   await webdesk.source.writeFile('test-source.txt','source');
   check(await webdesk.source.readFile('test-source.txt')==='source','source');
   await webdesk.db.set('test','B',{value:1});await webdesk.db.set('test','A',{value:2});
   await webdesk.db.set('json','edge',{s:'\ud800',n:1e20});check((await webdesk.db.get('json','edge')).s==='\ud800','JSON.stringify exact');
   const rows=await webdesk.db.list('test');check(rows[0].id==='A'&&rows.length===2,'SQLite tri');
   let rejected=false;try{await webdesk.db.list(undefined);}catch{rejected=true;}check(rejected,'list(undefined)');
   rejected=false;try{await webdesk.fs.readFile('../library.json');}catch{rejected=true;}check(rejected,'confinement');
  }else if(phase===1||phase===3){
   check(localStorage.getItem('smoke')==='persistant','stockage navigateur conservé');
   check(await webdesk.fs.readFile('nested/check.txt')==='été','fichiers conservés');
   check((await webdesk.db.get('test','A')).value===2,'SQLite conservé');
   check(!(await webdesk.source.exists('test-source.txt')),'nouvelle révision des sources');
  }else if(phase===2){
   check(localStorage.getItem('smoke')===null,'isolation navigateur');
   check(!(await webdesk.fs.exists('nested/check.txt')),'isolation fichiers');
   check(await webdesk.db.get('test','A')===null,'isolation SQLite');
  }
  await webdesk.fs.writeFile('__smoke_result.json',JSON.stringify({ok:true,phase}));
 }catch(e){await webdesk.fs.writeFile('__smoke_result.json',JSON.stringify({ok:false,error:e.message,phase:window.__webdeskSmokePhase}));}
});
