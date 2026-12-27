// Pure, deterministic audio model. No browser audio context or musical presets.
export const SAMPLE_RATE = 22050;
export const MAX_SECONDS = 60;
export const PITCHES = Object.freeze(Array.from({ length: 25 }, (_, i) => 60 + i));
const MAX_SAMPLES = SAMPLE_RATE * MAX_SECONDS;
export const WAVES = Object.freeze(['square', 'pulse', 'triangle', 'saw', 'sine', 'noise']);
export const STEPS_PER_BAR = 16;
export const maxSteps = bpm => Math.floor(MAX_SECONDS * bpm / 15);
const fail = (message) => { throw new Error(message); };
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
function keys(value, expected, label) {
  if (!object(value) || Object.keys(value).length !== expected.length || expected.some((key) => !Object.hasOwn(value, key))) {
    fail(`${label} : structure incorrecte.`);
  }
}
function validName(name, label) {
  if (typeof name !== 'string' || name.length > 80) fail(`${label} : nom limité à 80 caractères.`);
  return name;
}
function sampleBytes(sample) {
  keys(sample, ['name', 'rate', 'pcm'], 'Échantillon');
  validName(sample.name, 'Échantillon');
  if (sample.rate !== SAMPLE_RATE) fail('Échantillon : fréquence attendue de 22050 Hz.');
  const text = sample.pcm;
  if (typeof text !== 'string' || text.length > Math.ceil(MAX_SAMPLES / 3) * 4 ||
      text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) {
    fail('Échantillon : données base64 incorrectes ou durée supérieure à 60 secondes.');
  }
  let binary;
  try { binary = atob(text); } catch { fail('Échantillon : données base64 incorrectes.'); }
  if (binary.length > MAX_SAMPLES || btoa(binary) !== text) fail('Échantillon : données base64 non canoniques ou trop longues.');
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
export function createProject() {
  return {
    format: 'webdesk-bitstudio', version: 2, name: 'Sans titre', bpm: 120, steps: 32,
    tracks: WAVES.map((wave) => ({ wave, gain: 0.4, enabled: true, notes: Array(32).fill(null) })), sample: null,
  };
}
export function validateProject(value) {
  keys(value, ['format', 'version', 'name', 'bpm', 'steps', 'tracks', 'sample'], 'Projet');
  if (value.format !== 'webdesk-bitstudio' || ![1, 2].includes(value.version)) fail('Format ou version du projet non pris en charge.');
  validName(value.name, 'Projet');
  if (!finite(value.bpm) || value.bpm < 40 || value.bpm > 240) fail('Le tempo doit être compris entre 40 et 240 BPM.');
  if (!Number.isInteger(value.steps) || value.steps < 1 || value.steps > maxSteps(value.bpm)) fail('La grille doit contenir un nombre entier de pas positif, limité à 60 secondes.');
  const waves = value.version === 1 ? ['square', 'triangle'] : WAVES;
  if (!Array.isArray(value.tracks) || value.tracks.length !== waves.length) fail('Nombre de pistes incorrect.');
  const tracks = Array.from(value.tracks, (track, index) => {
    keys(track, Object.hasOwn(track ?? {}, 'enabled') ? ['wave', 'gain', 'notes', 'enabled'] : ['wave', 'gain', 'notes'], 'Piste');
    if (Object.hasOwn(track, 'enabled') && typeof track.enabled !== 'boolean') fail('L’activation d’une piste doit être un booléen.');
    if (track.wave !== waves[index]) fail('Ordre des instruments incorrect.');
    if (!finite(track.gain) || track.gain < 0 || track.gain > 1) fail('Le gain doit être compris entre 0 et 1.');
    if (!Array.isArray(track.notes) || track.notes.length !== value.steps) fail('La longueur des notes doit correspondre à la grille.');
    const notes = Array.from(track.notes, (note) => {
      if (note !== null && (!Number.isInteger(note) || note < 60 || note > 84)) fail('Chaque note doit être vide ou un entier MIDI de 60 à 84.');
      return note;
    });
    return { wave: track.wave, gain: track.gain, enabled: track.enabled ?? true, notes };
  });
  let sample = null;
  if (value.sample !== null) {
    sampleBytes(value.sample);
    sample = { name: value.sample.name, rate: SAMPLE_RATE, pcm: value.sample.pcm };
  }
  const migrated = WAVES.map(wave => tracks.find(track => track.wave === wave) ?? { wave, gain: 0.4, enabled: true, notes: Array(value.steps).fill(null) });
  return { format: value.format, version: 2, name: value.name, bpm: value.bpm, steps: value.steps, tracks: migrated, sample };
}
export function hasSound(project) {
  const p = validateProject(project);
  return p.tracks.some((track) => track.enabled && track.gain > 0 && track.notes.some((note) => note !== null)) || Boolean(p.sample?.pcm.length);
}
function projectDuration(p) {
  const samples = p.sample ? sampleBytes(p.sample).length : 0;
  return Math.min(MAX_SECONDS, Math.max(p.steps * 60 / p.bpm / 4, samples / SAMPLE_RATE));
}
export function duration(project) { return projectDuration(validateProject(project)); }
export function decodeSample(sample) {
  return Float32Array.from(sampleBytes(sample), (byte) => (byte - 128) / 128);
}
function bytesBase64(bytes) {
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 8192) chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  return btoa(chunks.join(''));
}
export function encodeSample(samples) {
  if (!(samples instanceof Float32Array) || samples.length > MAX_SAMPLES) fail('Audio : tableau Float32 attendu, limité à 60 secondes.');
  const bytes = new Uint8Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    if (!Number.isFinite(samples[i])) fail('Audio : amplitude non finie.');
    bytes[i] = Math.max(0, Math.min(255, Math.round(samples[i] * 128 + 128)));
  }
  return bytesBase64(bytes);
}
export function render(project) {
  const p = validateProject(project);
  const output = new Float32Array(Math.min(MAX_SAMPLES, Math.round(projectDuration(p) * SAMPLE_RATE)));
  if (p.sample) output.set(decodeSample(p.sample).subarray(0, output.length));
  const stepSamples = SAMPLE_RATE * 60 / p.bpm / 4;
  for (const track of p.tracks) {
    if (!track.enabled) continue;
    // Merge adjacent identical pitches before applying phase and envelope.
    for (let step = 0; step < p.steps;) {
      const pitch = track.notes[step];
      const first = step++;
      if (pitch === null || track.gain === 0) continue;
      while (step < p.steps && track.notes[step] === pitch) step++;
      const start = Math.round(first * stepSamples);
      const end = Math.min(output.length, Math.round(step * stepSamples));
      const frequency = 440 * 2 ** ((pitch - 69) / 12);
      let noise = (first + 1) * 1234567 + pitch;
      let noiseValue = 0, noiseCycle = -1;
      for (let i = start; i < end; i++) {
        const offset = i - start;
        const cycles = offset * frequency / SAMPLE_RATE;
        const phase = cycles % 1;
        let oscillator;
        switch (track.wave) {
          case 'square': oscillator = phase < 0.5 ? 1 : -1; break;
          case 'pulse': oscillator = phase < 0.25 ? 1 : -1; break;
          case 'triangle': oscillator = 1 - 4 * Math.abs(phase - 0.5); break;
          case 'saw': oscillator = 2 * phase - 1; break;
          case 'sine': oscillator = Math.sin(2 * Math.PI * phase); break;
          case 'noise':
            // Seeded, pitch-dependent sample-and-hold noise, identical on export.
            if (Math.floor(cycles * 8) !== noiseCycle) {
              noiseCycle = Math.floor(cycles * 8);
              noise = (Math.imul(noise, 1664525) + 1013904223) >>> 0;
              noiseValue = noise / 2147483648 - 1;
            }
            oscillator = noiseValue;
            break;
        }
        const envelope = Math.max(0, Math.min(1, offset / (SAMPLE_RATE * 0.002), (end - 1 - i) / (SAMPLE_RATE * 0.015)));
        output[i] += oscillator * envelope * track.gain;
      }
    }
  }
  let peak = 0;
  for (const value of output) peak = Math.max(peak, Math.abs(value));
  if (peak > 0.85) {
    const scale = 0.8499999 / peak;
    for (let i = 0; i < output.length; i++) output[i] *= scale;
  }
  return output;
}
function fourCC(view, offset) {
  return String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3));
}
export function importWav(buffer) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 12) fail('WAV : en-tête absent ou tronqué.');
  const view = new DataView(buffer);
  if (fourCC(view, 0) !== 'RIFF' || fourCC(view, 8) !== 'WAVE') fail('WAV : conteneur RIFF/WAVE attendu.');
  if (view.getUint32(4, true) + 8 !== buffer.byteLength) fail('WAV : taille RIFF incorrecte ou fichier tronqué.');
  let format = null;
  let data = null;
  let offset = 12;
  while (offset < view.byteLength) {
    if (offset + 8 > view.byteLength) fail('WAV : en-tête de bloc tronqué.');
    const id = fourCC(view, offset);
    const size = view.getUint32(offset + 4, true);
    const start = offset + 8;
    const next = start + size + (size % 2);
    if (next > view.byteLength) fail('WAV : bloc tronqué ou octet de remplissage absent.');
    if (id === 'fmt ') {
      if (format || size < 16) fail('WAV : bloc de format incorrect ou dupliqué.');
      const codec = view.getUint16(start, true);
      const channels = view.getUint16(start + 2, true);
      const rate = view.getUint32(start + 4, true);
      const byteRate = view.getUint32(start + 8, true);
      const align = view.getUint16(start + 12, true);
      const bits = view.getUint16(start + 14, true);
      if (codec !== 1 || bits !== 8 || ![1, 2].includes(channels)) fail('WAV : seuls les fichiers PCM 8 bits mono ou stéréo sont acceptés.');
      if (rate < 1 || rate > 384000 || align !== channels || byteRate !== rate * channels) fail('WAV : fréquence, débit ou alignement incorrect.');
      if (size !== 16 && (size < 18 || view.getUint16(start + 16, true) !== size - 18)) fail('WAV : extension de format incorrecte.');
      format = { channels, rate };
    } else if (id === 'data') {
      if (data) fail('WAV : bloc audio dupliqué.');
      data = { start, size };
    }
    offset = next;
  }
  if (!format || !data) fail('WAV : blocs format ou audio manquants.');
  if (!data.size || data.size % format.channels !== 0) fail('WAV : données audio vides ou mal alignées.');
  const frames = data.size / format.channels;
  if (frames / format.rate > MAX_SECONDS) fail('WAV : durée limitée à 60 secondes.');
  const count = Math.max(1, Math.round(frames * SAMPLE_RATE / format.rate));
  const samples = new Float32Array(count);
  const frameValue = (index) => {
    let sum = 0;
    for (let channel = 0; channel < format.channels; channel++) sum += (view.getUint8(data.start + index * format.channels + channel) - 128) / 128;
    return sum / format.channels;
  };
  for (let i = 0; i < count; i++) {
    const position = Math.min(frames - 1, i * format.rate / SAMPLE_RATE);
    const left = Math.floor(position);
    const mix = position - left;
    samples[i] = frameValue(left) * (1 - mix) + frameValue(Math.min(frames - 1, left + 1)) * mix;
  }
  return { name: 'Audio importé', rate: SAMPLE_RATE, pcm: encodeSample(samples) };
}
export function exportWav(project) {
  const p = validateProject(project);
  if (!hasSound(p)) fail('Le projet est vide : ajoutez une note ou importez un audio avant l’export.');
  const samples = render(p);
  const data = Uint8Array.from(atob(encodeSample(samples)), (char) => char.charCodeAt(0));
  const result = new Uint8Array(44 + data.length + data.length % 2);
  const view = new DataView(result.buffer);
  const text = (offset, value) => { for (let i = 0; i < value.length; i++) result[offset + i] = value.charCodeAt(i); };
  text(0, 'RIFF'); view.setUint32(4, result.length - 8, true); text(8, 'WAVE');
  text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, SAMPLE_RATE, true); view.setUint32(28, SAMPLE_RATE, true);
  view.setUint16(32, 1, true); view.setUint16(34, 8, true); text(36, 'data'); view.setUint32(40, data.length, true);
  result.set(data, 44);
  return result;
}
