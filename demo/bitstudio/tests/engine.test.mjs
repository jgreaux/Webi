import test from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_RATE, MAX_SECONDS, PITCHES, WAVES, maxSteps, createProject, validateProject, hasSound, duration, render, importWav, exportWav, encodeSample, decodeSample } from '../engine.js';

const sample = (values) => ({ name: 'Exercice', rate: SAMPLE_RATE, pcm: encodeSample(Float32Array.from(values)) });
function grid(steps, bpm = 120) {
  const p = createProject();
  p.steps = steps; p.bpm = bpm;
  for (const track of p.tracks) track.notes = Array(steps).fill(null);
  return p;
}
function chunk(id, bytes) {
  const result = new Uint8Array(8 + bytes.length + bytes.length % 2);
  for (let i = 0; i < 4; i++) result[i] = id.charCodeAt(i);
  new DataView(result.buffer).setUint32(4, bytes.length, true);
  result.set(bytes, 8);
  return result;
}
function wav({ channels = 1, rate = SAMPLE_RATE, bits = 8, codec = 1, bytes = [128, 192, 64], extra = [], reverse = false } = {}) {
  const fmt = new Uint8Array(16);
  const view = new DataView(fmt.buffer);
  view.setUint16(0, codec, true); view.setUint16(2, channels, true);
  view.setUint32(4, rate, true); view.setUint32(8, rate * channels, true);
  view.setUint16(12, channels, true); view.setUint16(14, bits, true);
  const chunks = [chunk('fmt ', fmt), ...extra, chunk('data', Uint8Array.from(bytes))];
  if (reverse) chunks.reverse();
  const result = new Uint8Array(12 + chunks.reduce((sum, value) => sum + value.length, 0));
  result.set([82, 73, 70, 70], 0); result.set([87, 65, 86, 69], 8);
  new DataView(result.buffer).setUint32(4, result.length - 8, true);
  let offset = 12;
  for (const value of chunks) { result.set(value, offset); offset += value.length; }
  return result.buffer;
}
function mutateWav(offset, value, width = 4, source = wav()) {
  const copy = source.slice(0);
  const view = new DataView(copy);
  if (width === 2) view.setUint16(offset, value, true);
  else view.setUint32(offset, value, true);
  return copy;
}

test('état initial vide, constantes et tableaux indépendants', () => {
  assert.equal(SAMPLE_RATE, 22050); assert.equal(MAX_SECONDS, 60);
  assert.deepEqual(PITCHES, Array.from({ length: 25 }, (_, i) => 60 + i));
  const p = createProject();
  assert.equal(p.name, 'Sans titre'); assert.equal(p.steps, 32); assert.equal(p.bpm, 120);
  assert.deepEqual(p.tracks.map((track) => track.wave), ['square', 'pulse', 'triangle', 'saw', 'sine', 'noise']);
  assert.ok(p.tracks.every((track) => track.gain === 0.4 && track.notes.every((note) => note === null)));
  assert.equal(p.sample, null); assert.equal(hasSound(p), false);
  p.tracks[0].notes[0] = 60;
  assert.equal(p.tracks[1].notes[0], null); assert.equal(createProject().tracks[0].notes[0], null);
});

test('validation retourne un clone profond sans mutation', () => {
  const p = createProject(); p.sample = sample([0, 0.5]);
  const before = JSON.stringify(p); const copy = validateProject(p);
  assert.deepEqual(copy, p); assert.notEqual(copy, p); assert.notEqual(copy.tracks, p.tracks);
  assert.notEqual(copy.tracks[0].notes, p.tracks[0].notes); assert.notEqual(copy.sample, p.sample);
  copy.tracks[0].notes[0] = 72; copy.sample.name = 'Autre';
  assert.equal(JSON.stringify(p), before);
});

test('bornes strictes du modèle et valeurs non finies', () => {
  const changes = [
    (p) => { p.name = 'a'.repeat(81); }, (p) => { p.name = 7; },
    (p) => { p.bpm = 39; }, (p) => { p.bpm = 241; }, (p) => { p.bpm = NaN; }, (p) => { p.bpm = '120'; },
    (p) => { p.steps = -1; }, (p) => { p.version = 3; }, (p) => { p.format = 'other'; },
    (p) => { p.extra = true; }, (p) => { delete p.sample; }, (p) => { p.tracks.pop(); },
    (p) => { delete p.tracks[0]; }, (p) => { p.tracks = Array(2); },
    (p) => { p.tracks[0].wave = 'triangle'; }, (p) => { p.tracks[0].gain = -0.1; },
    (p) => { p.tracks[1].gain = Infinity; }, (p) => { p.tracks[0].gain = 1.1; },
    (p) => { p.tracks[0].notes.pop(); }, (p) => { p.tracks[0].notes[0] = 59; },
    (p) => { p.tracks[0].notes[0] = 85; }, (p) => { p.tracks[0].notes[0] = 60.5; },
    (p) => { delete p.tracks[0].notes[0]; }, (p) => { p.tracks[0].notes[0] = undefined; },
  ];
  for (const change of changes) { const p = createProject(); change(p); assert.throws(() => validateProject(p), Error); }
  for (const input of [null, [], {}, 'projet']) assert.throws(() => validateProject(input), Error);
  for (const steps of [16, 32, 64]) for (const bpm of [40, 240]) assert.equal(validateProject(grid(steps, bpm)).bpm, bpm);
  const p = createProject(); p.name = 'a'.repeat(80); p.tracks[0].gain = 0; p.tracks[1].gain = 1;
  p.tracks[0].notes[0] = 60; p.tracks[1].notes[0] = 72; assert.doesNotThrow(() => validateProject(p));
});

test('base64 canonique, fréquences et limite échantillon', () => {
  for (const pcm of ['?', 'AA', 'AAA', 'AB==', 'A===', 'AAAA\n', '====', 'AA=A']) {
    const p = createProject(); p.sample = { name: 'x', rate: SAMPLE_RATE, pcm };
    assert.throws(() => validateProject(p), /base64/);
  }
  const p = createProject(); p.sample = sample([0]); p.sample.rate = 44100;
  assert.throws(() => validateProject(p), /22050/);
  p.sample = sample([]); assert.equal(hasSound(p), false);
  p.sample = sample(new Float32Array(SAMPLE_RATE * MAX_SECONDS));
  assert.equal(duration(p), 60); assert.doesNotThrow(() => validateProject(p));
  p.sample.pcm += 'AAAA'; assert.throws(() => validateProject(p), /60 secondes/);
  assert.throws(() => encodeSample(new Float32Array(SAMPLE_RATE * MAX_SECONDS + 1)), /60 secondes/);
  assert.throws(() => encodeSample([0]), /Float32/);
  assert.throws(() => encodeSample(Float32Array.of(NaN)), /non finie/);
});

test('conversion PCM8 exacte, limites et silence numérique 128', () => {
  const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
  const pcm = btoa(String.fromCharCode(...bytes));
  const decoded = decodeSample({ name: '', rate: SAMPLE_RATE, pcm });
  assert.equal(decoded[0], -1); assert.equal(decoded[128], 0); assert.equal(decoded[255], 127 / 128);
  assert.equal(encodeSample(decoded), pcm);
  assert.equal(encodeSample(Float32Array.of(-2, 0, 2)), btoa(String.fromCharCode(0, 128, 255)));
});

test('durée en doubles croches, tempo et échantillon prioritaire', () => {
  assert.equal(duration(createProject()), 4);
  assert.equal(duration(grid(16, 240)), 1); assert.equal(duration(grid(64, 40)), 24);
  const p = grid(16, 240); p.sample = sample(new Float32Array(SAMPLE_RATE * 3));
  assert.equal(duration(p), 3); assert.equal(render(p).length, SAMPLE_RATE * 3);
});

test('rendu silencieux autorisé mais export du projet vide refusé', () => {
  const p = createProject(); const output = render(p);
  assert.equal(output.length, SAMPLE_RATE * 4); assert.ok(output.every((value) => value === 0));
  assert.throws(() => exportWav(p), /vide/);
});

test('notes isolées déterministes, enveloppes douces et absence de mutation', () => {
  for (let trackIndex = 0; trackIndex < WAVES.length; trackIndex++) {
    const p = createProject(); p.tracks[trackIndex].notes[1] = 69;
    const before = JSON.stringify(p); const output = render(p);
    assert.equal(hasSound(p), true); assert.deepEqual(output, render(p)); assert.equal(JSON.stringify(p), before);
    const start = Math.round(SAMPLE_RATE / 8); const end = Math.round(SAMPLE_RATE / 4);
    assert.equal(output[start], 0); assert.equal(output[end - 1], 0);
    assert.ok(output.subarray(0, start).every((value) => value === 0));
    assert.ok(output.subarray(start, end).some((value) => value !== 0));
    assert.ok(output.subarray(end).every((value) => value === 0));
    assert.ok(Math.abs(output[start + 1]) < 0.02);
  }
});

test('pas manuels entiers et limite de durée sans troncature', () => {
  for (const bpm of [40, 121, 240]) {
    const steps = maxSteps(bpm);
    assert.equal(duration(grid(steps, bpm)), 60);
    assert.throws(() => validateProject(grid(steps + 1, bpm)), /60 secondes/);
  }
  for (const steps of [1, 7, 17, 24, 33, 65]) {
    const p = grid(steps);
    p.tracks[0].notes[steps - 1] = 60;
    assert.equal(validateProject(p).steps, steps);
    assert.equal(render(p).length, Math.round(steps * SAMPLE_RATE / 8));
    const wav = exportWav(p);
    assert.equal(decodeSample(importWav(wav.buffer)).length, render(p).length);
  }
  assert.throws(() => validateProject(grid(0)), /pas/);
  const fractional = grid(1); fractional.steps = 1.5;
  assert.throws(() => validateProject(fractional), /pas/);
  const p = createProject(); p.tracks[0].notes[0] = 84;
  assert.equal(validateProject(p).tracks[0].notes[0], 84);
});

test('migration des projets v1 préserve carré, triangle, notes et volume', () => {
  const p = createProject();
  p.version = 1;
  p.tracks = [p.tracks[0], p.tracks[2]];
  p.tracks[0].notes[3] = 65;
  p.tracks[1].notes[5] = 72;
  p.tracks[1].gain = 0.7;
  const before = JSON.stringify(p);
  const migrated = validateProject(p);
  assert.equal(migrated.version, 2);
  assert.equal(migrated.tracks.length, 6);
  assert.deepEqual(migrated.tracks[0], p.tracks[0]);
  assert.deepEqual(migrated.tracks[2], p.tracks[1]);
  assert(migrated.tracks.filter(t => !['square', 'triangle'].includes(t.wave)).every(t => t.notes.every(n => n === null)));
  assert.equal(JSON.stringify(p), before);
  assert.deepEqual(validateProject(migrated), migrated);
});

test('notes identiques liées : phase et enveloppe continues pour les six instruments', () => {
  const signatures = new Set();
  for (let index = 0; index < WAVES.length; index++) {
    const tied = grid(16, 120), sustained = grid(16, 60);
    tied.tracks[index].notes[0] = 67;
    tied.tracks[index].notes[1] = 67;
    sustained.tracks[index].notes[0] = 67;
    const count = Math.round(SAMPLE_RATE / 4);
    const output = render(tied).subarray(0, count);
    assert.deepEqual(output, render(sustained).subarray(0, count), WAVES[index]);
    const boundary = Math.round(SAMPLE_RATE / 8);
    assert(output.subarray(boundary - 20, boundary + 20).some(v => Math.abs(v) > 0.1));
    assert.equal(output[0], 0);
    assert.equal(output.at(-1), 0);
    signatures.add(Array.from(output.subarray(100, 140)).join(','));
    tied.tracks[index].notes[1] = null;
    assert(render(tied).subarray(boundary, count).every(v => v === 0));
  }
  assert.equal(signatures.size, 6);
});

test('sélection des pistes filtre rendu et export sans modifier notes ni volumes', () => {
  const p = grid(17);
  for (let i = 0; i < WAVES.length; i++) {
    p.tracks[i].notes[i] = 60 + i;
    p.tracks[i].enabled = false;
  }
  const original = JSON.stringify(p);
  assert.equal(hasSound(p), false);
  assert(render(p).every(v => v === 0));
  assert.throws(() => exportWav(p), /vide/);
  assert.equal(JSON.stringify(p), original);
  for (let i = 0; i < WAVES.length; i++) {
    p.tracks[i].enabled = true;
    const solo = grid(17);
    solo.tracks[i].notes[i] = 60 + i;
    assert.equal(hasSound(p), true);
    assert.deepEqual(render(p), render(solo));
    assert.deepEqual(exportWav(p), exportWav(solo));
    assert.equal(validateProject(p).tracks[i].enabled, true);
    p.tracks[i].enabled = false;
    assert.equal(validateProject(p).tracks[i].enabled, false);
  }
  p.sample = sample([0, 0.5, -0.5]);
  assert.equal(hasSound(p), true);
  assert.equal(render(p)[1], 0.5);
  const silentGain = grid(1); silentGain.tracks[0].notes[0] = 60; silentGain.tracks[0].gain = 0;
  assert.equal(hasSound(silentGain), false);
});

test('anciens projets v1 et v2 sans activation sont tous audibles par défaut', () => {
  for (const version of [1, 2]) {
    const p = createProject(); p.version = version;
    if (version === 1) p.tracks = [p.tracks[0], p.tracks[2]];
    for (const t of p.tracks) delete t.enabled;
    p.tracks[0].notes[0] = 60;
    const before = JSON.stringify(p);
    const migrated = validateProject(p);
    assert(migrated.tracks.every(t => t.enabled));
    assert.equal(hasSound(migrated), true);
    assert.equal(JSON.stringify(p), before);
  }
  for (const enabled of [null, undefined, 0, 1, 'true']) {
    const p = createProject(); p.tracks[0].enabled = enabled;
    assert.throws(() => validateProject(p), /booléen/);
  }
});

test('mélange saturé borné, fini et déterministe', () => {
  const p = grid(16); p.sample = sample(new Float32Array(SAMPLE_RATE * 2).fill(1));
  for (const track of p.tracks) { track.gain = 1; track.notes[0] = 60; }
  const output = render(p);
  assert.ok(output.every((value) => Number.isFinite(value) && Math.abs(value) <= 0.85));
  assert.deepEqual(output, render(p));
});

test('export WAV8, import et roundtrip quantifié', () => {
  const p = createProject(); p.tracks[0].notes[0] = 60;
  const output = render(p); const bytes = exportWav(p); const view = new DataView(bytes.buffer);
  assert.equal(view.getUint32(4, true), bytes.length - 8); assert.equal(view.getUint16(20, true), 1);
  assert.equal(view.getUint16(22, true), 1); assert.equal(view.getUint16(34, true), 8);
  assert.equal(view.getUint32(24, true), SAMPLE_RATE); assert.equal(view.getUint32(40, true), output.length);
  const imported = importWav(bytes.buffer); assert.equal(imported.name, 'Audio importé');
  assert.deepEqual(Object.keys(imported), ['name', 'rate', 'pcm']);
  const restored = decodeSample(imported); assert.equal(restored.length, output.length);
  for (let i = 0; i < restored.length; i++) assert.ok(Math.abs(restored[i] - output[i]) <= 1 / 256 + 0.000001);
});

test('export avec données impaires ajoute padding RIFF hors longueur data', () => {
  const p = grid(16, 240); p.sample = sample(new Float32Array(SAMPLE_RATE + 1));
  p.sample.pcm = encodeSample(new Float32Array(SAMPLE_RATE + 1).fill(0.25));
  const bytes = exportWav(p); const view = new DataView(bytes.buffer);
  // 22051 is odd, hence exactly one zero pad byte.
  assert.equal(view.getUint32(40, true), SAMPLE_RATE + 1);
  assert.equal(bytes.length, 44 + SAMPLE_RATE + 2); assert.equal(bytes.at(-1), 0);
  assert.equal(decodeSample(importWav(bytes.buffer)).length, SAMPLE_RATE + 1);
});

test('import mono, blocs inconnus impairs et ordre de blocs libre', () => {
  const input = wav({ extra: [chunk('JUNK', Uint8Array.of(7, 8, 9))] });
  assert.deepEqual([...decodeSample(importWav(input))], [0, 0.5, -0.5]);
  assert.deepEqual([...decodeSample(importWav(wav({ reverse: true })))], [0, 0.5, -0.5]);
});

test('import stéréo downmix puis rééchantillonnage', () => {
  const input = wav({ channels: 2, rate: 11025, bytes: [128, 128, 192, 192, 0, 128] });
  assert.deepEqual([...decodeSample(importWav(input))], [0, 0.25, 0.5, 0, -0.5, -0.5]);
  const down = wav({ rate: 44100, bytes: [128, 255, 192, 255] });
  assert.deepEqual([...decodeSample(importWav(down))], [0, 0.5]);
});

test('formats PCM non pris en charge et métadonnées incohérentes refusés', () => {
  for (const options of [{ bits: 16 }, { bits: 32 }, { codec: 3 }, { channels: 3 }, { rate: 0 }, { rate: 384001 }]) {
    assert.throws(() => importWav(wav(options)), /WAV/);
  }
  for (const [offset, value, width] of [[28, 0, 4], [32, 2, 2]]) assert.throws(() => importWav(mutateWav(offset, value, width)), /incorrect/);
  assert.throws(() => importWav(wav({ channels: 2, bytes: [128] })), /alignées/);
  assert.throws(() => importWav(wav({ bytes: [] })), /vides/);
});

test('RIFF tronqué, tailles énormes, padding manquant et blocs absents refusés', () => {
  const input = wav();
  for (let end = 0; end < input.byteLength; end++) assert.throws(() => importWav(input.slice(0, end)), /WAV/);
  assert.throws(() => importWav(new Uint8Array(input)), /WAV/);
  assert.throws(() => importWav(mutateWav(0, 0)), /RIFF/);
  assert.throws(() => importWav(mutateWav(8, 0)), /RIFF/);
  assert.throws(() => importWav(mutateWav(4, 0xffffffff)), /RIFF/);
  assert.throws(() => importWav(mutateWav(40, 0xffffffff)), /tronqué/);
  assert.throws(() => importWav(mutateWav(16, 15)), /format/);
  const missingPad = input.slice(0, -1); new DataView(missingPad).setUint32(4, missingPad.byteLength - 8, true);
  assert.throws(() => importWav(missingPad), /remplissage/);
  const missingFormat = mutateWav(12, 0); assert.throws(() => importWav(missingFormat), /manquants/);
  const missingData = mutateWav(36, 0); assert.throws(() => importWav(missingData), /manquants/);
  const duplicate = wav({ extra: [chunk('data', Uint8Array.of(128))] });
  assert.throws(() => importWav(duplicate), /dupliqué/);
});

test('WAV durée 60 secondes acceptée, au-delà refusée sans dépendance WebAudio', () => {
  assert.equal(decodeSample(importWav(wav({ rate: 1, bytes: Array(60).fill(128) }))).length, SAMPLE_RATE * 60);
  assert.throws(() => importWav(wav({ rate: 1, bytes: Array(61).fill(128) })), /60 secondes/);
});
