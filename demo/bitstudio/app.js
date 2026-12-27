import { SAMPLE_RATE, PITCHES, WAVES, maxSteps, createProject, validateProject, hasSound, duration, render, importWav, exportWav, decodeSample } from './engine.js';
import { ProjectStore, projectFilename, utf8Bytes } from './store.js';

const $ = id => document.getElementById(id);
const noteNames = ['Do', 'Do♯', 'Ré', 'Ré♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'];
const noteName = midi => `${noteNames[midi % 12]}${Math.floor(midi / 12) - 1}`;
let project = createProject();
let store;
let selectedTrack = 0;
let ready = false;
let busy = false;
let revision = 0;
let savedRevision = 0;
let saveTimer;
let context;
let source;
let animation;
let playStarted = 0;
let playLength = 0;
let playbackOffset = 0;
let requestedStep = 0;
let playingStep = -1;
let audioGeneration = 0;
let pendingPlay = null;
let cursorStep = 0;
const controls = ['name', 'bpm', 'steps', 'gain', ...WAVES.flatMap((_, i) => [`track-${i}`, `enabled-${i}`]), 'rewind', 'new', 'import', 'save', 'export-project', 'clear', 'remove-sample'];

function status(message = '', error = false) {
  $('status').textContent = message;
  $('status').classList.toggle('error', error);
}
function report(error) { status(error instanceof Error ? error.message : String(error), true); }
function updateControls() {
  for (const id of controls) $(id).disabled = !ready || busy;
  $('play').disabled = !ready || busy || !hasSound(project) || Boolean(source) || pendingPlay !== null;
  $('stop').disabled = !source && pendingPlay === null;
  $('export-wav').disabled = !ready || busy || !hasSound(project);
  $('clear').disabled = !ready || busy || !project.tracks[selectedTrack].notes.some(note => note !== null);
  for (const cell of $('grid').querySelectorAll('button')) cell.disabled = !ready || busy;
}
function updateSummary() {
  const notes = project.tracks.reduce((total, track) => total + track.notes.filter(note => note !== null).length, 0);
  $('note-count').textContent = `${notes} note${notes === 1 ? '' : 's'}`;
  $('duration').textContent = `${duration(project).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} s · 22 050 Hz`;
  $('gain-value').textContent = `${Math.round(project.tracks[selectedTrack].gain * 100)} %`;
  updateControls();
}
function drawGrid() {
  const grid = $('grid');
  grid.style.setProperty('--steps', project.steps);
  grid.replaceChildren();
  const corner = document.createElement('span');
  corner.className = 'corner';
  corner.textContent = 'PAS';
  grid.append(corner);
  for (let step = 0; step < project.steps; step++) {
    const label = document.createElement('button');
    label.type = 'button';
    label.className = `step-label${step % 4 === 0 ? ' beat' : ''}`;
    label.dataset.step = step;
    label.textContent = String(step + 1);
    label.setAttribute('aria-label', `Départ pas ${step + 1}`);
    grid.append(label);
  }
  const pitches = [...PITCHES].reverse();
  for (const pitch of pitches) {
    const sharp = [1, 3, 6, 8, 10].includes(pitch % 12);
    const label = document.createElement('span');
    label.className = `note-label${sharp ? ' sharp' : ''}`;
    label.textContent = noteName(pitch);
    grid.append(label);
    for (let step = 0; step < project.steps; step++) {
      const cell = document.createElement('button');
      const selected = project.tracks[selectedTrack].notes[step] === pitch;
      cell.className = `note-cell${sharp ? ' sharp' : ''}${step % 4 === 0 ? ' beat' : ''}${selected ? ' selected' : ''}`;
      cell.dataset.step = step;
      cell.dataset.pitch = pitch;
      cell.type = 'button';
      cell.setAttribute('aria-label', `${noteName(pitch)}, pas ${step + 1}`);
      cell.setAttribute('aria-pressed', String(selected));
      cell.tabIndex = pitch === 60 && step === 0 ? 0 : -1;
      grid.append(cell);
    }
  }
  playingStep = -1;
  drawCursor();
  updateSummary();
}
function drawSample() {
  $('sample-panel').hidden = !project.sample;
  if (!project.sample) return;
  const data = decodeSample(project.sample);
  $('sample-name').textContent = `${project.sample.name} · ${(data.length / SAMPLE_RATE).toFixed(2).replace('.', ',')} s`;
  const canvas = $('waveform');
  const painter = canvas.getContext('2d');
  painter.clearRect(0, 0, canvas.width, canvas.height);
  painter.strokeStyle = '#377a5f';
  painter.lineWidth = 1;
  painter.beginPath();
  for (let x = 0; x < canvas.width; x++) {
    const start = Math.floor(x * data.length / canvas.width);
    const end = Math.max(start + 1, Math.floor((x + 1) * data.length / canvas.width));
    let min = 0, max = 0;
    for (let i = start; i < Math.min(end, data.length); i++) { min = Math.min(min, data[i]); max = Math.max(max, data[i]); }
    painter.moveTo(x + 0.5, 32 - max * 29);
    painter.lineTo(x + 0.5, 32 - min * 29);
  }
  painter.stroke();
}
function refresh() {
  $('name').value = project.name;
  $('bpm').value = project.bpm;
  $('steps').value = project.steps;
  $('steps').max = maxSteps(project.bpm);
  $('gain').value = Math.round(project.tracks[selectedTrack].gain * 100);
  for (let i = 0; i < WAVES.length; i++) {
    $(`enabled-${i}`).checked = project.tracks[i].enabled;
    $(`track-${i}`).classList.toggle('active', selectedTrack === i);
    $(`track-${i}`).setAttribute('aria-selected', String(selectedTrack === i));
    $(`track-${i}`).tabIndex = selectedTrack === i ? 0 : -1;
  }
  $('piano').setAttribute('aria-labelledby', `track-${selectedTrack}`);
  drawGrid();
  drawSample();
}
function changed(preservePlayback = false) {
  if (!preservePlayback) stop();
  revision++;
  $('save-state').textContent = 'Modifications à enregistrer';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => save().catch(report), 450);
  updateSummary();
}
async function save() {
  if (!ready) throw Error('Le stockage n’est pas disponible.');
  clearTimeout(saveTimer);
  const current = revision;
  const snapshot = validateProject(project);
  $('save-state').textContent = 'Enregistrement…';
  try {
    await store.save(snapshot);
    savedRevision = Math.max(savedRevision, current);
    $('save-state').textContent = savedRevision === revision ? 'Enregistré dans WebDesk' : 'Modifications à enregistrer';
  } catch (error) {
    $('save-state').textContent = 'Échec de l’enregistrement';
    throw error;
  }
}
function setPlayhead(step) {
  if (step === playingStep) return;
  for (const cell of $('grid').querySelectorAll('.is-playing')) cell.classList.remove('is-playing');
  if (step >= 0) for (const cell of $('grid').querySelectorAll(`[data-step="${step}"]`)) cell.classList.add('is-playing');
  playingStep = step;
}
function drawCursor() {
  for (const cell of $('grid').querySelectorAll('.is-cursor')) cell.classList.remove('is-cursor');
  for (const cell of $('grid').querySelectorAll(`[data-step="${cursorStep}"]`)) cell.classList.add('is-cursor');
  $('cursor-position').textContent = `Départ : pas ${cursorStep + 1}`;
}
function seek(step) {
  const wasPlaying = Boolean(source) || pendingPlay !== null;
  stop();
  cursorStep = Math.max(0, Math.min(project.steps - 1, step));
  drawCursor();
  if (wasPlaying) play().catch(report);
}
function stop() {
  audioGeneration++;
  pendingPlay = null;
  cancelAnimationFrame(animation);
  if (source) {
    source.onended = null;
    try { source.stop(); } catch { /* Le son s'est déjà terminé. */ }
    source.disconnect();
    source = null;
  }
  setPlayhead(-1);
  updateControls();
}
async function previewNote(pitch, trackIndex) {
  if (!project.tracks[trackIndex].enabled) return;
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  if (!context || context.state === 'closed') context = new Audio();
  await context.resume();
  if (!project.tracks[trackIndex].enabled) return;
  const preview = createProject();
  preview.bpm = project.bpm;
  preview.tracks[trackIndex].gain = project.tracks[trackIndex].gain;
  preview.tracks[trackIndex].notes[0] = pitch;
  const length = Math.round(SAMPLE_RATE * 60 / preview.bpm / 4);
  const samples = render(preview).subarray(0, length);
  const buffer = context.createBuffer(1, samples.length, SAMPLE_RATE);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) channel[i] = (Math.max(0, Math.min(255, Math.round(samples[i] * 128 + 128))) - 128) / 128;
  const node = context.createBufferSource();
  node.buffer = buffer;
  node.connect(context.destination);
  node.onended = () => node.disconnect();
  node.start();
}
async function play(startStep = cursorStep) {
  stop();
  if (!hasSound(project)) return;
  requestedStep = startStep;
  const generation = audioGeneration;
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) throw Error('L’audio n’est pas disponible dans ce navigateur.');
  if (!context || context.state === 'closed') context = new Audio();
  pendingPlay = generation;
  updateControls();
  try { await context.resume(); }
  catch (error) {
    if (pendingPlay === generation) { pendingPlay = null; updateControls(); }
    throw error;
  }
  if (generation !== audioGeneration) return;
  pendingPlay = null;
  // Écouter les mêmes échantillons PCM 8 bits que ceux du fichier exporté.
  const pcm = decodeSample(importWav(exportWav(project).buffer));
  const buffer = context.createBuffer(1, pcm.length, SAMPLE_RATE);
  buffer.copyToChannel(pcm, 0);
  const node = context.createBufferSource();
  node.buffer = buffer;
  node.loop = $('loop').checked;
  const offset = startStep * 60 / project.bpm / 4;
  playbackOffset = offset;
  const loopOffset = cursorStep * 60 / project.bpm / 4;
  node.loopStart = loopOffset;
  node.loopEnd = pcm.length / SAMPLE_RATE;
  node.connect(context.destination);
  source = node;
  playStarted = context.currentTime;
  playLength = pcm.length / SAMPLE_RATE;
  node.onended = () => { if (source === node) stop(); };
  node.start(0, offset);
  updateControls();
  function tick() {
    if (source !== node) return;
    const elapsed = playbackPosition();
    const step = Math.floor(elapsed / (60 / project.bpm / 4));
    setPlayhead(step < project.steps ? step : -1);
    animation = requestAnimationFrame(tick);
  }
  tick();
}
function playbackPosition() {
  let elapsed = playbackOffset + context.currentTime - playStarted;
  if (source?.loop && elapsed >= playLength) {
    const loopOffset = source.loopStart;
    elapsed = loopOffset + (elapsed - playLength) % (playLength - loopOffset);
  }
  return Math.min(elapsed, playLength - 1 / SAMPLE_RATE);
}
async function replaceProject(next) {
  stop();
  project = validateProject(next);
  cursorStep = 0;
  selectedTrack = 0;
  refresh();
  changed();
  await save();
}
function confirmReplacement() {
  return !(project.sample?.pcm.length || project.tracks.some(track => track.notes.some(note => note !== null))) || window.confirm('Remplacer la composition actuelle ? Exportez le projet pour en conserver une copie.');
}
async function importFile(file) {
  if (!file) return;
  if (file.size > 32 * 1024 * 1024) throw Error('Le fichier dépasse 32 Mio.');
  let next;
  if (/\.json$/i.test(file.name)) {
    if (file.size > 2 * 1024 * 1024) throw Error('Le projet dépasse 2 Mio.');
    let value;
    try { value = JSON.parse(await file.text()); } catch { throw Error('Le fichier JSON est invalide.'); }
    next = validateProject(value);
  } else {
    const sample = importWav(await file.arrayBuffer());
    next = createProject();
    next.name = file.name.replace(/\.[^.]+$/, '').trim().slice(0, 80) || 'Audio importé';
    next.sample = { ...sample, name: file.name.slice(0, 80) };
    next = validateProject(next);
  }
  if (!confirmReplacement()) return;
  await replaceProject(next);
  status(next.sample ? 'Audio importé. Vous pouvez ajouter des notes par-dessus.' : 'Projet importé.');
}
async function exportFile(audio) {
  const snapshot = validateProject(project);
  const filename = projectFilename(snapshot, audio ? 'wav' : 'json');
  const bytes = audio ? exportWav(snapshot) : utf8Bytes(JSON.stringify(snapshot, null, 2));
  const path = await store.exportFile(filename, bytes);
  const url = URL.createObjectURL(new Blob([bytes], { type: audio ? 'audio/wav' : 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  // Laisser le moteur natif ouvrir son dialogue et démarrer la lecture du Blob.
  setTimeout(() => URL.revokeObjectURL(url), 120000);
  status(`Copie privée : ${path}. Sauvegarde externe demandée.`);
}
async function run(task) {
  if (busy || !ready) return;
  busy = true;
  updateControls();
  status();
  try { await task(); } catch (error) { report(error); }
  finally { busy = false; updateControls(); }
}

$('grid').addEventListener('click', event => {
  const marker = event.target.closest('.step-label');
  if (marker && ready && !busy) { seek(Number(marker.dataset.step)); return; }
  const cell = event.target.closest('button[data-pitch]');
  if (!cell || !ready || busy) return;
  const step = Number(cell.dataset.step), pitch = Number(cell.dataset.pitch);
  const notes = project.tracks[selectedTrack].notes;
  notes[step] = notes[step] === pitch ? null : pitch;
  for (const other of $('grid').querySelectorAll(`button[data-pitch][data-step="${step}"]`)) {
    const selected = Number(other.dataset.pitch) === notes[step];
    other.classList.toggle('selected', selected);
    other.setAttribute('aria-pressed', String(selected));
  }
  changed();
  if (notes[step] !== null) previewNote(pitch, selectedTrack).catch(report);
});
$('grid').addEventListener('focusin', event => {
  const cell = event.target.closest('button[data-pitch]');
  if (!cell) return;
  for (const other of $('grid').querySelectorAll('button[tabindex="0"]')) other.tabIndex = -1;
  cell.tabIndex = 0;
});
$('grid').addEventListener('keydown', event => {
  const cell = event.target.closest('button[data-pitch]');
  if (!cell) return;
  let step = Number(cell.dataset.step), pitch = Number(cell.dataset.pitch);
  if (event.key === 'ArrowRight') step++;
  else if (event.key === 'ArrowLeft') step--;
  else if (event.key === 'ArrowUp') pitch++;
  else if (event.key === 'ArrowDown') pitch--;
  else if (event.key === 'Home') step = 0;
  else if (event.key === 'End') step = project.steps - 1;
  else return;
  event.preventDefault();
  const next = $('grid').querySelector(`button[data-step="${Math.max(0, Math.min(project.steps - 1, step))}"][data-pitch="${Math.max(PITCHES[0], Math.min(PITCHES.at(-1), pitch))}"]`);
  if (next) { cell.tabIndex = -1; next.tabIndex = 0; next.focus(); }
});
for (let i = 0; i < WAVES.length; i++) {
  const label = document.createElement('label');
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.id = `enabled-${i}`;
  checkbox.checked = project.tracks[i].enabled;
  checkbox.disabled = true;
  label.append(checkbox, WAVES[i]);
  $('playback-tracks').append(label);
  checkbox.addEventListener('change', () => {
    const wasPlaying = Boolean(source) || pendingPlay !== null;
    const resumeStep = source ? playbackPosition() / (60 / project.bpm / 4) : pendingPlay !== null ? requestedStep : cursorStep;
    project.tracks[i].enabled = checkbox.checked;
    changed(true);
    if (wasPlaying) play(resumeStep).catch(report);
  });
  $(`track-${i}`).addEventListener('click', () => { selectedTrack = i; refresh(); });
  $(`track-${i}`).addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      selectedTrack = (selectedTrack + (event.key === 'ArrowRight' ? 1 : -1) + WAVES.length) % WAVES.length;
      refresh();
      $(`track-${selectedTrack}`).focus();
    }
  });
}
$('name').addEventListener('change', () => { project.name = $('name').value.trim() || 'Sans titre'; $('name').value = project.name; changed(); });
$('bpm').addEventListener('change', () => {
  const bpm = Number($('bpm').value);
  if (!Number.isInteger(bpm) || bpm < 40 || bpm > 240) { $('bpm').value = project.bpm; status('Le tempo doit être compris entre 40 et 240 BPM.', true); return; }
  if (project.steps > maxSteps(bpm)) { $('bpm').value = project.bpm; status('Réduisez le nombre de pas avant de ralentir : durée maximale de 60 secondes.', true); return; }
  project.bpm = bpm;
  $('steps').max = maxSteps(bpm);
  changed();
});
$('steps').addEventListener('change', () => {
  const steps = Number($('steps').value);
  if (!Number.isInteger(steps) || steps < 1 || steps > maxSteps(project.bpm)) { $('steps').value = project.steps; status(`Choisissez de 1 à ${maxSteps(project.bpm)} pas à ce tempo (60 s maximum).`, true); return; }
  if (steps < project.steps && project.tracks.some(track => track.notes.slice(steps).some(note => note !== null)) && !window.confirm('Supprimer les notes au-delà de cette longueur ?')) { $('steps').value = project.steps; return; }
  for (const track of project.tracks) track.notes = Array.from({ length: steps }, (_, i) => track.notes[i] ?? null);
  project.steps = steps;
  cursorStep = Math.min(cursorStep, steps - 1);
  drawGrid();
  changed();
});
$('gain').addEventListener('input', () => { project.tracks[selectedTrack].gain = Number($('gain').value) / 100; changed(); });
$('clear').addEventListener('click', () => {
  if (!window.confirm('Effacer toutes les notes de cette piste ?')) return;
  project.tracks[selectedTrack].notes.fill(null);
  drawGrid();
  changed();
});
$('play').addEventListener('click', () => play().catch(report));
$('stop').addEventListener('click', stop);
$('rewind').addEventListener('click', () => seek(0));
$('loop').addEventListener('change', () => { if (source) source.loop = $('loop').checked; });
$('save').addEventListener('click', () => run(async () => { await save(); status('Composition enregistrée.'); }));
$('new').addEventListener('click', () => run(async () => { if (confirmReplacement()) { await replaceProject(createProject()); status('Nouvelle composition.'); } }));
$('import').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', () => { const file = $('file').files[0]; $('file').value = ''; run(() => importFile(file)); });
$('remove-sample').addEventListener('click', () => { if (!window.confirm('Retirer l’audio importé ?')) return; project.sample = null; drawSample(); changed(); });
$('export-wav').addEventListener('click', () => run(() => exportFile(true)));
$('export-project').addEventListener('click', () => run(() => exportFile(false)));
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); if (ready) run(() => save()); }
  if (event.code === 'Space' && !['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(document.activeElement.tagName)) { event.preventDefault(); if (ready && !busy) { if (source || pendingPlay !== null) stop(); else play().catch(report); } }
  if (event.key === 'Escape') stop();
});
window.addEventListener('beforeunload', event => {
  if (revision !== savedRevision) { event.preventDefault(); event.returnValue = ''; }
});
window.addEventListener('pagehide', () => { stop(); if (context) context.close().catch(() => {}); });

async function boot() {
  try {
    if (!window.webdesk || window.webdesk.version !== 2) throw Error('API WebDesk indisponible. Importez ce dossier dans WebDesk ou servez-le en HTTP.');
    store = new ProjectStore(window.webdesk);
    const saved = await store.load();
    if (saved) project = saved;
    ready = true;
    refresh();
    $('save-state').textContent = saved ? 'Composition restaurée' : 'Prêt à composer';
  } catch (error) {
    $('save-state').textContent = 'Ouverture impossible';
    report(error);
    // Ne jamais remplacer automatiquement un fichier corrompu ou illisible.
  }
}
boot();
