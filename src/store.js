// Selfmade's data, kept in the data folder:
//   config.json    your studio's details, settings and Stripe key (readable by its owner only)
//   selfmade.json  clients, proposals, projects (with tasks and time) and invoices
//   files/         files you attach to projects
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseQty, totals, validCurrency, addDays, minorDigits } from './money.js';

export class InputError extends Error {}
const newId = () => crypto.randomBytes(6).toString('hex');
const newToken = () => crypto.randomBytes(18).toString('base64url');
const line = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const text = (v, max) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max);
export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const dateOr = (v, label, allowEmpty = true) => {
  if (v === undefined) return undefined;
  if ((v === null || v === '') && allowEmpty) return null;
  if (!isDate(String(v))) throw new InputError(`${label} needs a date like 2027-03-14.`);
  return String(v);
};
const email = (v) => {
  const e = line(v, 200);
  if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new InputError('That email address doesn\'t look right.');
  return e;
};
const money = (v, label) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 0 || n > 1e12) throw new InputError(`${label} needs to be an amount of 0 or more.`);
  return n;
};
const rate = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new InputError('The tax rate is a percentage from 0 to 100.');
  return Math.round(n * 1000) / 1000;
};

function writeJson(file, data, mode) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), mode ? { mode } : undefined);
  fs.renameSync(tmp, file);
}
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
}

export const FILE_TYPES = {
  '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml',
  '.ai': 'application/postscript', '.eps': 'application/postscript', '.psd': 'image/vnd.adobe.photoshop', '.fig': 'application/octet-stream', '.sketch': 'application/octet-stream',
  '.zip': 'application/zip', '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', '.key': 'application/octet-stream', '.txt': 'text/plain', '.csv': 'text/csv',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff2': 'font/woff2',
};
export const MAX_FILE = 100 * 1048576;
export const TASK_STATES = ['todo', 'doing', 'done'];

export const DEFAULTS = {
  studio: { name: '', email: '', website: '', address: '', taxNumber: '' },
  accent: '#A996FF', currency: 'USD', locale: 'en-US', taxRate: 0, taxLabel: 'Tax', termsDays: 14, proposalDays: 30, hourlyRate: 0,
  paymentInstructions: '', stripeKey: '', nextInvoice: 1, nextProposal: 1,
};

export class Store {
  constructor(dir, { now = () => Date.now() } = {}) {
    this.dir = dir;
    this.now = now;
    this.filesDir = path.join(dir, 'files');
    fs.mkdirSync(this.filesDir, { recursive: true });
    this.configFile = path.join(dir, 'config.json');
    this.dataFile = path.join(dir, 'selfmade.json');
    const c = readJson(this.configFile, {});
    this.config = { ...DEFAULTS, ...c, studio: { ...DEFAULTS.studio, ...c.studio } };
    const d = readJson(this.dataFile, {});
    this.clients = d.clients ?? [];
    this.proposals = d.proposals ?? [];
    this.projects = d.projects ?? [];
    this.invoices = d.invoices ?? [];
  }
  iso(t = this.now()) { return new Date(t).toISOString(); }
  saveConfig() { writeJson(this.configFile, this.config, 0o600); }
  save() { writeJson(this.dataFile, { clients: this.clients, proposals: this.proposals, projects: this.projects, invoices: this.invoices }); }
  find(list, id, what) {
    const x = this[list].find((y) => y.id === id);
    if (!x) throw new InputError(`That ${what} isn't here any more.`);
    return x;
  }

  /* ----- settings ----- */
  setSettings(input = {}) {
    const c = this.config;
    if (input.studio) {
      const s = input.studio;
      for (const [k, max] of [['name', 120], ['taxNumber', 60]]) if (s[k] !== undefined) c.studio[k] = line(s[k], max);
      if (s.email !== undefined) c.studio.email = email(s.email);
      if (s.address !== undefined) c.studio.address = text(s.address, 300);
      if (s.website !== undefined) {
        const w = line(s.website, 200);
        if (w && !/^https?:\/\/[^\s]+$/.test(w)) throw new InputError('Start the website with https://.');
        c.studio.website = w;
      }
    }
    if (input.accent !== undefined) {
      if (!/^#[0-9a-fA-F]{6}$/.test(String(input.accent))) throw new InputError('Choose a colour like #A996FF.');
      c.accent = String(input.accent).toUpperCase();
    }
    if (input.currency !== undefined) {
      const cur = String(input.currency).toUpperCase();
      if (!validCurrency(cur)) throw new InputError('Choose a currency such as USD, GBP or EUR.');
      if (cur !== c.currency && minorDigits(cur) !== minorDigits(c.currency) && (this.invoices.length || this.proposals.length)) throw new InputError('Saved amounts use your current currency\'s cents, so it can only change to a currency with the same number of decimal places.');
      c.currency = cur;
    }
    if (input.locale !== undefined) {
      try { new Intl.NumberFormat(String(input.locale)); } catch { throw new InputError('Choose a number style from the list.'); }
      c.locale = line(input.locale, 20) || 'en-US';
    }
    if (input.taxRate !== undefined) c.taxRate = rate(input.taxRate);
    if (input.taxLabel !== undefined) c.taxLabel = line(input.taxLabel, 30) || 'Tax';
    if (input.hourlyRate !== undefined) c.hourlyRate = money(input.hourlyRate, 'Your hourly rate');
    for (const [k, label] of [['termsDays', 'Payment terms'], ['proposalDays', 'Proposals valid for']]) {
      if (input[k] === undefined) continue;
      const n = Number(input[k]);
      if (!Number.isInteger(n) || n < 0 || n > 365) throw new InputError(`${label} needs a whole number of days from 0 to 365.`);
      c[k] = n;
    }
    if (input.paymentInstructions !== undefined) c.paymentInstructions = text(input.paymentInstructions, 1000);
    if (input.stripeKey !== undefined) {
      const k = String(input.stripeKey ?? '').trim();
      if (k && !/^(sk|rk)_(test|live)_[A-Za-z0-9]{10,200}$/.test(k)) throw new InputError('Paste a Stripe secret or restricted key. It starts with sk_ or rk_.');
      c.stripeKey = k;
    }
    for (const [k, label] of [['nextInvoice', 'The next invoice number'], ['nextProposal', 'The next proposal number']]) {
      if (input[k] === undefined) continue;
      const n = Number(input[k]);
      if (!Number.isInteger(n) || n < 1 || n > 99999999) throw new InputError(`${label} needs to be a whole number.`);
      c[k] = n;
    }
    this.saveConfig();
  }

  /* ----- clients ----- */
  applyClient(c, input) {
    if (input.name !== undefined) { c.name = line(input.name, 120); if (!c.name) throw new InputError('Give the client a name.'); }
    if (input.contact !== undefined) c.contact = line(input.contact, 120);
    if (input.email !== undefined) c.email = email(input.email);
    if (input.address !== undefined) c.address = text(input.address, 300);
    if (input.notes !== undefined) c.notes = text(input.notes, 4000);
  }
  addClient(input = {}) {
    if (this.clients.length >= 5000) throw new InputError('Selfmade holds up to 5,000 clients.');
    const c = { id: newId(), name: '', contact: '', email: '', address: '', notes: '', portalToken: newToken(), createdAt: this.iso() };
    this.applyClient(c, { name: input.name ?? '', ...input });
    this.clients.push(c);
    this.save();
    return c;
  }
  updateClient(id, input = {}) {
    const c = this.find('clients', id, 'client');
    const before = { ...c };
    try { this.applyClient(c, input); } catch (e) { Object.assign(c, before); throw e; }
    this.save();
    return c;
  }
  deleteClient(id) {
    const c = this.find('clients', id, 'client');
    if (this.invoices.some((i) => i.clientId === id && i.status !== 'draft')) throw new InputError(`${c.name} has sent invoices, which you need to keep. You can leave them as they are.`);
    for (const p of this.projects.filter((x) => x.clientId === id)) this.deleteProject(p.id, false);
    this.proposals = this.proposals.filter((x) => x.clientId !== id);
    this.invoices = this.invoices.filter((x) => x.clientId !== id);
    this.clients = this.clients.filter((x) => x !== c);
    this.save();
  }
  newPortalLink(id) { const c = this.find('clients', id, 'client'); c.portalToken = newToken(); this.save(); return c; }
  clientByToken(token) { return this.clients.find((c) => c.portalToken === token) ?? null; }

  /* ----- proposals ----- */
  applyProposal(p, input) {
    if (input.clientId !== undefined) this.find('clients', input.clientId, 'client');
    if (input.clientId !== undefined) p.clientId = input.clientId;
    if (input.title !== undefined) p.title = line(input.title, 160);
    if (input.intro !== undefined) p.intro = text(input.intro, 6000);
    if (input.terms !== undefined) p.terms = text(input.terms, 6000);
    const v = dateOr(input.validUntil, 'Valid until');
    if (v !== undefined) p.validUntil = v;
    if (input.items !== undefined) {
      if (!Array.isArray(input.items) || input.items.length > 50) throw new InputError('A proposal can have up to 50 parts.');
      p.items = input.items.map((it) => ({ title: line(it?.title, 160), desc: text(it?.desc, 2000), price: money(it?.price ?? 0, 'Each part\'s price') })).filter((it) => it.title || it.price);
    }
    if (input.taxRate !== undefined) p.taxRate = rate(input.taxRate);
  }
  addProposal(input = {}, today) {
    if (!input.clientId) throw new InputError('Choose the client first.');
    const c = this.config;
    let n = c.nextProposal;
    while (this.proposals.some((x) => x.number === String(n))) n++;
    const p = { id: newId(), number: String(n), clientId: '', title: '', intro: '', items: [], terms: '', taxRate: c.taxRate, taxLabel: c.taxLabel, validUntil: addDays(today, c.proposalDays), status: 'draft', sentAt: null, acceptedAt: null, acceptedBy: null, declinedAt: null, projectId: null, createdAt: this.iso() };
    this.applyProposal(p, input);
    c.nextProposal = n + 1;
    this.saveConfig();
    this.proposals.push(p);
    this.save();
    return p;
  }
  updateProposal(id, input = {}) {
    const p = this.find('proposals', id, 'proposal');
    if (p.status === 'accepted') throw new InputError('This proposal was accepted, so it can\'t be changed. Change the project instead.');
    const before = JSON.parse(JSON.stringify(p));
    try { this.applyProposal(p, input); } catch (e) { Object.assign(p, before); throw e; }
    this.save();
    return p;
  }
  deleteProposal(id) {
    const p = this.find('proposals', id, 'proposal');
    if (p.status !== 'draft') throw new InputError('Only drafts can be deleted. A sent proposal stays in the client\'s history.');
    this.proposals = this.proposals.filter((x) => x !== p);
    this.save();
  }
  sendProposal(id) {
    const p = this.find('proposals', id, 'proposal');
    if (!p.title) throw new InputError('Give the proposal a title first.');
    if (!p.items.length) throw new InputError('Add at least one part, with what it costs.');
    if (p.status === 'accepted') throw new InputError('This proposal was already accepted.');
    p.status = 'sent';
    p.sentAt = p.sentAt ?? this.iso();
    p.declinedAt = null;
    this.save();
    return p;
  }
  proposalTotal(p) { return totals({ lines: p.items.map((it) => ({ qty: 1, price: it.price })), taxRate: p.taxRate }); }

  /** The client accepts, or you mark it accepted: it becomes a project with a task for each part. */
  acceptProposal(id, by, today) {
    const p = this.find('proposals', id, 'proposal');
    if (p.status === 'accepted') return this.find('projects', p.projectId, 'project');
    if (p.status !== 'sent') throw new InputError('Send the proposal first.');
    if (p.validUntil && p.validUntil < today && by !== 'you') throw new InputError('This proposal has expired. Ask for a new one.');
    p.status = 'accepted';
    p.acceptedAt = this.iso();
    p.acceptedBy = line(by, 120) || 'the client';
    const proj = this.addProject({ clientId: p.clientId, name: p.title, proposalId: p.id, tasks: p.items.map((it) => ({ title: it.title, shared: true })) }, false);
    p.projectId = proj.id;
    this.save();
    return proj;
  }
  declineProposal(id) {
    const p = this.find('proposals', id, 'proposal');
    if (p.status !== 'sent') throw new InputError('Only a sent proposal can be declined.');
    p.status = 'declined';
    p.declinedAt = this.iso();
    this.save();
    return p;
  }

  /* ----- projects, tasks, time, files ----- */
  addProject(input = {}, save = true) {
    if (!input.clientId) throw new InputError('Choose the client first.');
    this.find('clients', input.clientId, 'client');
    const name = line(input.name, 160);
    if (!name) throw new InputError('Give the project a name.');
    const p = { id: newId(), clientId: input.clientId, name, status: 'active', proposalId: input.proposalId ?? null, hourlyRate: input.hourlyRate !== undefined ? money(input.hourlyRate, 'The hourly rate') : this.config.hourlyRate, due: dateOr(input.due, 'The due date') ?? null, tasks: [], time: [], files: [], notes: '', createdAt: this.iso() };
    for (const t of input.tasks ?? []) this.addTask(p, t, false);
    this.projects.push(p);
    if (save) this.save();
    return p;
  }
  updateProject(id, input = {}) {
    const p = this.find('projects', id, 'project');
    if (input.name !== undefined) { const n = line(input.name, 160); if (!n) throw new InputError('Give the project a name.'); p.name = n; }
    if (input.status !== undefined) { if (!['active', 'paused', 'done'].includes(input.status)) throw new InputError('A project is active, paused or done.'); p.status = input.status; }
    if (input.hourlyRate !== undefined) p.hourlyRate = money(input.hourlyRate, 'The hourly rate');
    const d = dateOr(input.due, 'The due date');
    if (d !== undefined) p.due = d;
    if (input.notes !== undefined) p.notes = text(input.notes, 6000);
    this.save();
    return p;
  }
  deleteProject(id, save = true) {
    const p = this.find('projects', id, 'project');
    if (p.time.some((t) => t.invoiceId && this.invoices.some((i) => i.id === t.invoiceId && i.status !== 'draft'))) throw new InputError('This project has invoiced time. Mark it done instead.');
    for (const f of p.files) fs.rmSync(path.join(this.filesDir, f.id), { force: true });
    this.projects = this.projects.filter((x) => x !== p);
    for (const pr of this.proposals) if (pr.projectId === id) pr.projectId = null;
    if (save) this.save();
  }
  addTask(projOrId, input = {}, save = true) {
    const p = typeof projOrId === 'string' ? this.find('projects', projOrId, 'project') : projOrId;
    if (p.tasks.length >= 500) throw new InputError('A project can have up to 500 tasks.');
    const t = { id: newId(), title: line(input.title, 200), status: 'todo', due: null, shared: input.shared !== false };
    if (!t.title) throw new InputError('Give the task a name.');
    this.applyTask(t, { ...input, title: undefined });
    p.tasks.push(t);
    if (save) this.save();
    return t;
  }
  applyTask(t, input) {
    if (input.title !== undefined) { t.title = line(input.title, 200); if (!t.title) throw new InputError('Give the task a name.'); }
    if (input.status !== undefined) { if (!TASK_STATES.includes(input.status)) throw new InputError('A task is to do, doing or done.'); t.status = input.status; }
    const d = dateOr(input.due, 'The task\'s due date');
    if (d !== undefined) t.due = d;
    if (input.shared !== undefined) t.shared = Boolean(input.shared);
  }
  updateTask(pid, tid, input = {}) {
    const p = this.find('projects', pid, 'project');
    const t = p.tasks.find((x) => x.id === tid);
    if (!t) throw new InputError('That task isn\'t here any more.');
    const before = { ...t };
    try { this.applyTask(t, input); } catch (e) { Object.assign(t, before); throw e; }
    if (input.move !== undefined) {
      const i = p.tasks.indexOf(t);
      const j = Math.max(0, Math.min(p.tasks.length - 1, i + (input.move < 0 ? -1 : 1)));
      p.tasks.splice(i, 1);
      p.tasks.splice(j, 0, t);
    }
    this.save();
    return t;
  }
  deleteTask(pid, tid) { const p = this.find('projects', pid, 'project'); p.tasks = p.tasks.filter((x) => x.id !== tid); this.save(); }

  addTime(pid, input = {}, today) {
    const p = this.find('projects', pid, 'project');
    if (p.time.length >= 5000) throw new InputError('A project can have up to 5,000 time entries.');
    const hours = parseQty(input.hours);
    if (hours === null || hours <= 0 || hours > 24) throw new InputError('Enter the hours, from 0.1 to 24.');
    const e = { id: newId(), date: dateOr(input.date, 'The date') ?? today, hours, note: line(input.note, 300), rate: input.rate !== undefined ? money(input.rate, 'The rate') : p.hourlyRate, invoiceId: null };
    p.time.push(e);
    this.save();
    return e;
  }
  deleteTime(pid, eid) {
    const p = this.find('projects', pid, 'project');
    const e = p.time.find((x) => x.id === eid);
    if (e?.invoiceId && this.invoices.some((i) => i.id === e.invoiceId && i.status !== 'draft')) throw new InputError('That time is on a sent invoice, so it stays.');
    p.time = p.time.filter((x) => x.id !== eid);
    this.save();
  }

  addFile(pid, { name, data, shared }) {
    const p = this.find('projects', pid, 'project');
    const clean = line(path.basename(String(name ?? '')), 140).replace(/[\\/:*?"<>|]/g, '_') || 'file';
    const ext = path.extname(clean).toLowerCase();
    if (!FILE_TYPES[ext]) throw new InputError('Selfmade takes documents, images, design files, ZIPs, audio and video. That kind of file isn\'t one of them.');
    if (!data?.length) throw new InputError('That file is empty.');
    if (data.length > MAX_FILE) throw new InputError('Files can be up to 100 MB.');
    if (p.files.length >= 300) throw new InputError('A project can have up to 300 files.');
    const f = { id: newId() + newId(), name: clean, size: data.length, type: FILE_TYPES[ext], shared: Boolean(shared), addedAt: this.iso() };
    fs.writeFileSync(path.join(this.filesDir, f.id), data, { mode: 0o600 });
    p.files.push(f);
    this.save();
    return f;
  }
  file(fid) {
    for (const p of this.projects) {
      const f = p.files.find((x) => x.id === fid);
      if (f) return { project: p, file: f, path: path.join(this.filesDir, f.id) };
    }
    throw new InputError('That file isn\'t here any more.');
  }
  updateFile(fid, input = {}) { const { file } = this.file(fid); if (input.shared !== undefined) file.shared = Boolean(input.shared); this.save(); return file; }
  deleteFile(fid) {
    const { project, file, path: p } = this.file(fid);
    fs.rmSync(p, { force: true });
    project.files = project.files.filter((x) => x !== file);
    this.save();
  }

  /* ----- invoices ----- */
  applyInvoice(d, input) {
    for (const k of ['issueDate', 'dueDate']) { const v = dateOr(input[k], 'The date'); if (v !== undefined) d[k] = v; }
    if (input.title !== undefined) d.title = line(input.title, 160);
    if (input.lines !== undefined) {
      if (!Array.isArray(input.lines) || input.lines.length > 200) throw new InputError('An invoice can have up to 200 lines.');
      d.lines = input.lines.map((l) => {
        const qty = parseQty(l?.qty);
        if (qty === null) throw new InputError('Each line needs a quantity, such as 1 or 2.5.');
        return { desc: text(l?.desc, 500), qty, unit: line(l?.unit, 12), price: money(l?.price, 'Each line\'s price'), taxable: l?.taxable !== false, timeIds: Array.isArray(l?.timeIds) ? l.timeIds.filter((x) => typeof x === 'string').slice(0, 5000) : undefined };
      }).filter((l) => l.desc || l.price);
    }
    if (input.discount !== undefined) d.discount = money(input.discount, 'The discount');
    if (input.taxRate !== undefined) d.taxRate = rate(input.taxRate);
    if (input.notes !== undefined) d.notes = text(input.notes, 2000);
  }
  addInvoice(input = {}, today) {
    if (!input.clientId) throw new InputError('Choose the client first.');
    this.find('clients', input.clientId, 'client');
    if (input.projectId) { const pr = this.find('projects', input.projectId, 'project'); if (pr.clientId !== input.clientId) throw new InputError('That project is for another client.'); }
    const c = this.config;
    let n = c.nextInvoice;
    while (this.invoices.some((x) => x.number === String(n))) n++;
    const d = { id: newId(), number: String(n), clientId: input.clientId, projectId: input.projectId || null, title: '', issueDate: today, dueDate: addDays(today, c.termsDays), lines: [], discount: 0, taxRate: c.taxRate, taxLabel: c.taxLabel, notes: '', status: 'draft', payments: [], sentAt: null, paidAt: null, voidedAt: null, createdAt: this.iso() };
    this.applyInvoice(d, input);
    c.nextInvoice = n + 1;
    this.saveConfig();
    this.invoices.push(d);
    this.linkTime(d);
    this.save();
    return d;
  }
  /** An invoice for a project: its accepted proposal's parts, or the hours not invoiced yet. */
  invoiceForProject(pid, { from = 'time' } = {}, today) {
    const p = this.find('projects', pid, 'project');
    let lines;
    if (from === 'proposal') {
      const pr = p.proposalId && this.proposals.find((x) => x.id === p.proposalId);
      if (!pr) throw new InputError('This project has no accepted proposal.');
      lines = pr.items.map((it) => ({ desc: it.title, qty: 1, unit: '', price: it.price, taxable: true }));
    } else {
      const open = p.time.filter((t) => !t.invoiceId && t.rate > 0);
      if (!open.length && p.time.some((t) => !t.invoiceId)) throw new InputError('This project\'s hours have no hourly rate, so there\'s nothing to charge. Set an hourly rate on the project, or in Settings, before you log time you want to invoice.');
      if (!open.length) throw new InputError('There\'s no time on this project that hasn\'t been invoiced.');
      const byRate = new Map();
      for (const t of open) { const g = byRate.get(t.rate) ?? { hours: 0, ids: [] }; g.hours += t.hours; g.ids.push(t.id); byRate.set(t.rate, g); }
      lines = [...byRate.entries()].map(([r, g]) => ({ desc: `${p.name}: time`, qty: Math.round(g.hours * 1000) / 1000, unit: 'h', price: r, taxable: true, timeIds: g.ids }));
    }
    return this.addInvoice({ clientId: p.clientId, projectId: p.id, title: p.name, lines }, today);
  }
  linkTime(d) {
    const ids = new Set(d.lines.flatMap((l) => l.timeIds ?? []));
    for (const p of this.projects) for (const t of p.time) {
      if (ids.has(t.id) && !t.invoiceId) t.invoiceId = d.id;
      else if (t.invoiceId === d.id && !ids.has(t.id)) t.invoiceId = null;
    }
  }
  updateInvoice(id, input = {}) {
    const d = this.find('invoices', id, 'invoice');
    if (['paid', 'void'].includes(d.status)) throw new InputError(`Invoice ${d.number} is ${d.status}, so it can't be changed.`);
    const before = JSON.parse(JSON.stringify(d));
    try { this.applyInvoice(d, input); } catch (e) { Object.assign(d, before); throw e; }
    this.linkTime(d);
    this.save();
    return d;
  }
  deleteInvoice(id) {
    const d = this.find('invoices', id, 'invoice');
    if (d.status !== 'draft') throw new InputError('Only drafts can be deleted. Void a sent invoice instead, so your numbers stay in order.');
    this.invoices = this.invoices.filter((x) => x !== d);
    for (const p of this.projects) for (const t of p.time) if (t.invoiceId === id) t.invoiceId = null;
    this.save();
  }
  sendInvoice(id) {
    const d = this.find('invoices', id, 'invoice');
    if (!d.lines.length) throw new InputError('Add at least one line first.');
    if (d.status === 'draft') { d.status = 'sent'; d.sentAt = this.iso(); }
    this.save();
    return d;
  }
  addPayment(id, { amount, method = 'other', date, ref = '' }, today) {
    const d = this.find('invoices', id, 'invoice');
    if (d.status === 'void') throw new InputError('This invoice was voided.');
    if (d.status === 'draft') throw new InputError('Send the invoice first.');
    const t = totals(d);
    const amt = amount === undefined ? t.due : money(amount, 'The payment');
    if (amt <= 0) throw new InputError(t.due <= 0 ? 'This invoice is already paid.' : 'The payment needs to be more than 0.');
    if (amt > t.due) throw new InputError('That\'s more than what\'s still owed.');
    if (!['card', 'bank', 'cash', 'check', 'other'].includes(method)) throw new InputError('Choose how it was paid.');
    const dt = dateOr(date, 'The date') ?? today;
    if (ref && d.payments.some((p) => p.ref === ref)) return d;
    d.payments.push({ id: newId(), amount: amt, method, date: dt, ref: line(ref, 120), at: this.iso() });
    if (totals(d).due <= 0) { d.status = 'paid'; d.paidAt = this.iso(); }
    this.save();
    return d;
  }
  removePayment(id, pid) {
    const d = this.find('invoices', id, 'invoice');
    d.payments = d.payments.filter((p) => p.id !== pid);
    if (d.status === 'paid' && totals(d).due > 0) { d.status = 'sent'; d.paidAt = null; }
    this.save();
    return d;
  }
  voidInvoice(id) {
    const d = this.find('invoices', id, 'invoice');
    if (d.payments.length) throw new InputError('This invoice has payments. Remove them first if they were a mistake.');
    if (d.status === 'draft') throw new InputError('This is still a draft: delete it instead.');
    d.status = 'void';
    d.voidedAt = this.iso();
    for (const p of this.projects) for (const t of p.time) if (t.invoiceId === id) t.invoiceId = null;
    this.save();
    return d;
  }
}
