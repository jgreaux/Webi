// Minimal browser for exercising the shipped scripts in the same order as index.html.
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

module.exports = function editor(options = {}) {
  const elements = new Map(), keyListeners = [];
  const context = {
    clearRect() {}, drawImage() {}, fillRect() {},
    getImageData() { return {data: [169, 198, 91, 255]}; }
  };
  function el() {
    const classes = new Set();
    return {
      value: '', style: {}, dataset: {}, firstChild: {}, children: [],
      classList: {
        add(name) { classes.add(name); }, remove(name) { classes.delete(name); },
        contains(name) { return classes.has(name); },
        toggle(name, on) { if (on) classes.add(name); else classes.delete(name); }
      },
      clientWidth: 800, clientHeight: 448,
      getContext: () => context,
      append(...a) { this.children.push(...a); }, replaceChildren() { this.children = []; },
      setAttribute(k, v) { this[k] = v; }, removeAttribute(k) { delete this[k]; },
      addEventListener() {}, focus() {}, select() {}, setPointerCapture() {},
      getBoundingClientRect() { return {left: 0, top: 0, width: 448, height: 448}; },
      showModal() { this.open = true; }, close() { this.open = false; },
      click() { if (!this.disabled) this.onclick?.(); }, toBlob(fn) { fn({}); }
    };
  }
  const document = {
    documentElement: el(),
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, el());
      return elements.get(id);
    },
    createElement: el, createTextNode: s => s,
    querySelector() { return null; }, querySelectorAll() { return []; },
    addEventListener(type, handler) { if (type === 'keydown') keyListeners.push(handler); }
  };
  const viewport = document.getElementById('canvasViewport');
  Object.assign(document.getElementById('editor'), {width: 64, height: 64});
  viewport.getBoundingClientRect = () => ({left: 0, top: 0, width: viewport.clientWidth, height: viewport.clientHeight});
  document.getElementById('canvasWrap').parentElement = viewport;
  const sandbox = vm.createContext({
    document, keyListeners, console, Blob,
    URL: {createObjectURL() { return 'blob:x'; }, revokeObjectURL() {}},
    localStorage: {getItem() { return null; }, setItem() {}},
    window: {addEventListener() {}, scrollTo() {}, innerWidth: 800, innerHeight: 800},
    setTimeout() {}, clearTimeout() {}, setInterval() {}, clearInterval() {}, prompt() {},
    ...options
  });
  const load = file => fs.readFileSync(path.join(__dirname, '../dist', file), 'utf8');
  for (const [, file] of load('index.html').matchAll(/<script src="([\w.-]+)"/g)) {
    if (file === 'projects-ui.js' && !options.webdesk) continue;
    vm.runInContext(load(file), sandbox, {filename: file});
  }
  return sandbox;
};
