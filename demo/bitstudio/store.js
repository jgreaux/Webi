import { validateProject } from './engine.js';

const PROJECT_PATH = 'composition.json';
const RESERVED = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i;
const MAX_FILENAME = 80;

function safeFilename(filename) {
  if (typeof filename !== 'string' || filename.length > MAX_FILENAME ||
      !/^[a-z0-9][a-z0-9._-]*$/i.test(filename) || filename.endsWith('.') ||
      filename.includes('..') || RESERVED.test(filename)) {
    throw new Error('Nom de fichier non portable : utilisez un nom ASCII simple sans chemin (80 caractères maximum).');
  }
  return filename;
}

/** A portable basename, including its extension, at most 80 ASCII characters. */
export function projectFilename(project, extension) {
  if (typeof extension !== 'string' || !/^\.?[a-z0-9]{1,10}$/i.test(extension)) {
    throw new Error('Extension de fichier incorrecte.');
  }
  const suffix = `.${extension.replace(/^\./, '').toLowerCase()}`;
  let slug = String(project?.name ?? '').normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!slug) slug = 'composition';
  if (RESERVED.test(slug)) slug = `composition-${slug}`;
  slug = slug.slice(0, MAX_FILENAME - suffix.length).replace(/-+$/g, '');
  return safeFilename(slug + suffix);
}

export function utf8Bytes(text) {
  if (typeof text !== 'string') throw new TypeError('Texte UTF-8 attendu.');
  return new TextEncoder().encode(text);
}

function base64(bytes) {
  const chunks = [];
  // Bound argument count even for multi-megabyte imported audio.
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)));
  }
  return btoa(chunks.join(''));
}

/** Persistence uses only the private WebDesk v2 filesystem, never source/db. */
export class ProjectStore {
  #api;
  #writes = Promise.resolve();

  constructor(api) {
    if (!api?.fs || !['exists', 'readFile', 'writeFile'].every((key) => typeof api.fs[key] === 'function')) {
      throw new TypeError('API WebDesk v2 fs indisponible.');
    }
    this.#api = api;
  }

  async load() {
    await this.#writes;
    if (!(await this.#api.fs.exists(PROJECT_PATH))) return null;
    const json = await this.#api.fs.readFile(PROJECT_PATH, 'utf8');
    return validateProject(JSON.parse(json));
  }

  save(project) {
    let snapshot;
    try {
      // validateProject returns a deep clone: later UI mutations cannot change this write.
      snapshot = JSON.stringify(validateProject(project));
    } catch (error) {
      return Promise.reject(error);
    }
    const write = this.#writes.then(() => this.#api.fs.writeFile(PROJECT_PATH, snapshot, 'utf8'));
    // Keep the queue usable, but return the original rejection to this caller.
    this.#writes = write.catch(() => {});
    return write;
  }

  async exportFile(filename, bytes) {
    const path = `exports/${safeFilename(filename)}`;
    if (!(bytes instanceof Uint8Array)) throw new TypeError('Export : Uint8Array attendu.');
    // Encode before awaiting so callers can safely reuse or mutate their byte array.
    const content = base64(bytes);
    await this.#api.fs.writeFile(path, content, 'base64');
    return path;
  }
}
