import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browserEngine } from '../scripts/build-engine.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('the browser copy of the data code is up to date (run "npm run build" if this fails)', () => {
  assert.equal(fs.readFileSync(path.join(root, 'site/shared/engine.js'), 'utf8'), browserEngine());
});

test('the browser copy runs the same store as the server', () => {
  const window = {};
  new Function('window', 'crypto', 'btoa', fs.readFileSync(path.join(root, 'site/shared/engine.js'), 'utf8'))(window, globalThis.crypto, globalThis.btoa);
  const E = window.SelfmadeEngine;
  const store = new E.Store('demo');
  const today = '2027-03-10';
  let r = E.handle(store, 'POST', '/api/clients', { name: 'Lumen Coffee' }, today);
  const c = store.clients[0];
  assert.equal(r.data.id, c.id);
  assert.match(c.portalToken, /^[A-Za-z0-9_-]{24}$/);
  r = E.handle(store, 'POST', '/api/proposals', { clientId: c.id, title: 'Rebrand', items: [{ title: 'Identity', price: 400000 }] }, today);
  E.handle(store, 'POST', `/api/proposals/${r.data.id}/send`, {}, today);
  const proj = E.handle(store, 'POST', `/api/proposals/${r.data.id}/accept`, {}, today).data.projectId;
  E.handle(store, 'POST', `/api/projects/${proj}/time`, { hours: 2 }, today);
  store.addFile(proj, { name: 'brief.pdf', data: new Uint8Array([1, 2, 3]) });
  assert.equal(store.projects[0].files[0].size, 3);
  assert.throws(() => E.handle(store, 'POST', `/api/projects/${proj}/invoice`, { from: 'time' }, today), (e) => e instanceof E.InputError && /hourly rate/.test(e.message));
  E.handle(store, 'POST', `/api/projects/${proj}/invoice`, { from: 'proposal' }, today);
  const state = E.appState(store, today);
  assert.equal(E.money.totals(state.invoices[0]).total, 400000);
  assert.equal(E.handle(store, 'GET', '/api/nothing', {}, today), null);
});

test('the app builds its pages without inserting HTML from data', () => {
  const js = fs.readFileSync(path.join(root, 'site/app/app.js'), 'utf8');
  assert.ok(!/innerHTML|insertAdjacentHTML|document\.write/.test(js));
});
