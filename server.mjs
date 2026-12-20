// Runs Selfmade.
//   /app/          the app: clients, proposals, projects, invoices, reports and settings
//   /p/<link>      a client's portal
// Settings:
//   PORT, HOST             where to listen (default 127.0.0.1:8080; set HOST=0.0.0.0 on a server)
//   SELFMADE_PASSWORD      your password (needed when not on your own computer)
//   SELFMADE_PUBLIC_URL    the address clients use, such as https://studio.example.com
//                          (used in portal links and card payments; default: the address in the browser)
//   SELFMADE_STRIPE_KEY    your Stripe secret key (or enter it in Settings)
//   SELFMADE_DATA_DIR      where everything is kept (default ./data)
//   SELFMADE_TRUST_PROXY   set to 1 behind a proxy such as Render's
//   SELFMADE_SECRET        signs sign-in cookies (made and kept in the data folder if not set)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Store, InputError, MAX_FILE } from './src/store.js';
import { totals } from './src/money.js';
import { portalPage, notFound, themeCss } from './src/portal.js';
import { appState, handle } from './src/api.js';
import { createCheckout, getCheckout, StripeError } from './src/stripe.js';
import { sameText, loadSecret, sessions, readCookie, sessionCookie, limiter, COOKIE } from './src/auth.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.join(here, 'site');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json; charset=utf-8' };
const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const PAGE_CSP = "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self' https://checkout.stripe.com; frame-ancestors 'none'";
const LOOPBACK = (ip) => ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
const ID = '([a-f0-9]{12})';

export function staticFile(urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath); } catch { return null; }
  if (rel.endsWith('/')) rel += 'index.html';
  const parts = rel.split('/').filter(Boolean);
  if (!parts.length || !['app', 'shared', 'fonts', 'logo.svg', 'logo-on-light.svg', 'favicon.svg', 'index.html', 'docs.css', 'example.png'].includes(parts[0])) return null;
  if (parts.some((p) => p === '..' || p.startsWith('.'))) return null;
  const file = path.join(SITE, ...parts);
  return file.startsWith(SITE + path.sep) ? file : null;
}

export function createServer({ env = process.env, dataDir, log = console.log, now = () => Date.now(), fetch: doFetch = fetch } = {}) {
  const dir = dataDir ?? env.SELFMADE_DATA_DIR ?? path.join(here, 'data');
  const store = new Store(dir, { now });
  const password = env.SELFMADE_PASSWORD || '';
  const trustProxy = env.SELFMADE_TRUST_PROXY === '1';
  const auth = sessions(loadSecret(env, dir), { now });
  const version = crypto.createHash('sha256').update(password).digest('hex').slice(0, 12);
  const loginLimit = limiter({ max: 10, windowMs: 15 * 60e3, now });
  const portalLimit = limiter({ max: 60, windowMs: 10 * 60e3, now });
  const stripeKey = () => env.SELFMADE_STRIPE_KEY || store.config.stripeKey || '';
  const stripe = () => ({ key: stripeKey(), apiBase: env.SELFMADE_STRIPE_BASE || undefined, fetch: doFetch });
  const today = () => { const d = new Date(now()); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  const send = (res, status, data, extra = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
    res.end(JSON.stringify(data));
  };
  const html = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': PAGE_CSP, 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' });
    res.end(body);
  };
  const redirect = (res, to, status = 302) => { res.writeHead(status, { Location: to, 'Cache-Control': 'no-store' }); res.end(); };
  const remoteOf = (req) => (trustProxy ? String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress : req.socket.remoteAddress);
  const signedIn = (req) => {
    const s = auth.read(readCookie(req.headers.cookie, COOKIE));
    if (s?.who === 'owner' && password && s.version === version) return true;
    return !password && LOOPBACK(remoteOf(req)) && !(req.headers['x-forwarded-for'] && !trustProxy);
  };
  const publicUrl = (req) => {
    if (env.SELFMADE_PUBLIC_URL) return env.SELFMADE_PUBLIC_URL.replace(/\/+$/, '');
    const proto = trustProxy && req.headers['x-forwarded-proto'] ? String(req.headers['x-forwarded-proto']).split(',')[0].trim() : req.socket.encrypted ? 'https' : 'http';
    return `${proto}://${req.headers.host}`;
  };
  async function readBody(req, max = 500000) {
    const chunks = [];
    let total = 0;
    for await (const c of req) { total += c.length; if (total > max) throw new InputError(max > 1e6 ? 'Files can be up to 100 MB.' : 'That\'s too big.'); chunks.push(c); }
    return Buffer.concat(chunks);
  }
  async function readJson(req) {
    const b = await readBody(req);
    try { return JSON.parse(b.toString('utf8') || '{}'); } catch { throw new InputError("The request isn't valid JSON."); }
  }

  const state = (req) => appState(store, today(), { stripeKey: stripeKey(), stripeFromServer: Boolean(env.SELFMADE_STRIPE_KEY), publicUrl: publicUrl(req), passwordSet: Boolean(password) });

  // ----- the client portal -----
  const forClient = (client) => ({
    proposals: store.proposals.filter((p) => p.clientId === client.id && p.status !== 'draft').sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    projects: store.projects.filter((p) => p.clientId === client.id),
    invoices: store.invoices.filter((d) => d.clientId === client.id && d.status !== 'draft').sort((a, b) => b.issueDate.localeCompare(a.issueDate) || b.number.localeCompare(a.number, undefined, { numeric: true })),
  });
  const showPortal = (res, client, message, status = 200) => html(res, status, portalPage(client, forClient(client), store.config, { today: today(), canPay: Boolean(stripeKey()), message, totalOf: (p) => store.proposalTotal(p) }));

  async function portal(req, res, url, token, rest) {
    const client = store.clientByToken(token);
    if (!client) return html(res, 404, notFound());
    const back = `/p/${client.portalToken}`;
    let m;
    if (req.method === 'GET' && (m = rest.match(/^\/files\/([a-f0-9]{24})$/))) {
      let found;
      try { found = store.file(m[1]); } catch { return html(res, 404, notFound()); }
      if (!found.file.shared || found.project.clientId !== client.id) return html(res, 404, notFound());
      res.writeHead(200, { 'Content-Type': found.file.type, 'Content-Length': found.file.size, 'Content-Disposition': `attachment; filename="${found.file.name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(found.file.name)}`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'" });
      return fs.createReadStream(found.path).pipe(res);
    }
    if (req.method === 'GET' && !rest) {
      let message = null;
      const paid = url.searchParams.get('paid');
      const invId = url.searchParams.get('invoice');
      if (paid && invId) {
        const d = store.invoices.find((x) => x.id === invId && x.clientId === client.id);
        if (d) {
          try {
            const s = await getCheckout(stripe(), paid);
            if (!s.paid) message = { kind: 'info', text: 'The card payment didn\'t go through. You can try again.' };
            else if (s.invoiceId !== d.id || s.currency !== store.config.currency) message = { kind: 'bad', text: 'That payment is for something else.' };
            else {
              const due = totals(d).due;
              if (due > 0 && !d.payments.some((p) => p.ref === s.id)) store.addPayment(d.id, { amount: Math.min(s.amount, due), method: 'card', ref: s.id }, today());
              message = { kind: 'ok', text: `Thank you. Your payment for invoice ${d.number} was received.` };
            }
          } catch (e) {
            message = { kind: 'bad', text: e instanceof StripeError ? e.message : 'Something went wrong checking the payment.' };
            if (!(e instanceof StripeError)) log(e);
          }
        }
      }
      if (url.searchParams.get('accepted')) message = { kind: 'ok', text: 'Thank you. The proposal is accepted, and the project is set up.' };
      if (url.searchParams.get('declined')) message = { kind: 'info', text: 'The proposal is declined. Thanks for letting us know.' };
      if (!signedIn(req)) { client.lastSeen = store.iso(); store.save(); }
      return showPortal(res, client, message);
    }
    if (req.method !== 'POST') { res.writeHead(405, { Allow: 'GET, POST' }); return res.end(); }
    if (!portalLimit.take(remoteOf(req))) return showPortal(res, client, { kind: 'bad', text: 'Too many tries. Wait a few minutes.' }, 429);
    const form = new URLSearchParams((await readBody(req, 5000)).toString('utf8'));
    if ((m = rest.match(new RegExp(`^/(accept|decline)/${ID}$`)))) {
      const p = store.proposals.find((x) => x.id === m[2] && x.clientId === client.id && x.status === 'sent');
      if (!p) return redirect(res, back, 303);
      try {
        if (m[1] === 'accept') {
          const name = String(form.get('name') ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
          if (!name) return showPortal(res, client, { kind: 'bad', text: 'Type your name to accept the proposal.' }, 400);
          store.acceptProposal(p.id, name, today());
          return redirect(res, `${back}?accepted=1#projects`, 303);
        }
        store.declineProposal(p.id);
        return redirect(res, `${back}?declined=1`, 303);
      } catch (e) {
        if (e instanceof InputError) return showPortal(res, client, { kind: 'bad', text: e.message }, 400);
        throw e;
      }
    }
    if ((m = rest.match(new RegExp(`^/pay/${ID}$`)))) {
      const d = store.invoices.find((x) => x.id === m[1] && x.clientId === client.id && x.status === 'sent');
      if (!d || !stripeKey()) return redirect(res, back, 303);
      const due = totals(d).due;
      if (due <= 0) return redirect(res, back, 303);
      try {
        const base = publicUrl(req);
        const s = await createCheckout(stripe(), { amount: due, currency: store.config.currency, invoice: d, business: store.config.studio.name, email: client.email, successUrl: `${base}${back}?invoice=${d.id}&paid={CHECKOUT_SESSION_ID}#invoices`, cancelUrl: `${base}${back}#invoices` });
        return redirect(res, s.url, 303);
      } catch (e) {
        if (!(e instanceof StripeError)) log(e);
        return showPortal(res, client, { kind: 'bad', text: 'Card payments aren\'t working right now. Please try again later, or pay by bank transfer.' }, 502);
      }
    }
    return redirect(res, back, 303);
  }

  async function routes(req, res, url) {
    const method = req.method;
    const route = url.pathname.replace(/\/+$/, '');
    let m;
    if ((m = route.match(/^\/p\/([A-Za-z0-9_-]{20,40})(\/.*)?$/))) return portal(req, res, url, m[1], m[2] ?? '');
    if (route === '/portal-theme.css' && method === 'GET') {
      const c = `#${String(url.searchParams.get('c') ?? '').slice(0, 6)}`;
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
      return res.end(themeCss(/^#[0-9a-fA-F]{6}$/.test(c) ? c : store.config.accent));
    }
    if (!route.startsWith('/api/')) return false;

    if (route === '/api/login' && method === 'POST') {
      if (req.headers['x-selfmade'] !== '1') return send(res, 403, { error: 'Sign in from the app.' });
      if (!loginLimit.take(remoteOf(req))) return send(res, 429, { error: 'Too many tries. Wait 15 minutes and try again.' });
      const b = await readJson(req);
      if (!password || !sameText(String(b.password ?? ''), password)) return send(res, 401, { error: password ? 'That password isn\'t right.' : 'Set SELFMADE_PASSWORD to sign in from another computer.' });
      return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(auth.make('owner', version), { secure: trustProxy || req.socket.encrypted, days: 30 }) });
    }
    if (route === '/api/logout' && method === 'POST') return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', {}) });
    if (!signedIn(req)) return send(res, 401, { error: 'Please sign in.', passwordSet: Boolean(password) });
    if (method !== 'GET' && req.headers['x-selfmade'] !== '1') return send(res, 403, { error: 'Changes must come from the app.' });

    if (route === '/api/state' && method === 'GET') return send(res, 200, state(req));
    if ((m = route.match(/^\/api\/projects\/([a-f0-9]{12})\/files$/)) && method === 'POST') {
      store.find('projects', m[1], 'project');
      let name;
      try { name = decodeURIComponent(String(req.headers['x-filename'] ?? '')); } catch { throw new InputError('That file name can\'t be read.'); }
      store.addFile(m[1], { name, data: await readBody(req, MAX_FILE), shared: req.headers['x-shared'] === '1' });
      return send(res, 201, state(req));
    }
    if ((m = route.match(/^\/api\/files\/([a-f0-9]{24})$/)) && method === 'GET') {
      const { file, path: p } = store.file(m[1]);
      res.writeHead(200, { 'Content-Type': file.type, 'Content-Length': file.size, 'Content-Disposition': `attachment; filename="${file.name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(file.name)}`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'" });
      return fs.createReadStream(p).pipe(res);
    }
    const r = handle(store, method, route, method === 'GET' || method === 'DELETE' ? {} : await readJson(req), today());
    if (r) return send(res, r.status, { ...state(req), ...r.data });
    return send(res, 404, { error: 'Not found.' });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname === '/health') return send(res, 200, { ok: true });
      if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/p/') || url.pathname === '/portal-theme.css') { if ((await routes(req, res, url)) !== false) return; }
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }
      if (url.pathname === '/' || url.pathname === '/app') return redirect(res, '/app/');
      const file = staticFile(url.pathname);
      if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not found.'); }
      const headers = { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
      if (file.endsWith('.html')) headers['Content-Security-Policy'] = CSP;
      res.writeHead(200, headers);
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).pipe(res);
    } catch (e) {
      const status = e instanceof InputError || e instanceof StripeError ? 400 : 500;
      if (status === 500) log(e);
      if (res.headersSent) return res.end();
      send(res, status, { error: status === 500 ? 'Something went wrong.' : e.message });
    }
  });
  Object.assign(server, { store, password });
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 8080;
  let server;
  try { server = createServer(); } catch (e) { console.error(e.message); process.exit(1); }
  server.listen(port, process.env.HOST || '127.0.0.1', () => {
    console.log(`Selfmade is running at http://localhost:${port}/app/`);
    if (!server.password) console.log('  No SELFMADE_PASSWORD set, so it only works from this computer, and clients can\'t open their portals.');
  });
  process.on('SIGTERM', () => process.exit(0));
  process.on('SIGINT', () => process.exit(0));
}
