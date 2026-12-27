// Optional integration test. Playwright is not a runtime dependency.
const { chromium } = await import(process.env.BITSTUDIO_PLAYWRIGHT_MODULE || 'playwright');
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const output=path.resolve(process.env.BITSTUDIO_TEST_ARTIFACTS || fileURLToPath(new URL('../../../test-results/bitstudio/', import.meta.url)));
await fs.mkdir(output,{recursive:true});
const artifact=name=>path.join(output,name);
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
const context=await browser.newContext({viewport:{width:1440,height:1100},acceptDownloads:true});
const page=await context.newPage();
const results=[], errors=[];
page.on('pageerror', e=>errors.push(e.message));
let acceptDialogs=true;
page.on('dialog', d=>acceptDialogs?d.accept():d.dismiss());
await page.addInitScript(()=>{const Native=window.AudioContext; window.__audio=[];window.__nodes=[];if(Native)window.AudioContext=class extends Native {constructor(...args){super(...args);window.__audio.push(this);}createBufferSource(){const node=super.createBufferSource();const start=node.start.bind(node);node.start=(...args)=>{window.__nodes.push({node,args});return start(...args);};return node;}};});
async function check(name,fn){try{await fn();results.push({name,passed:true});console.log('PASS '+name);}catch(e){results.push({name,passed:false,error:e.stack});console.log('FAIL '+name+' '+e.message);await page.screenshot({path:artifact('failure-'+results.length+'.png'),fullPage:true});}}
const cell=(pitch=60,step=0)=>page.locator(`button[data-pitch="${pitch}"][data-step="${step}"]`);
const saved=()=>page.evaluate(async()=>JSON.parse(await webdesk.fs.readFile('composition.json','utf8')));
const waitSaved=()=>page.waitForFunction(()=>document.querySelector('#save-state').textContent==='Enregistré dans WebDesk');
async function download(id,path){const pending=page.waitForEvent('download');await page.locator(id).click();const d=await pending;await d.saveAs(path);return fs.readFile(path);}
try{
await page.goto(process.env.BITSTUDIO_URL || 'http://127.0.0.1:8848/');
await page.waitForFunction(()=>!document.querySelector('#name').disabled);
await check('initial blank and disabled transport/export',async()=>{assert.equal(await page.locator('#note-count').textContent(),'0 notes');assert(await page.locator('#play').isDisabled());assert(await page.locator('#export-wav').isDisabled());assert.equal(await page.evaluate(()=>webdesk.fs.exists('composition.json')),false);});
await check('Do4 step1 autosave through real webdesk.fs',async()=>{await cell().click();await waitSaved();const p=await saved();assert.equal(p.tracks[0].notes[0],60);assert.equal(p.tracks[1].notes[0],null);assert.equal(await cell().getAttribute('aria-pressed'),'true');});
await check('track independence and keyboard navigation',async()=>{await page.locator('#track-1').click();assert.equal(await cell().getAttribute('aria-pressed'),'false');await cell(67).click();await cell(67).press('ArrowUp');await page.keyboard.press('ArrowDown');assert.equal(await page.evaluate(()=>document.activeElement.dataset.pitch),'67');assert.equal(await page.locator('.note-cell[tabindex="0"]').count(),1);await page.keyboard.press(' ');assert.equal(await cell(67).getAttribute('aria-pressed'),'false');await page.keyboard.press(' ');await page.locator('#track-1').press('ArrowLeft');assert.equal(await page.locator('#track-0').getAttribute('aria-selected'),'true');assert.equal(await cell().getAttribute('aria-pressed'),'true');await waitSaved();});
await check('tempo validation and free step lengths preserve notes',async()=>{
  await page.locator('#bpm').fill('999');await page.locator('#bpm').press('Tab');assert.equal(await page.locator('#bpm').inputValue(),'120');
  await page.locator('#bpm').fill('150');await page.locator('#bpm').press('Tab');
  for(const steps of [1,7,17,33,64]){
    await page.locator('#steps').fill(String(steps));await page.locator('#steps').press('Tab');
    assert.equal(await page.locator('.note-cell').count(),25*steps);
    assert.equal(await page.locator('.step-label').last().textContent(),String(steps));
  }
  for(const invalid of ['0','1.5','601']){
    await page.locator('#steps').fill(invalid);await page.locator('#steps').press('Tab');assert.equal(await page.locator('#steps').inputValue(),'64');
  }
  await waitSaved();const p=await saved();assert.equal(p.bpm,150);assert.equal(p.steps,64);assert.equal(p.tracks[0].notes[0],60);
});
await check('real AudioContext starts advances playhead and Escape stops',async()=>{await page.locator('#play').click();await page.waitForFunction(()=>window.__audio[0]?.state==='running'&&!document.querySelector('#stop').disabled);const first=await page.evaluate(()=>window.__audio[0].currentTime);await page.waitForTimeout(200);assert((await page.evaluate(()=>window.__audio[0].currentTime))>first);assert(await page.locator('.is-playing').count()>0);await page.keyboard.press('Escape');assert(await page.locator('#stop').isDisabled());assert(!(await page.locator('#play').isDisabled()));assert.equal(await page.locator('.is-playing').count(),0);});
await check('six independent instruments and upper octave keyboard boundary',async()=>{
  assert.equal(await page.locator('[role="tab"]').count(),6);
  for(let i=0;i<6;i++){
    await page.locator(`#track-${i}`).click();
    await cell(84,3).click();await cell(84,3).press('ArrowUp');
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.pitch),'84');
    await waitSaved();assert.equal((await saved()).tracks[i].notes[3],84);
    await cell(84,3).click();
  }
  await page.locator('#track-5').press('ArrowRight');
  assert.equal(await page.locator('#track-0').getAttribute('aria-selected'),'true');
  await waitSaved();
});
await check('track selection preserves notes, persists and controls exported WAV',async()=>{
  assert.equal(await page.locator('#playback-tracks input:checked').count(),6);
  const before=(await saved()).tracks.map(t=>t.notes);
  for(let i=0;i<6;i++)await page.locator(`#enabled-${i}`).uncheck();
  assert(await page.locator('#play').isDisabled());assert(await page.locator('#export-wav').isDisabled());
  await waitSaved();assert.deepEqual((await saved()).tracks.map(t=>t.notes),before);
  await page.reload();await page.waitForFunction(()=>document.querySelector('#save-state').textContent==='Composition restaurée');
  assert.equal(await page.locator('#playback-tracks input:checked').count(),0);
  const nodes=await page.evaluate(()=>window.__nodes.length);await cell(62,4).click();
  assert.equal(await page.evaluate(()=>window.__nodes.length),nodes);await cell(62,4).click();
  await page.locator('#enabled-1').check();await waitSaved();
  const bytes=await download('#export-wav',artifact('solo-pulse.wav'));
  const expected=await page.evaluate(async()=>{const {exportWav}=await import('./engine.js');const p=JSON.parse(await webdesk.fs.readFile('composition.json','utf8'));return Array.from(exportWav(p));});
  assert.deepEqual(bytes,Buffer.from(expected));
  assert.equal(await page.locator('#track-0').getAttribute('aria-selected'),'true');
  for(let i=0;i<6;i++)await page.locator(`#enabled-${i}`).check();await waitSaved();
});
await check('changing audible tracks during playback retains position and loop start',async()=>{
  await page.locator('.step-label[data-step="4"]').click();await page.locator('#loop').check();await page.locator('#play').click();
  await page.waitForFunction(()=>Number(document.querySelector('.step-label.is-playing')?.dataset.step)>=7);
  await page.locator('#track-2').click();
  await page.locator('#enabled-0').uncheck();
  await page.waitForFunction(()=>window.__nodes.at(-1)?.args[1]>0.6);
  const info=await page.evaluate(()=>{const {node,args}=window.__nodes.at(-1);return {offset:args[1],loopStart:node.loopStart,loop:node.loop};});
  assert(info.offset>0.6);assert.equal(info.loopStart,0.4);assert(info.loop);
  assert.equal(await page.locator('.step-label.is-cursor').getAttribute('data-step'),'4');
  await page.locator('#stop').click();await page.locator('#loop').uncheck();await page.locator('#enabled-0').check();
  await page.locator('#track-0').click();await page.locator('#rewind').click();await waitSaved();
});
await check('seek stopped, seek while playing, and loop from selected cursor',async()=>{
  await page.locator('.step-label[data-step="16"]').click();
  assert.match(await page.locator('#cursor-position').textContent(),/Départ : pas 17/);
  assert(await page.locator('#stop').isDisabled());
  await page.locator('#play').click();
  await page.waitForFunction(()=>Number(document.querySelector('.step-label.is-playing')?.dataset.step)>=16);
  await page.locator('.step-label[data-step="32"]').click();
  await page.waitForFunction(()=>Number(document.querySelector('.step-label.is-playing')?.dataset.step)>=32);
  await page.locator('#stop').click();
  await page.locator('.step-label[data-step="63"]').focus();await page.keyboard.press('Enter');
  await page.locator('#loop').check();await page.locator('#play').click();
  await page.waitForTimeout(450);
  assert(!(await page.locator('#stop').isDisabled()));
  assert.equal(await page.locator('.step-label.is-playing').getAttribute('data-step'),'63');
  await page.locator('#stop').click();await page.locator('#loop').uncheck();
  await page.locator('#rewind').click();
  assert.equal(await page.locator('.step-label.is-cursor').getAttribute('data-step'),'0');
});
await check('seek during delayed audio resume preserves pending playback',async()=>{
  await page.evaluate(()=>{
    const ctx=window.__audio[0], resume=ctx.resume.bind(ctx);
    window.__resumeResolvers=[];
    ctx.resume=()=>new Promise(resolve=>window.__resumeResolvers.push(()=>resume().then(resolve)));
    window.__restoreResume=()=>{ctx.resume=resume;};
  });
  try{
    await page.locator('#play').click();
    await page.locator('.step-label[data-step="16"]').click();
    assert(await page.locator('#play').isDisabled());
    await page.evaluate(()=>{window.__restoreResume();window.__resumeResolvers.forEach(resolve=>resolve());});
    await page.waitForFunction(()=>Number(document.querySelector('.step-label.is-playing')?.dataset.step)>=16);
    await page.locator('#stop').click();await page.locator('#rewind').click();
  }finally{await page.evaluate(()=>{window.__restoreResume();window.__resumeResolvers.forEach(resolve=>resolve());});}
});
let wav,project;
await check('WAV download 8-bit PCM mono 22050 and private copy',async()=>{wav=await download('#export-wav',artifact('isolated-notes.wav'));assert.equal(wav.toString('ascii',0,4),'RIFF');assert.equal(wav.toString('ascii',8,12),'WAVE');assert.equal(wav.readUInt16LE(20),1);assert.equal(wav.readUInt16LE(22),1);assert.equal(wav.readUInt32LE(24),22050);assert.equal(wav.readUInt16LE(34),8);assert.equal(wav.readUInt32LE(40),wav.length-44);assert(wav.subarray(44).some(x=>x!==128));const bytes=await page.evaluate(()=>webdesk.fs.readFile('exports/sans-titre.wav','base64'));assert.deepEqual(Buffer.from(bytes,'base64'),wav);});
await check('JSON download/import editable roundtrip',async()=>{project=await download('#export-project',artifact('isolated-project.json'));const expected=JSON.parse(project);await page.locator('#new').click();await page.waitForFunction(()=>document.querySelector('#note-count').textContent==='0 notes');await page.locator('#file').setInputFiles({name:'isolated-project.json',mimeType:'application/json',buffer:project});await waitSaved();assert.deepEqual(await saved(),expected);await cell().click();assert.equal(await cell().getAttribute('aria-pressed'),'false');await cell().click();await waitSaved();});
await check('v1 JSON import migrates triangle without losing notes or gain',async()=>{
  const legacy=JSON.parse(project);legacy.version=1;legacy.tracks=[legacy.tracks[0],legacy.tracks[2]];
  for(const track of legacy.tracks)delete track.enabled;
  legacy.tracks[1].notes[2]=72;legacy.tracks[1].gain=0.7;
  await page.locator('#file').setInputFiles({name:'legacy.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(legacy))});
  await waitSaved();const migrated=await saved();
  assert.equal(migrated.version,2);assert.equal(migrated.tracks.length,6);
  assert.deepEqual(migrated.tracks[2],{...legacy.tracks[1],enabled:true});
  await page.locator('#track-2').click();assert.equal(await cell(72,2).getAttribute('aria-pressed'),'true');
  await page.locator('#file').setInputFiles({name:'isolated-project.json',mimeType:'application/json',buffer:project});
  await waitSaved();assert.deepEqual(await saved(),JSON.parse(project));
});
await check('malformed WAV rejection retains existing project',async()=>{const before=await saved();await page.locator('#file').setInputFiles({name:'bad.wav',mimeType:'audio/wav',buffer:Buffer.from('not a wav')});await page.waitForFunction(()=>document.querySelector('#status').classList.contains('error'));assert.deepEqual(await saved(),before);assert.equal(await cell().getAttribute('aria-pressed'),'true');});
await check('reload restores composition from isolated IndexedDB',async()=>{const before=await saved();await page.reload();await page.waitForFunction(()=>document.querySelector('#save-state').textContent==='Composition restaurée');assert.deepEqual(await saved(),before);assert.equal(await cell().getAttribute('aria-pressed'),'true');});
await page.screenshot({path:artifact('desktop.png'),fullPage:true});
await check('WAV reimport renders sample and retains editable overlay',async()=>{assert(wav);await page.locator('#file').setInputFiles({name:'isolated-notes.wav',mimeType:'audio/wav',buffer:wav});await waitSaved();assert(await page.locator('#sample-panel').isVisible());const p=await saved();assert(p.sample);assert(p.tracks.every(t=>t.notes.every(n=>n===null)));assert(!(await page.locator('#play').isDisabled()));await cell().click();await waitSaved();assert.equal((await saved()).tracks[0].notes[0],60);});
await check('track selection in imported audio tail does not jump back to grid',async()=>{
  await page.locator('#steps').fill('1');await page.locator('#steps').press('Tab');
  await page.locator('#play').click();await page.waitForTimeout(450);
  await page.locator('#enabled-0').uncheck();
  await page.waitForFunction(()=>window.__nodes.at(-1)?.args[1]>0.3);
  assert(!(await page.locator('#stop').isDisabled()));
  await page.locator('#stop').click();await page.locator('#enabled-0').check();
  await page.locator('#steps').fill('32');await page.locator('#steps').press('Tab');await waitSaved();
});
await check('mobile 390px no document overflow and horizontal grid scroll',async()=>{await page.setViewportSize({width:390,height:844});await page.screenshot({path:artifact('mobile.png'),fullPage:true});const sizes=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth,piano:document.querySelector('#piano').clientWidth,grid:document.querySelector('#piano').scrollWidth}));assert(sizes.document<=sizes.viewport,JSON.stringify(sizes));assert(sizes.grid>sizes.piano);});
await check('loop survives duration and stop button, nonloop ends naturally',async()=>{await page.locator('#remove-sample').click();await page.locator('#steps').fill('16');await page.locator('#steps').press('Tab');await page.locator('#bpm').fill('240');await page.locator('#bpm').press('Tab');await page.locator('#loop').check();await page.locator('#play').click();await page.waitForTimeout(1300);assert(!(await page.locator('#stop').isDisabled()));await page.locator('#stop').click();assert(await page.locator('#stop').isDisabled());await page.locator('#loop').uncheck();await page.locator('#play').click();await page.waitForFunction(()=>document.querySelector('#stop').disabled);assert(!(await page.locator('#play').isDisabled()));await waitSaved();});
await check('muted notes still require replacement confirmation and shortening respects cancel',async()=>{
  for(let i=0;i<6;i++)await page.locator(`#enabled-${i}`).uncheck();await waitSaved();
  const before=await saved();acceptDialogs=false;
  try{await page.locator('#new').click();assert.equal(await page.locator('#note-count').textContent(),`${before.tracks.reduce((n,t)=>n+t.notes.filter(note=>note!==null).length,0)} notes`.replace('1 notes','1 note'));assert.deepEqual(await saved(),before);}
  finally{acceptDialogs=true;}
  await page.locator('#steps').fill('17');await page.locator('#steps').press('Tab');
  await cell(65,16).click();await page.locator('.step-label[data-step="16"]').click();await waitSaved();
  acceptDialogs=false;
  try{await page.locator('#steps').fill('7');await page.locator('#steps').press('Tab');assert.equal(await page.locator('#steps').inputValue(),'17');assert.equal(await cell(65,16).getAttribute('aria-pressed'),'true');}
  finally{acceptDialogs=true;}
  await page.locator('#steps').fill('7');await page.locator('#steps').press('Tab');await waitSaved();
  assert((await saved()).tracks.every(t=>t.notes.length===7));
  assert.equal(await page.locator('.step-label.is-cursor').getAttribute('data-step'),'6');
  await page.locator('#enabled-0').check();await waitSaved();
  const short=await download('#export-wav',artifact('seven-steps.wav'));
  assert.equal(short.readUInt32LE(40),Math.round(7*22050*60/240/4));
});
await check('no uncaught browser exceptions',async()=>assert.deepEqual(errors,[]));
}finally{await fs.writeFile(artifact('results.json'),JSON.stringify({results,errors,browser:browser.version()},null,2));await context.close();await browser.close();}
if(results.some(x=>!x.passed))process.exitCode=1;
