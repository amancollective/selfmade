import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server.mjs';

export async function start({ env = {}, now, fetch } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'selfmade-'));
  const clock = { t: now ?? new Date(2027, 2, 10, 15, 0).getTime() };
  const server = createServer({ env, dataDir, log: () => {}, now: () => clock.t, fetch });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  async function api(method, url, body, headers = {}) {
    const res = await globalThis.fetch(base + url, {
      method, redirect: 'manual',
      headers: { 'X-Selfmade': '1', ...(body !== undefined ? { 'Content-Type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data, headers: res.headers };
  }
  /** What a customer does: no cookie, no app header. */
  async function visit(method, url, form) {
    const res = await globalThis.fetch(base + url, { method, redirect: 'manual', headers: form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}, body: form ? new URLSearchParams(form).toString() : undefined });
    return { status: res.status, text: await res.text(), headers: res.headers };
  }
  const close = () => new Promise((r) => { server.close(r); server.closeAllConnections(); fs.rmSync(dataDir, { recursive: true, force: true }); });
  return { server, base, api, visit, clock, dataDir, close };
}

/** A pretend Stripe that makes Checkout sessions and says whether they were paid. */
export function fakeStripe() {
  const sessions = new Map();
  const calls = [];
  let n = 0;
  const fetch = async (url, opts) => {
    const u = new URL(url);
    calls.push({ method: opts.method, path: u.pathname, auth: opts.headers.Authorization, body: opts.body ? Object.fromEntries(new URLSearchParams(opts.body)) : null });
    const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
    if (opts.headers.Authorization !== 'Bearer sk_test_1234567890abcdef') return reply(401, { error: { message: 'Invalid API Key provided' } });
    if (opts.method === 'POST' && u.pathname === '/v1/checkout/sessions') {
      const b = Object.fromEntries(new URLSearchParams(opts.body));
      const id = `cs_test_${String(++n).padStart(12, 'a')}`;
      sessions.set(id, { id, payment_status: 'unpaid', amount_total: Number(b['line_items[0][price_data][unit_amount]']), currency: b['line_items[0][price_data][currency]'], metadata: { selfmade_invoice: b['metadata[selfmade_invoice]'] }, client_reference_id: b.client_reference_id });
      return reply(200, { id, url: `https://checkout.stripe.com/c/pay/${id}` });
    }
    const m = u.pathname.match(/^\/v1\/checkout\/sessions\/(.+)$/);
    if (opts.method === 'GET' && m) { const s = sessions.get(decodeURIComponent(m[1])); return s ? reply(200, s) : reply(404, { error: { message: 'No such checkout session' } }); }
    return reply(404, { error: { message: 'Unknown' } });
  };
  return { fetch, sessions, calls, pay: (id) => { sessions.get(id).payment_status = 'paid'; } };
}
