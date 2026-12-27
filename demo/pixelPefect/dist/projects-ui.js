'use strict';
const projectStore=new ProjectStore(typeof webdesk!=='undefined'?webdesk.fs:null,localStorage,valid);
let projectId,projectSaveTimer=null,projectBusy=false;
try{const recovery=JSON.parse(localStorage.getItem('pixelatelier-recovery'));if(recovery&&valid(recovery.project)&&/^p-[a-z0-9-]+$/i.test(recovery.id)){state=recovery.project;active=selectedLayer=playIndex=0;lists();}const id=recovery&&valid(recovery.project)?recovery.id:localStorage.getItem('pixelatelier-active-project');projectId=/^p-[a-z0-9-]+$/i.test(id||'')?id:projectStore.id();}catch{projectId=projectStore.id();}
function rememberProject(){try{localStorage.setItem('pixelatelier-active-project',projectId);}catch{}}
rememberProject();
function projectStatus(message){$('saveState').textContent=message;}
async function saveCurrentProject(finishStroke=true){
  if(finishStroke)finish();
  clearTimeout(projectSaveTimer);
  const id=projectId,content=JSON.stringify(state);
  projectStatus('Enregistrement…');
  try{await projectStore.save(id,JSON.parse(content));if(id===projectId&&content===JSON.stringify(state))projectStatus('Enregistré · '+projectStore.backend);}
  catch(error){if(id===projectId)projectStatus('Échec d’enregistrement · brouillon local');throw error;}
}
projectPersistence=()=>{
  try{localStorage.setItem('pixelatelier-recovery',JSON.stringify({id:projectId,project:state}));}catch{}rememberProject();clearTimeout(projectSaveTimer);projectStatus('Brouillon local · en attente');
  projectSaveTimer=setTimeout(()=>{
    // Drafts are outside state. Save the last completed edit even during a pinch.
    saveCurrentProject(false).catch(()=>{});
  },700);
};
function activateProject(id,project){
  input.finish(false);selection.reset();layerClipboard=null;
  clearTimeout(projectSaveTimer);stopPlayback();projectId=id;state=project;active=selectedLayer=playIndex=0;history=[];future=[];onion=false;$('onion').classList.toggle('selected',false);rememberProject();
  // Cache the selected document for recovery without scheduling another file write.
  try{localStorage.setItem('pixelatelier-recovery',JSON.stringify({id:projectId,project:state}));localStorage.setItem('pixelatelier-v1',JSON.stringify(state));}catch{}
  setMode('sprite');projectStatus('Enregistré · '+projectStore.backend);
}
function newProjectState(name){return {name,sprites:[{name:'Sprite 1',layers:[layer('Calque 1')]}],animation:[],map:Array.from({length:48},()=>[])};}
async function projectAction(action){
  if(projectBusy)return;projectBusy=true;$('projectsError').textContent='';
  const controls=[...document.querySelectorAll('header button, header input, #projectsDialog button')];const disabled=controls.map(b=>b.disabled);controls.forEach(b=>b.disabled=true);
  const main=document.querySelector('main');if(main)main.inert=true;
  try{await action();return true;}catch(error){$('projectsError').textContent='Opération impossible. Le projet courant est conservé ; réessayez ou exportez-le en JSON.';toast('Échec de l’opération sur les projets');return false;}
  finally{controls.forEach((b,i)=>b.disabled=disabled[i]);if(main)main.inert=false;projectBusy=false;}
}
async function refreshProjectLibrary(){
  $('projectsBackend').textContent=projectStore.fs?'Vos projets sont enregistrés dans Webdesk.':'Webdesk indisponible : bibliothèque dans ce navigateur.';
  const {records,errors}=await projectStore.list();$('projectList').replaceChildren();
  $('projectsMessage').textContent=records.length?records.length+' projet(s) enregistré(s)':'Aucun projet enregistré. Enregistrez votre création ou créez un projet.';
  if(errors.length)$('projectsError').textContent=errors.length+' fichier(s) illisible(s), laissés intacts.';
  for(const record of records){
    const row=document.createElement('div');row.className='project-row';
    const details=document.createElement('div'),title=document.createElement('strong'),meta=document.createElement('small');title.textContent=record.project.name+(record.id===projectId?' · actuel':'');
    meta.textContent=record.project.sprites.length+' sprite(s) · '+new Date(record.updatedAt).toLocaleString('fr-FR');details.append(title,meta);
    const actions=document.createElement('div');
    function button(label,action){const b=document.createElement('button');b.textContent=label;b.onclick=()=>projectAction(action);actions.append(b);}
    button('Ouvrir',async()=>{await saveCurrentProject();const saved=await projectStore.read(record.id);activateProject(saved.id,saved.project);$('projectsDialog').close();});
    button('Renommer',async()=>{const name=prompt('Nom du projet',record.project.name)?.trim();if(!name)return;await saveCurrentProject();if(record.id===projectId){snapshot();state.name=name.slice(0,80);persist();lists();await saveCurrentProject();}else{const saved=await projectStore.read(record.id);saved.project.name=name.slice(0,80);await projectStore.save(saved.id,saved.project);}await refreshProjectLibrary();});
    button('Supprimer',async()=>{if(!confirm('Supprimer définitivement « '+record.project.name+' » ?'))return;clearTimeout(projectSaveTimer);await projectStore.queue;await projectStore.remove(record.id);if(record.id===projectId){activateProject(projectStore.id(),newProjectState('Nouveau projet'));persist();await saveCurrentProject();}else await saveCurrentProject();await refreshProjectLibrary();});
    row.append(details,actions);$('projectList').append(row);
  }
}
$('projects').onclick=()=>{$('projectsDialog').showModal();projectAction(refreshProjectLibrary);};
$('refreshProjects').onclick=()=>projectAction(refreshProjectLibrary);
$('saveProject').onclick=()=>projectAction(async()=>{await saveCurrentProject();toast('Projet enregistré · '+projectStore.backend);});
$('newProject').onclick=()=>projectAction(async()=>{
  const name=prompt('Nom du nouveau projet','Nouveau projet')?.trim();if(!name)return;
  await saveCurrentProject();const project=newProjectState(name.slice(0,80)),id=projectStore.id();await projectStore.save(id,project);activateProject(id,project);await refreshProjectLibrary();
});
$('duplicateProject').onclick=()=>projectAction(async()=>{
  await saveCurrentProject();const project=JSON.parse(JSON.stringify(state));project.name=(project.name+' · copie').slice(0,80);const id=projectStore.id();await projectStore.save(id,project);activateProject(id,project);await refreshProjectLibrary();
});
async function importProjectToLibrary(project){
  if(projectBusy)throw Error('Une opération est en cours');
  const success=await projectAction(async()=>{await saveCurrentProject();const id=projectStore.id();await projectStore.save(id,project);activateProject(id,project);});if(!success)throw Error('Import non enregistré');
}
projectStatus('Brouillon local · '+projectStore.backend);
window.addEventListener('beforeunload',()=>{clearTimeout(projectSaveTimer);/* Local recovery cache is updated at every edit. */});
