// The client portal: one page per client, under your name, with their proposals, the project
// tasks and files you share, and their invoices. Plain HTML with no scripts.
import { totals, formatMoney, lineTotal, overdueDays } from './money.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const br = (s) => esc(s).replace(/\n/g, '<br>');
function niceDate(iso, locale) {
  if (!iso) return '';
  try { return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`)); } catch { return iso.slice(0, 10); }
}
const size = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Black or white text, whichever reads better on the accent colour. */
export function onAccent(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  const lum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return (lum + 0.05) / 0.05 > 1.05 / (lum + 0.05) ? '#160F29' : '#FFFFFF';
}

function shell(title, config, body) {
  const accent = config.accent;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(title)}</title>
<link rel="stylesheet" href="/shared/portal.css">
<link rel="stylesheet" href="/portal-theme.css?c=${accent.slice(1)}">
</head>
<body>${body}</body>
</html>`;
}

export function portalPage(client, { proposals, projects, invoices }, config, { today, canPay, message, totalOf } = {}) {
  const loc = config.locale;
  const m = (v) => formatMoney(v, config.currency, loc);
  const s = config.studio;
  const base = `/p/${esc(client.portalToken)}`;
  const studio = s.name || 'Your studio';

  const props = proposals.map((p) => {
    const t = totalOf(p);
    const badge = p.status === 'accepted' ? '<span class="badge ok">Accepted</span>' : p.status === 'declined' ? '<span class="badge">Declined</span>' : p.validUntil && p.validUntil < today ? '<span class="badge">Expired</span>' : '<span class="badge need">Waiting for you</span>';
    const items = p.items.map((it) => `<tr><td><b>${esc(it.title)}</b>${it.desc ? `<br><span class="mute">${br(it.desc)}</span>` : ''}</td><td class="n">${m(it.price)}</td></tr>`).join('');
    const tax = p.taxRate ? `<tr><td>${esc(p.taxLabel || 'Tax')} ${esc(String(p.taxRate))}%</td><td class="n">${m(t.tax)}</td></tr>` : '';
    const canAccept = p.status === 'sent' && !(p.validUntil && p.validUntil < today);
    const accept = canAccept ? `<form method="post" action="${base}/accept/${esc(p.id)}" class="act"><label>Your name <input name="name" maxlength="120" required autocomplete="name"></label><button class="btn primary" type="submit">Accept proposal</button></form><form method="post" action="${base}/decline/${esc(p.id)}" class="act"><button class="btn" type="submit">Decline</button></form>` : p.status === 'accepted' ? `<p class="mute">Accepted by ${esc(p.acceptedBy)} on ${esc(niceDate(p.acceptedAt, loc))}.</p>` : '';
    return `<article class="card" id="proposal-${esc(p.id)}"><header><h3>${esc(p.title)}</h3>${badge}</header>
${p.intro ? `<p>${br(p.intro)}</p>` : ''}
<table><tbody>${items}${tax}<tr class="grand"><td>Total</td><td class="n">${m(t.total)}</td></tr></tbody></table>
${p.terms ? `<details><summary>Terms</summary><p>${br(p.terms)}</p></details>` : ''}
${p.validUntil && p.status === 'sent' ? `<p class="mute">Valid until ${esc(niceDate(p.validUntil, loc))}.</p>` : ''}
${accept}</article>`;
  }).join('');

  const projs = projects.map((p) => {
    const shared = p.tasks.filter((t) => t.shared);
    const done = shared.filter((t) => t.status === 'done').length;
    const pct = shared.length ? Math.round((done / shared.length) * 100) : 0;
    const next = shared.filter((t) => t.status !== 'done').slice(0, 8).map((t) => `<li class="${t.status}"><span>${esc(t.title)}</span>${t.due ? `<span class="mute">${esc(niceDate(t.due, loc))}</span>` : ''}${t.status === 'doing' ? '<span class="badge need">In progress</span>' : ''}</li>`).join('');
    const files = p.files.filter((f) => f.shared).map((f) => `<li><a href="${base}/files/${esc(f.id)}">${esc(f.name)}</a><span class="mute">${size(f.size)} · ${esc(niceDate(f.addedAt, loc))}</span></li>`).join('');
    return `<article class="card"><header><h3>${esc(p.name)}</h3><span class="badge ${p.status === 'done' ? 'ok' : ''}">${p.status === 'done' ? 'Done' : p.status === 'paused' ? 'Paused' : 'In progress'}</span></header>
${shared.length ? `<p>${done} of ${shared.length} tasks done</p><div class="bar" role="img" aria-label="${pct}% done"><span class="w${Math.round(pct / 5) * 5}"></span></div>` : ''}
${next ? `<h4>Coming up</h4><ul class="tasks">${next}</ul>` : ''}
${files ? `<h4>Files</h4><ul class="files">${files}</ul>` : ''}</article>`;
  }).join('');

  const invs = invoices.map((d) => {
    const t = totals(d);
    const late = d.status === 'sent' && overdueDays({ ...d, kind: 'invoice' }, today);
    const badge = d.status === 'paid' ? '<span class="badge ok">Paid</span>' : d.status === 'void' ? '<span class="badge">Cancelled</span>' : late ? `<span class="badge late">Overdue</span>` : '<span class="badge need">To pay</span>';
    const rows = d.lines.map((l) => `<tr><td>${br(l.desc)}${l.qty !== 1 || l.unit ? `<br><span class="mute">${esc(String(l.qty))}${l.unit ? ` ${esc(l.unit)}` : ''} × ${m(l.price)}</span>` : ''}</td><td class="n">${m(lineTotal(l))}</td></tr>`).join('');
    const extra = `${t.discount ? `<tr><td>Discount</td><td class="n">-${m(t.discount)}</td></tr>` : ''}${d.taxRate ? `<tr><td>${esc(d.taxLabel || 'Tax')} ${esc(String(d.taxRate))}%</td><td class="n">${m(t.tax)}</td></tr>` : ''}`;
    const paid = t.paid && d.status !== 'void' ? `<tr><td>Paid</td><td class="n">-${m(t.paid)}</td></tr><tr class="grand"><td>Still to pay</td><td class="n">${m(t.due)}</td></tr>` : '';
    const pay = d.status === 'sent' && t.due > 0
      ? `${canPay ? `<form method="post" action="${base}/pay/${esc(d.id)}" class="act"><button class="btn primary" type="submit">Pay ${m(t.due)} by card</button></form>` : ''}${config.paymentInstructions ? `<div class="howto"><h4>${canPay ? 'Or pay by bank transfer' : 'How to pay'}</h4><p>${br(config.paymentInstructions)}</p><p>Please use <b>Invoice ${esc(d.number)}</b> as the reference.</p></div>` : ''}`
      : '';
    return `<article class="card" id="invoice-${esc(d.id)}"><header><h3>Invoice ${esc(d.number)}${d.title ? `: ${esc(d.title)}` : ''}</h3>${badge}</header>
<p class="mute">Issued ${esc(niceDate(d.issueDate, loc))}${d.dueDate ? ` · due ${esc(niceDate(d.dueDate, loc))}` : ''}</p>
<table><tbody>${rows}<tr><td>Subtotal</td><td class="n">${m(t.subtotal)}</td></tr>${extra}<tr class="grand"><td>Total</td><td class="n">${m(t.total)}</td></tr>${paid}</tbody></table>
${d.notes ? `<p>${br(d.notes)}</p>` : ''}${pay}</article>`;
  }).join('');

  const nav = [proposals.length && '<a href="#proposals">Proposals</a>', projects.length && '<a href="#projects">Projects</a>', invoices.length && '<a href="#invoices">Invoices</a>'].filter(Boolean).join('');
  const body = `<header class="top"><div class="studio"><span class="mark" aria-hidden="true">${esc(studio.slice(0, 1).toUpperCase())}</span><div><b>${esc(studio)}</b><span class="mute">Client portal for ${esc(client.name)}</span></div></div><nav>${nav}</nav></header>
<main>
${message ? `<p class="note ${esc(message.kind)}" role="status">${esc(message.text)}</p>` : ''}
${proposals.length ? `<section id="proposals"><h2>Proposals</h2>${props}</section>` : ''}
${projects.length ? `<section id="projects"><h2>Projects</h2>${projs}</section>` : ''}
${invoices.length ? `<section id="invoices"><h2>Invoices</h2>${invs}</section>` : ''}
${!proposals.length && !projects.length && !invoices.length ? '<p class="card">Nothing here yet. When there\'s a proposal, project or invoice for you, it will show here.</p>' : ''}
</main>
<footer class="foot"><p>${esc(studio)}${s.email ? ` · <a href="mailto:${esc(s.email)}">${esc(s.email)}</a>` : ''}${s.website ? ` · <a href="${esc(s.website)}" rel="noopener">${esc(s.website.replace(/^https?:\/\//, ''))}</a>` : ''}</p>${s.address ? `<p>${br(s.address)}</p>` : ''}${s.taxNumber ? `<p>${esc(s.taxNumber)}</p>` : ''}<p class="mute">Keep this link to yourself: anyone with it can see this page.</p></footer>`;
  return shell(`${studio}: ${client.name}`, config, body);
}

export function notFound() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Not found</title><link rel="stylesheet" href="/shared/portal.css"></head><body><main><p class="card">This link doesn't work. It may have been mistyped or replaced. Ask whoever sent it for a new link.</p></main></body></html>`;
}

export function themeCss(hex) {
  return `:root{--accent:${hex};--on-accent:${onAccent(hex)}}\n`;
}
