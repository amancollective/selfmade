import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { start, fakeStripe } from './helpers.js';
import { staticFile } from '../server.mjs';
import { onAccent } from '../src/portal.js';

const KEY = 'sk_test_1234567890abcdef';
const PW = { SELFMADE_PASSWORD: 'a long enough password' };
async function signedIn(opts = {}) {
  const s = await start({ ...opts, env: { ...PW, ...(opts.env ?? {}) } });
  await s.api('POST', '/api/login', { password: PW.SELFMADE_PASSWORD });
  return s;
}

test('sign in protects the app; portals need their own link', async () => {
  const s = await start({ env: PW });
  assert.equal((await s.api('GET', '/api/state')).status, 401);
  assert.equal((await s.api('POST', '/api/login', { password: 'wrong' })).status, 401);
  assert.equal((await s.api('POST', '/api/login', { password: PW.SELFMADE_PASSWORD }, { 'X-Selfmade': '0' })).status, 403);
  assert.equal((await s.api('POST', '/api/login', { password: PW.SELFMADE_PASSWORD })).status, 200);
  assert.equal((await s.api('GET', '/api/state')).status, 200);
  assert.equal((await s.visit('GET', '/p/' + 'x'.repeat(24))).status, 404);
  await s.close();
});

test('proposal to project to invoice to paid, through the client portal', async () => {
  const stripe = fakeStripe();
  const s = await signedIn({ fetch: stripe.fetch, env: { SELFMADE_PUBLIC_URL: 'https://studio.example' } });
  await s.api('PUT', '/api/settings', { studio: { name: 'Studio Saar', email: 'hi@studio.example' }, accent: '#ff7a59', stripeKey: KEY, hourlyRate: 9000, paymentInstructions: 'IBAN: XX00 0000' });
  let r = await s.api('POST', '/api/clients', { name: 'Lumen Coffee', contact: 'Mia', email: 'mia@lumen.example' });
  const client = r.data.clients[0];
  assert.ok(client.portalToken.length >= 20);
  r = await s.api('POST', '/api/proposals', { clientId: client.id, title: 'Lumen Coffee rebrand', intro: 'Discovery, identity and packaging.', items: [{ title: 'Discovery and research', price: 180000 }, { title: 'Identity and logo', price: 460000 }, { title: 'Packaging system', price: 320000 }] });
  const prop = r.data.proposals[0];
  assert.equal(prop.number, '1');
  assert.equal(prop.validUntil, '2027-04-09');
  // A draft isn't in the portal.
  let page = await s.visit('GET', `/p/${client.portalToken}`);
  assert.doesNotMatch(page.text, /Lumen Coffee rebrand/);
  await s.api('POST', `/api/proposals/${prop.id}/send`);
  page = await s.visit('GET', `/p/${client.portalToken}`);
  assert.match(page.text, /Studio Saar/);
  assert.match(page.text, /Lumen Coffee rebrand/);
  assert.match(page.text, /\$9,600\.00/);
  assert.match(page.text, /Accept proposal/);
  assert.match(page.text, /portal-theme\.css\?c=FF7A59/);
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
  // Accepting needs a name.
  let res = await s.visit('POST', `/p/${client.portalToken}/accept/${prop.id}`, { name: '' });
  assert.equal(res.status, 400);
  res = await s.visit('POST', `/p/${client.portalToken}/accept/${prop.id}`, { name: 'Mia Tran' });
  assert.equal(res.status, 303);
  r = await s.api('GET', '/api/state');
  const accepted = r.data.proposals[0];
  assert.equal(accepted.status, 'accepted');
  assert.equal(accepted.acceptedBy, 'Mia Tran');
  const proj = r.data.projects[0];
  assert.equal(proj.name, 'Lumen Coffee rebrand');
  assert.deepEqual(proj.tasks.map((t) => t.title), ['Discovery and research', 'Identity and logo', 'Packaging system']);
  assert.equal(proj.hourlyRate, 9000);
  assert.match((await s.api('PUT', `/api/proposals/${prop.id}`, { title: 'x' })).data.error, /accepted/);
  // Work on the project: tasks, time and a shared file.
  await s.api('PUT', `/api/projects/${proj.id}/tasks/${proj.tasks[0].id}`, { status: 'done' });
  await s.api('POST', `/api/projects/${proj.id}/tasks`, { title: 'Internal: tidy files', shared: false });
  await s.api('POST', `/api/projects/${proj.id}/time`, { hours: 3.5, note: 'Workshop', date: '2027-03-08' });
  await s.api('POST', `/api/projects/${proj.id}/time`, { hours: '2', note: 'Moodboard' });
  assert.match((await s.api('POST', `/api/projects/${proj.id}/time`, { hours: 30 })).data.error, /0.1 to 24/);
  r = await s.api('POST', `/api/projects/${proj.id}/files`, Buffer.from('%PDF moodboard'), { 'X-Filename': 'Moodboard v2.pdf', 'X-Shared': '1', 'Content-Type': 'application/octet-stream' });
  assert.equal(r.status, 201);
  await s.api('POST', `/api/projects/${proj.id}/files`, Buffer.from('secret notes'), { 'X-Filename': 'internal.txt', 'Content-Type': 'application/octet-stream' });
  r = await s.api('GET', '/api/state');
  const files = r.data.projects[0].files;
  page = await s.visit('GET', `/p/${client.portalToken}`);
  assert.match(page.text, /1 of 3 tasks done/, 'only shared tasks count');
  assert.doesNotMatch(page.text, /Internal: tidy files/);
  assert.match(page.text, /Moodboard v2\.pdf/);
  assert.doesNotMatch(page.text, /internal\.txt/);
  const shared = files.find((f) => f.shared);
  const hidden = files.find((f) => !f.shared);
  res = await s.visit('GET', `/p/${client.portalToken}/files/${shared.id}`);
  assert.equal(res.status, 200);
  assert.equal(res.text, '%PDF moodboard');
  assert.equal((await s.visit('GET', `/p/${client.portalToken}/files/${hidden.id}`)).status, 404, 'unshared files can\'t be downloaded from the portal');
  // Invoice the hours.
  r = await s.api('POST', `/api/projects/${proj.id}/invoice`, { from: 'time' });
  const inv = r.data.invoices.find((x) => x.id === r.data.id);
  assert.equal(inv.lines.length, 1);
  assert.equal(inv.lines[0].qty, 5.5);
  assert.equal(inv.lines[0].price, 9000);
  assert.ok(r.data.projects[0].time.every((t) => t.invoiceId === inv.id), 'time is marked as invoiced');
  assert.match((await s.api('POST', `/api/projects/${proj.id}/invoice`, { from: 'time' })).data.error, /hasn't been invoiced/);
  assert.equal(r.data.reports.hours[0].unbilled, 0);
  await s.api('POST', `/api/invoices/${inv.id}/send`);
  page = await s.visit('GET', `/p/${client.portalToken}`);
  assert.match(page.text, /Invoice 1: Lumen Coffee rebrand/);
  assert.match(page.text, /Pay \$495\.00 by card/);
  assert.match(page.text, /IBAN: XX00 0000/);
  // Pay by card.
  res = await s.visit('POST', `/p/${client.portalToken}/pay/${inv.id}`, {});
  assert.equal(res.status, 303);
  const session = res.headers.get('location').split('/').pop();
  assert.equal(stripe.calls[0].body['line_items[0][price_data][unit_amount]'], '49500');
  assert.equal(stripe.calls[0].body.success_url, `https://studio.example/p/${client.portalToken}?invoice=${inv.id}&paid={CHECKOUT_SESSION_ID}#invoices`);
  page = await s.visit('GET', `/p/${client.portalToken}?invoice=${inv.id}&paid=${session}`);
  assert.match(page.text, /didn&#39;t go through/);
  stripe.pay(session);
  page = await s.visit('GET', `/p/${client.portalToken}?invoice=${inv.id}&paid=${session}`);
  assert.match(page.text, /payment for invoice 1 was received/);
  await s.visit('GET', `/p/${client.portalToken}?invoice=${inv.id}&paid=${session}`);
  r = await s.api('GET', '/api/state');
  assert.equal(r.data.invoices[0].status, 'paid');
  assert.equal(r.data.invoices[0].payments.length, 1);
  assert.equal(r.data.reports.income.at(-1).amount, 49500);
  assert.equal(r.data.reports.year, 49500);
  assert.ok(r.data.clients[0].lastSeen, 'the app knows the client opened the portal');
  await s.close();
});

test('one client can never see another client\'s things', async () => {
  const s = await signedIn();
  const a = (await s.api('POST', '/api/clients', { name: 'Alpha' })).data.clients[0];
  const b = (await s.api('POST', '/api/clients', { name: 'Beta' })).data.clients[1];
  const pb = (await s.api('POST', '/api/proposals', { clientId: b.id, title: 'Beta secret plan', items: [{ title: 'Work', price: 100 }] })).data.proposals[0];
  await s.api('POST', `/api/proposals/${pb.id}/send`);
  const projB = (await s.api('POST', '/api/projects', { clientId: b.id, name: 'Beta project' })).data.projects[0];
  await s.api('POST', `/api/projects/${projB.id}/files`, Buffer.from('beta file'), { 'X-Filename': 'beta.pdf', 'X-Shared': '1' });
  const fileB = (await s.api('GET', '/api/state')).data.projects[0].files[0];
  const invB = (await s.api('POST', '/api/invoices', { clientId: b.id, lines: [{ desc: 'x', qty: 1, price: 100 }] })).data.invoices[0];
  await s.api('POST', `/api/invoices/${invB.id}/send`);
  const page = await s.visit('GET', `/p/${a.portalToken}`);
  assert.doesNotMatch(page.text, /Beta/);
  assert.equal((await s.visit('GET', `/p/${a.portalToken}/files/${fileB.id}`)).status, 404);
  await s.visit('POST', `/p/${a.portalToken}/accept/${pb.id}`, { name: 'Alpha person' });
  assert.equal((await s.api('GET', '/api/state')).data.proposals[0].status, 'sent', 'Alpha\'s link can\'t accept Beta\'s proposal');
  assert.equal((await s.visit('POST', `/p/${a.portalToken}/pay/${invB.id}`, {})).headers.get('location'), `/p/${a.portalToken}`);
  // A new portal link retires the old one.
  const old = b.portalToken;
  await s.api('POST', `/api/clients/${b.id}/portal-link`);
  assert.equal((await s.visit('GET', `/p/${old}`)).status, 404);
  assert.match((await s.api('POST', '/api/invoices', { clientId: a.id, projectId: projB.id })).data.error, /another client/);
  await s.close();
});

test('proposals expire, and only drafts can be deleted', async () => {
  const s = await signedIn();
  const c = (await s.api('POST', '/api/clients', { name: 'Late Co' })).data.clients[0];
  assert.match((await s.api('POST', '/api/proposals', { clientId: c.id, title: 'x' }).then((r) => s.api('POST', `/api/proposals/${r.data.id}/send`))).data.error, /at least one part/);
  const p = (await s.api('POST', '/api/proposals', { clientId: c.id, title: 'Quick job', items: [{ title: 'Work', price: 5000 }], validUntil: '2027-03-01' })).data.proposals[1];
  await s.api('POST', `/api/proposals/${p.id}/send`);
  let page = await s.visit('GET', `/p/${c.portalToken}`);
  assert.match(page.text, /Expired/);
  assert.doesNotMatch(page.text, /Accept proposal/);
  assert.match((await s.api('DELETE', `/api/proposals/${p.id}`)).data.error, /Only drafts/);
  // You can still mark it accepted yourself, after a phone call.
  const r = await s.api('POST', `/api/proposals/${p.id}/accept`);
  assert.ok(r.data.projectId);
  await s.close();
});

test('invoices: from the proposal, payments, void, and numbers that stay in order', async () => {
  const s = await signedIn();
  await s.api('PUT', '/api/settings', { taxRate: 20, taxLabel: 'VAT', currency: 'GBP', locale: 'en-GB' });
  const c = (await s.api('POST', '/api/clients', { name: 'Brand Co' })).data.clients[0];
  const p = (await s.api('POST', '/api/proposals', { clientId: c.id, title: 'Site', items: [{ title: 'Design', price: 200000 }, { title: 'Build', price: 300000 }] })).data.proposals[0];
  await s.api('POST', `/api/proposals/${p.id}/send`);
  const proj = (await s.api('POST', `/api/proposals/${p.id}/accept`)).data.projects[0];
  let r = await s.api('POST', `/api/projects/${proj.id}/invoice`, { from: 'proposal' });
  let inv = r.data.invoices.find((x) => x.id === r.data.id);
  assert.deepEqual(inv.lines.map((l) => [l.desc, l.price]), [['Design', 200000], ['Build', 300000]]);
  assert.equal(inv.taxRate, 20);
  assert.match((await s.api('POST', `/api/invoices/${inv.id}/payments`, { amount: 100 })).data.error, /Send the invoice first/);
  await s.api('POST', `/api/invoices/${inv.id}/send`);
  const page = await s.visit('GET', `/p/${c.portalToken}`);
  assert.match(page.text, /£6,000\.00/);
  assert.match(page.text, /VAT 20%/);
  r = await s.api('POST', `/api/invoices/${inv.id}/payments`, { amount: 300000, method: 'bank' });
  assert.equal(r.data.invoices[0].status, 'sent');
  assert.match((await s.api('POST', `/api/invoices/${inv.id}/void`)).data.error, /has payments/);
  r = await s.api('POST', `/api/invoices/${inv.id}/payments`, { method: 'bank' });
  assert.equal(r.data.invoices[0].status, 'paid');
  assert.match((await s.api('PUT', `/api/invoices/${inv.id}`, { notes: 'x' })).data.error, /is paid/);
  const second = (await s.api('POST', '/api/invoices', { clientId: c.id, lines: [{ desc: 'Extra', qty: 1, price: 1000 }] })).data;
  assert.equal(second.invoices.find((x) => x.id === second.id).number, '2');
  await s.api('POST', `/api/invoices/${second.id}/send`);
  r = await s.api('POST', `/api/invoices/${second.id}/void`);
  assert.equal(r.data.invoices.find((x) => x.id === second.id).status, 'void');
  assert.match((await s.api('DELETE', `/api/invoices/${second.id}`)).data.error, /Only drafts/);
  assert.match((await s.api('DELETE', `/api/clients/${c.id}`)).data.error, /sent invoices/);
  await s.close();
});

test('files: types, sizes and deleting a project deletes its files', async () => {
  const s = await signedIn();
  const c = (await s.api('POST', '/api/clients', { name: 'Files Co' })).data.clients[0];
  const p = (await s.api('POST', '/api/projects', { clientId: c.id, name: 'Assets' })).data.projects[0];
  assert.match((await s.api('POST', `/api/projects/${p.id}/files`, Buffer.from('MZ'), { 'X-Filename': 'tool.exe' })).data.error, /isn't one of them/);
  await s.api('POST', `/api/projects/${p.id}/files`, Buffer.from('fig'), { 'X-Filename': 'Logo.fig' });
  const f = (await s.api('GET', '/api/state')).data.projects[0].files[0];
  const r = await s.api('GET', `/api/files/${f.id}`);
  assert.match(r.headers.get('content-disposition'), /^attachment/);
  await s.api('PUT', `/api/files/${f.id}`, { shared: true });
  assert.equal((await s.api('GET', '/api/state')).data.projects[0].files[0].shared, true);
  const onDisk = path.join(s.dataDir, 'files', f.id);
  assert.ok(fs.existsSync(onDisk));
  await s.api('DELETE', `/api/projects/${p.id}`);
  assert.ok(!fs.existsSync(onDisk));
  await s.close();
});

test('settings check what you type, and the key never goes back to the browser', async () => {
  const s = await signedIn();
  assert.match((await s.api('PUT', '/api/settings', { accent: 'red' })).data.error, /#A996FF/);
  assert.match((await s.api('PUT', '/api/settings', { studio: { website: 'javascript:alert(1)' } })).data.error, /https/);
  assert.match((await s.api('PUT', '/api/settings', { stripeKey: 'pk_live_x' })).data.error, /sk_/);
  const r = await s.api('PUT', '/api/settings', { stripeKey: KEY });
  assert.ok(!JSON.stringify(r.data).includes(KEY));
  assert.equal(r.data.settings.stripeTest, true);
  const css = await s.visit('GET', '/portal-theme.css?c=000000');
  assert.match(css.text, /--accent:#000000;--on-accent:#FFFFFF/);
  assert.match((await s.visit('GET', '/portal-theme.css?c=}body{')).text, /--accent:#A996FF/);
  assert.equal(onAccent('#FFD166'), '#160F29');
  await s.close();
});

test('only the app\'s own files are served', () => {
  assert.ok(staticFile('/app/'));
  assert.equal(staticFile('/../server.mjs'), null);
  assert.equal(staticFile('/.git/config'), null);
});
