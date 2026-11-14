import {readFile,writeFile} from 'node:fs/promises';
const api=await readFile(new URL('../assets/api.js',import.meta.url),'utf8');
const browser=await readFile(new URL('../assets/browser.js',import.meta.url),'utf8');
// The guard precedes shared helpers so a native WebDesk page never replaces its API.
await writeFile(new URL('../assets/webdesk-local.js',import.meta.url),`/* WebDesk v2 — autonome ; voir docs/API.md */\nif (!window.webdesk || window.webdesk.version !== 2) {\n${api}\n${browser}\n}\n`);

await writeFile(new URL('../demo/notepad/webdesk-local.js',import.meta.url),await readFile(new URL('../assets/webdesk-local.js',import.meta.url)));
