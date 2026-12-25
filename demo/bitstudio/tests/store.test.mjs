import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject, SAMPLE_RATE } from '../engine.js';
import { ProjectStore, projectFilename, utf8Bytes } from '../store.js';

function mockApi(overrides = {}) {
  const files = new Map();
  const calls = [];
  const fs = Object.freeze({
    async exists(path) {
      assert.equal(this, fs);
      calls.push(['exists', path]);
      return overrides.exists ? overrides.exists(path) : files.has(path);
    },
    async readFile(path, encoding = 'utf8') {
      assert.equal(this, fs);
      calls.push(['readFile', path, encoding]);
      if (overrides.readFile) return overrides.readFile(path, encoding);
      if (!files.has(path)) throw new Error('missing');
      return files.get(path);
    },
    async writeFile(path, content, encoding = 'utf8') {
      assert.equal(this, fs);
      calls.push(['writeFile', path, content, encoding]);
      if (overrides.writeFile) await overrides.writeFile(path, content, encoding);
      files.set(path, content);
      return null;
    },
  });
  // Any fallback or accidental mutation must fail rather than mask a native error.
  const api = Object.freeze({ fs, get source() { throw new Error('source forbidden'); },
    get db() { throw new Error('db forbidden'); } });
  return { api, calls, files };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

const project = (name = 'Projet') => ({ ...createProject(), name });

test('absent project returns null without trying readFile', async () => {
  const { api, calls } = mockApi();
  assert.equal(await new ProjectStore(api).load(), null);
  assert.deepEqual(calls, [['exists', 'composition.json']]);
});

test('UTF-8 save/load keeps embedded sample and frozen native API unchanged', async () => {
  const { api, calls } = mockApi();
  const store = new ProjectStore(api);
  const value = project('Été 🎛');
  value.sample = { name: 'Importé', rate: SAMPLE_RATE, pcm: 'AID/' };
  assert.equal(await store.save(value), null);
  assert.deepEqual(await store.load(), value);
  assert.deepEqual(calls, [
    ['writeFile', 'composition.json', JSON.stringify(value), 'utf8'],
    ['exists', 'composition.json'], ['readFile', 'composition.json', 'utf8'],
  ]);
  assert.ok(Object.isFrozen(api));
  assert.ok(Object.isFrozen(api.fs));
});

test('corrupt JSON and invalid project are reported, never silently reset', async () => {
  for (const text of ['{broken', '{}', JSON.stringify({ ...project(), bpm: 0 })]) {
    const { api, files } = mockApi();
    files.set('composition.json', text);
    await assert.rejects(new ProjectStore(api).load());
    assert.equal(files.get('composition.json'), text);
  }
});

test('load propagates exists and read errors unchanged', async () => {
  const error = new Error('native access denied');
  for (const overrides of [
    { exists() { throw error; } },
    { exists: () => true, readFile() { throw error; } },
  ]) {
    await assert.rejects(new ProjectStore(mockApi(overrides).api).load(), (actual) => actual === error);
  }
});

test('save snapshots immediately and serializes pending writes FIFO', async () => {
  const first = deferred();
  const started = deferred();
  let count = 0;
  const { api, files, calls } = mockApi({ async writeFile() {
    if (++count === 1) { started.resolve(); await first.promise; }
  } });
  const store = new ProjectStore(api);
  const value = project('ancien');
  const older = store.save(value);
  value.name = 'récent';
  const newer = store.save(value);
  value.name = 'muté après enfilage';
  value.tracks[0].gain = 0.9;
  await started.promise;
  assert.equal(calls.length, 1, 'second write must not start while first is pending');
  assert.equal(JSON.parse(calls[0][2]).name, 'ancien');
  first.resolve();
  await Promise.all([older, newer]);
  assert.deepEqual(calls.map((call) => JSON.parse(call[2]).name), ['ancien', 'récent']);
  const saved = JSON.parse(files.get('composition.json'));
  assert.equal(saved.name, 'récent');
  assert.equal(saved.tracks[0].gain, 0.4);
});

test('a failed queued save rejects its caller but following writes still run', async () => {
  const first = deferred();
  const started = deferred();
  const error = new Error('disk full');
  let count = 0;
  const { api, files } = mockApi({ async writeFile() {
    if (++count === 1) { started.resolve(); await first.promise; }
  } });
  const store = new ProjectStore(api);
  const failed = assert.rejects(store.save(project('failed')), (actual) => actual === error);
  const next = store.save(project('recovered'));
  await started.promise;
  first.reject(error);
  await failed;
  await next;
  assert.equal(count, 2);
  assert.equal(JSON.parse(files.get('composition.json')).name, 'recovered');
  await store.save(project('later'));
  assert.equal(JSON.parse(files.get('composition.json')).name, 'later');
});

test('validation errors do not write or poison the queue', async () => {
  const { api, calls } = mockApi();
  const store = new ProjectStore(api);
  await assert.rejects(store.save({}));
  assert.equal(calls.length, 0);
  await store.save(project());
  assert.equal(calls.length, 1);
});

test('load waits for the pending save to finish', async () => {
  const gate = deferred();
  const started = deferred();
  const { api, calls } = mockApi({ async writeFile() { started.resolve(); await gate.promise; } });
  const store = new ProjectStore(api);
  const saving = store.save(project('pending'));
  const loading = store.load();
  await started.promise;
  assert.equal(calls.length, 1);
  gate.resolve();
  await saving;
  assert.equal((await loading).name, 'pending');
});

test('binary exports preserve every byte, typed-array offset and chunk boundaries', async () => {
  const { api, calls } = mockApi();
  const store = new ProjectStore(api);
  const backing = Uint8Array.from({ length: 1024 * 1024 + 19 }, (_, index) => index % 256);
  const bytes = backing.subarray(7, backing.length - 4);
  const path = await store.exportFile('mon-projet.wav', bytes);
  assert.equal(path, 'exports/mon-projet.wav');
  assert.equal(calls[0][0], 'writeFile');
  assert.equal(calls[0][1], path);
  assert.equal(calls[0][3], 'base64');
  assert.deepEqual(new Uint8Array(Buffer.from(calls[0][2], 'base64')), bytes);
});

test('empty and UTF-8 JSON byte exports use base64 without reinterpretation', async () => {
  const { api, calls } = mockApi();
  const store = new ProjectStore(api);
  await store.exportFile('empty.wav', new Uint8Array());
  assert.equal(calls[0][2], '');
  const json = JSON.stringify(project('Étude 🎛'));
  await store.exportFile('etude.json', utf8Bytes(json));
  assert.equal(Buffer.from(calls[1][2], 'base64').toString('utf8'), json);
});

test('export errors propagate and do not affect project saving', async () => {
  const error = new Error('export denied');
  const { api } = mockApi({ writeFile(path) { if (path.startsWith('exports/')) throw error; } });
  const store = new ProjectStore(api);
  await assert.rejects(store.exportFile('safe.wav', new Uint8Array()), (actual) => actual === error);
  await store.save(project());
});

test('export rejects traversal, unsafe basenames and non-byte data before filesystem access', async () => {
  const { api, calls } = mockApi();
  const store = new ProjectStore(api);
  const unsafe = ['', '.', '..', '../evil.wav', '/tmp/evil.wav', 'a/b.wav', 'a\\b.wav',
    'C:evil.wav', 'file\0.wav', 'nul.wav', 'CON.json', 'com1.wav', 'lpt9.wav',
    'é.wav', 'bad name.wav', 'trailing.', '-leading.wav', 'a'.repeat(81)];
  for (const filename of unsafe) await assert.rejects(store.exportFile(filename, new Uint8Array()));
  for (const bytes of [null, [], 'bytes', new ArrayBuffer(8), new DataView(new ArrayBuffer(8))]) {
    await assert.rejects(store.exportFile('safe.wav', bytes), TypeError);
  }
  assert.equal(calls.length, 0);
});

test('project filenames are ASCII slugs, portable and bounded including extension', async () => {
  assert.equal(projectFilename({ name: 'Été / mon projet 🎛' }, '.WAV'), 'ete-mon-projet.wav');
  assert.equal(projectFilename({ name: 'CON' }, 'json'), 'composition-con.json');
  assert.equal(projectFilename({ name: '\0.../😀' }, 'wav'), 'composition.wav');
  const { api } = mockApi();
  const store = new ProjectStore(api);
  for (const name of ['', 'NUL', 'aux', 'COM9', 'Lpt0', 'a'.repeat(1000), ' 漢字 ', '../C:\\x\0']) {
    const filename = projectFilename({ name }, 'json');
    assert.ok(filename.length <= 80);
    assert.match(filename, /^[a-z0-9][a-z0-9-]*\.json$/);
    await store.exportFile(filename, new Uint8Array());
  }
  for (const extension of ['', '../wav', '.tar.gz', '\0', 'wav/', 'a'.repeat(11)]) {
    assert.throws(() => projectFilename(project(), extension));
  }
});

test('UTF-8 helper encodes Unicode exactly and rejects non-text input', () => {
  const text = 'Été 🎛\0';
  assert.deepEqual(utf8Bytes(text), new Uint8Array(Buffer.from(text, 'utf8')));
  assert.throws(() => utf8Bytes({}), TypeError);
});

test('constructor fails clearly without a complete v2 filesystem', () => {
  for (const api of [undefined, {}, { fs: {} }, { fs: { exists() {}, readFile() {} } }]) {
    assert.throws(() => new ProjectStore(api), TypeError);
  }
});
