/* Selfmade's app: clients, proposals, projects (tasks, time, files), invoices, reports and settings.
   On GitHub Pages (or with #demo) it runs a demo: the same data code as the server, on a pretend
   disk in this browser tab, with a made-up studio. Nothing is sent anywhere. */
(function () {
  'use strict';
  var E = window.SelfmadeEngine;
  var M = E.money;
  if (location.hash.indexOf('#demo') === 0) { try { sessionStorage.setItem('selfmade-demo', '1'); } catch (e) { /* private mode */ } history.replaceState(null, '', location.pathname + '#/today'); }
  var DEMO = location.hostname.endsWith('github.io') || location.protocol === 'file:' || (function () { try { return sessionStorage.getItem('selfmade-demo') === '1'; } catch (e) { return false; } })();
  var S = null;
  var route = { view: 'today', id: null };
  var filters = { proposals: 'open', projects: 'active', invoices: 'open' };
  var $ = function (id) { return document.getElementById(id); };

  /* ------------------------------------------------------------ small helpers */
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === undefined || v === null || v === false) return;
      if (k === 'text') n.textContent = v;
      else if (k === 'class') n.className = v;
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else if (k === 'value') n.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'selected') n[k] = Boolean(v);
      else n.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) { if (c !== null && c !== undefined && c !== false) n.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c); });
    return n;
  }
  function toast(text) {
    var t = $('toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.hidden = true; }, 3200);
  }
  var cur = function () { return S.settings.currency; };
  var money = function (v) { return M.formatMoney(v, cur(), S.settings.locale); };
  var plain = function (v) { return M.plainAmount(v || 0, cur()); };
  var amount = function (text) { var v = M.parseAmount(text, cur()); return v === null ? 0 : v; };
  var niceDate = function (iso) { if (!iso) return ''; try { return new Intl.DateTimeFormat(S.settings.locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(iso.slice(0, 10) + 'T00:00:00Z')); } catch (e) { return iso.slice(0, 10); } };
  var hours = function (h) { return (Math.round(h * 100) / 100).toLocaleString(S.settings.locale) + ' h'; };
  var byId = function (list, id) { return S[list].filter(function (x) { return x.id === id; })[0] || null; };
  var clientName = function (id) { var c = byId('clients', id); return c ? c.name : 'No client'; };
  var portalUrl = function (c) { return S.publicUrl.replace(/\/+$/, '') + '/p/' + c.portalToken; };
  function propStatus(p) { return p.status === 'sent' && p.validUntil && p.validUntil < S.today ? 'expired' : p.status; }
  function invStatus(d) { return d.status === 'sent' && M.overdueDays(Object.assign({ kind: 'invoice' }, d), S.today) ? 'late' : d.status; }
  var LABEL = { draft: 'Draft', sent: 'Sent', accepted: 'Accepted', declined: 'Declined', expired: 'Expired', paid: 'Paid', void: 'Void', late: 'Late', active: 'In progress', paused: 'Paused', done: 'Done', todo: 'To do', doing: 'Doing' };
  var pill = function (status) { return el('span', { class: 'pill ' + status, text: LABEL[status] || status }); };
  function bar(pct) { var s = el('span'); s.style.width = Math.max(0, Math.min(100, pct)) + '%'; return el('div', { class: 'bar', role: 'img', 'aria-label': Math.round(pct) + '% done' }, [s]); }
  function taskPct(p) { var t = p.tasks.filter(function (x) { return x.shared; }); if (!t.length) t = p.tasks; return t.length ? (t.filter(function (x) { return x.status === 'done'; }).length / t.length) * 100 : 0; }
  function unbilled(p) { return p.time.filter(function (t) { return !t.invoiceId; }).reduce(function (s, t) { return s + Math.round(t.hours * t.rate); }, 0); }
  function head(title, acts, crumb) {
    return el('div', {}, [crumb ? el('a', { class: 'crumb', href: crumb[1], text: '← ' + crumb[0] }) : null, el('div', { class: 'head' }, [el('h1', { text: title }), el('div', { class: 'acts' }, acts || [])])]);
  }
  function field(label, input, hint) { return el('label', {}, [label, hint ? el('span', { class: 'hint', text: hint }) : null, input]); }
  function clientSelect(id, value) {
    return el('select', { id: id }, S.clients.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (c) { return el('option', { value: c.id, text: c.name, selected: c.id === value }); }));
  }
  function copy(text, done) {
    var ok = function () { toast(done || 'Copied.'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, function () { prompt('Copy this:', text); });
    else prompt('Copy this:', text);
  }

  /* ------------------------------------------------------------ talking to the server, or the demo */
  async function api(method, path, body, headers) {
    if (DEMO) return demo(method, path, body, headers);
    var raw = body instanceof Blob;
    var res = await fetch(path, { method: method, credentials: 'same-origin', headers: Object.assign({ 'X-Selfmade': '1' }, body !== undefined && !raw ? { 'Content-Type': 'application/json' } : {}, headers || {}), body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
    var data = {};
    try { data = await res.json(); } catch (e) { /* not JSON */ }
    if (res.status === 401) { showLogin(data.passwordSet); throw new Error(data.error || 'Please sign in.'); }
    if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
    if (data.clients) S = data;
    return data;
  }
  async function act(method, path, body, done) {
    try { var r = await api(method, path, body); if (done) toast(done); render(); return r; } catch (e) { toast(e.message); return null; }
  }

  /* ------------------------------------------------------------ the demo */
  var D = null;
  function todayIso() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function demoState() { return JSON.parse(JSON.stringify(E.appState(D, todayIso(), { stripeKey: 'sk_test_demo', publicUrl: 'https://clients.saar.studio', passwordSet: true }))); }
  function demoSeed() {
    D = new E.Store('demo');
    var t = todayIso(), a = function (n) { return M.addDays(t, n); };
    var h = function (m, p, b) { return E.handle(D, m, p, b, t).data; };
    h('PUT', '/api/settings', { studio: { name: 'Saar Studio', email: 'hello@saar.studio', website: 'https://saar.studio', address: '12 Canal Street\nRotterdam' }, hourlyRate: 9500, taxRate: 0, termsDays: 14, paymentInstructions: 'Bank transfer to Saar Studio\nIBAN: NL00 DEMO 0000 0000 00' });
    var lumen = h('POST', '/api/clients', { name: 'Lumen Coffee', contact: 'Mia Tran', email: 'mia@lumen.example' }).id;
    var north = h('POST', '/api/clients', { name: 'Northbound Books', contact: 'Ravi Shah', email: 'ravi@northbound.example' }).id;
    var fern = h('POST', '/api/clients', { name: 'Fern & Field', contact: 'Ana Costa', email: 'ana@fernfield.example' }).id;
    // Lumen: an accepted rebrand, under way.
    var p1 = h('POST', '/api/proposals', { clientId: lumen, title: 'Lumen Coffee rebrand', intro: 'A new identity for Lumen\'s three cafés: research with your team, a logo and colours, then packaging for the beans you sell.', items: [{ title: 'Discovery and research', desc: 'Two workshops, café visits and a short report.', price: 180000 }, { title: 'Identity and logo', desc: 'Logo, colours, type and a one-page guide.', price: 460000 }, { title: 'Packaging system', desc: 'Bags for 4 blends, labels and a box.', price: 320000 }], terms: '40% to start, the rest when each part is delivered. Two rounds of changes per part.' }).id;
    h('POST', '/api/proposals/' + p1 + '/send');
    var proj1 = E.handle(D, 'POST', '/api/proposals/' + p1 + '/accept', {}, t).data.projectId;
    D.proposals[0].acceptedBy = 'Mia Tran';
    var tasks = D.projects[0].tasks;
    h('PUT', '/api/projects/' + proj1 + '/tasks/' + tasks[0].id, { status: 'done' });
    h('PUT', '/api/projects/' + proj1 + '/tasks/' + tasks[1].id, { status: 'doing', due: a(9) });
    h('PUT', '/api/projects/' + proj1 + '/tasks/' + tasks[2].id, { due: a(30) });
    h('POST', '/api/projects/' + proj1 + '/tasks', { title: 'Logo first round for review', due: a(4) });
    h('POST', '/api/projects/' + proj1 + '/tasks', { title: 'Order sample bags from the printer', shared: false });
    [[a(-12), 3.5, 'Workshop with the café team'], [a(-9), 2, 'Café visits'], [a(-6), 4, 'Moodboard and directions'], [a(-2), 5, 'Logo sketches'], [a(-1), 3, 'Logo sketches']].forEach(function (e) { h('POST', '/api/projects/' + proj1 + '/time', { date: e[0], hours: e[1], note: e[2] }); });
    D.addFile(proj1, { name: 'Lumen research report.pdf', data: new TextEncoder().encode('Made-up file for the demo.'), shared: true });
    D.addFile(proj1, { name: 'Moodboard v2.pdf', data: new TextEncoder().encode('Made-up file for the demo.'), shared: true });
    D.addFile(proj1, { name: 'Logo sketches (internal).fig', data: new TextEncoder().encode('Made-up file for the demo.'), shared: false });
    var inv1 = h('POST', '/api/invoices', { clientId: lumen, projectId: proj1, title: 'Lumen Coffee rebrand: deposit', issueDate: a(-14), dueDate: a(0), lines: [{ desc: 'Deposit, 40% of the agreed proposal', qty: 1, price: 384000 }] }).id;
    h('POST', '/api/invoices/' + inv1 + '/send');
    h('POST', '/api/invoices/' + inv1 + '/payments', { method: 'bank', date: a(-10) });
    // Northbound: a website, waiting on the final invoice.
    var proj2 = h('POST', '/api/projects', { clientId: north, name: 'Northbound website', hourlyRate: 9500 }).id;
    ['Sitemap and wireframes', 'Design for 6 pages', 'Build and launch'].forEach(function (x) { h('POST', '/api/projects/' + proj2 + '/tasks', { title: x }); });
    D.projects[1].tasks.forEach(function (x) { x.status = 'done'; });
    [[a(-40), 6, 'Wireframes'], [a(-33), 7.5, 'Page designs'], [a(-25), 8, 'Build'], [a(-21), 4, 'Launch and fixes']].forEach(function (e) { h('POST', '/api/projects/' + proj2 + '/time', { date: e[0], hours: e[1], note: e[2] }); });
    var inv2 = h('POST', '/api/projects/' + proj2 + '/invoice', { from: 'time' }).id;
    h('PUT', '/api/invoices/' + inv2, { issueDate: a(-20), dueDate: a(-6) });
    h('POST', '/api/invoices/' + inv2 + '/send');
    h('PUT', '/api/projects/' + proj2, { status: 'done' });
    var inv3 = h('POST', '/api/invoices', { clientId: north, title: 'Book cover, spring list', issueDate: a(-70), dueDate: a(-56), lines: [{ desc: 'Cover design', qty: 1, price: 140000 }] }).id;
    h('POST', '/api/invoices/' + inv3 + '/send');
    h('POST', '/api/invoices/' + inv3 + '/payments', { method: 'card', date: a(-58) });
    var inv4 = h('POST', '/api/invoices', { clientId: lumen, title: 'Menu boards', issueDate: a(-120), dueDate: a(-106), lines: [{ desc: 'Menu boards for 3 cafés', qty: 3, price: 65000 }] }).id;
    h('POST', '/api/invoices/' + inv4 + '/send');
    h('POST', '/api/invoices/' + inv4 + '/payments', { method: 'bank', date: a(-100) });
    // Fern & Field: a proposal waiting for an answer.
    var p2 = h('POST', '/api/proposals', { clientId: fern, title: 'Fern & Field seasonal campaign', intro: 'Posters, social posts and a window display for the spring range.', items: [{ title: 'Campaign idea and look', price: 150000 }, { title: 'Posters and social posts', desc: '3 posters, 12 posts', price: 210000 }, { title: 'Window display design', price: 90000 }] }).id;
    h('POST', '/api/proposals/' + p2 + '/send');
    h('POST', '/api/proposals', { clientId: north, title: 'Northbound newsletter template', items: [{ title: 'Template design and build', price: 120000 }] });
  }
  function demo(method, path, body) {
    if (!D) demoSeed();
    var t = todayIso();
    try {
      if (path === '/api/state') return S = demoState();
      if (path === '/api/logout') return { ok: true };
      var m = path.match(/^\/api\/projects\/([a-f0-9]{12})\/files$/);
      if (m) {
        return body.file.arrayBuffer().then(function (buf) {
          try { D.addFile(m[1], { name: body.file.name, data: new Uint8Array(buf), shared: body.shared }); } catch (e) { throw new Error(e.message); }
          return (S = demoState());
        });
      }
      var r = E.handle(D, method, path, body, t);
      if (!r) throw new Error('Not found.');
      S = demoState();
      return Promise.resolve(Object.assign({}, S, r.data));
    } catch (e) { return Promise.reject(new Error(e instanceof E.InputError ? e.message : 'Something went wrong.')); }
  }
  function previewPortal(c) {
    if (!DEMO) { window.open('/p/' + c.portalToken, '_blank', 'noopener'); return; }
    var all = { proposals: D.proposals.filter(function (p) { return p.clientId === c.id && p.status !== 'draft'; }), projects: D.projects.filter(function (p) { return p.clientId === c.id; }), invoices: D.invoices.filter(function (d) { return d.clientId === c.id && d.status !== 'draft'; }) };
    var html = E.portalPage(D.clients.filter(function (x) { return x.id === c.id; })[0], all, D.config, { today: todayIso(), canPay: true, totalOf: E.proposalTotal });
    var css = new URL('../shared/portal.css', location.href).href;
    html = html.replace('href="/shared/portal.css"', 'href="' + css + '"').replace(/<link rel="stylesheet" href="\/portal-theme\.css[^>]*>/, '');
    $('preview-title').textContent = 'What ' + c.name + ' sees';
    $('preview-frame').srcdoc = html;
    $('portal-preview').showModal();
  }

  /* ------------------------------------------------------------ views */
  function viewToday() {
    var r = S.reports;
    var name = S.settings.studio.name;
    var waiting = S.proposals.filter(function (p) { return propStatus(p) === 'sent'; });
    var active = S.projects.filter(function (p) { return p.status === 'active'; });
    var late = S.invoices.filter(function (d) { return invStatus(d) === 'late'; });
    var unb = S.projects.reduce(function (s, p) { return s + unbilled(p); }, 0);
    var stats = el('div', { class: 'grid' }, [
      el('div', { class: 'card stat' }, [el('span', { class: 'mute', text: 'Owed to you' }), el('div', { class: 'big', text: money(r.owed.open) }), el('span', { class: 'hint', text: (function (n) { return n === 1 ? '1 invoice waiting' : n + ' invoices waiting'; })(S.invoices.filter(function (d) { return d.status === 'sent'; }).length) })]),
      el('div', { class: 'card stat' + (r.owed.late ? ' warn' : '') }, [el('span', { class: 'mute', text: 'Late' }), el('div', { class: 'big', text: money(r.owed.late) }), el('span', { class: 'hint', text: r.owed.lateCount === 1 ? '1 past its due date' : r.owed.lateCount ? r.owed.lateCount + ' past their due date' : 'Nothing late' })]),
      el('div', { class: 'card stat' }, [el('span', { class: 'mute', text: 'Time not invoiced yet' }), el('div', { class: 'big', text: money(unb) }), el('span', { class: 'hint', text: 'At each project\'s hourly rate' })]),
      el('div', { class: 'card stat good' }, [el('span', { class: 'mute', text: 'Paid to you in ' + S.today.slice(0, 4) }), el('div', { class: 'big', text: money(r.year) })]),
    ]);
    var lateCard = late.length ? el('div', { class: 'card' }, [el('h2', { text: 'Late invoices' }), el('ul', { class: 'list' }, late.map(invoiceRow))]) : null;
    var waitCard = el('div', { class: 'card' }, [el('h2', { text: 'Waiting on clients' }), waiting.length ? el('ul', { class: 'list' }, waiting.map(proposalRow)) : el('p', { class: 'empty', text: 'No proposals waiting for an answer.' })]);
    var projCard = el('div', { class: 'card' }, [el('h2', { text: 'Projects in progress' }), active.length ? el('ul', { class: 'list' }, active.map(projectRow)) : el('p', { class: 'empty', text: 'No projects in progress.' })]);
    return el('div', {}, [head(name ? 'Hi, ' + name : 'Today', [el('a', { class: 'btn primary', href: '#/proposals/new', text: 'New proposal' })]), stats, lateCard, logTimeCard(null), waitCard, projCard]);
  }

  function logTimeCard(project) {
    var choices = project ? [project] : S.projects.filter(function (p) { return p.status === 'active'; });
    if (!choices.length) return null;
    var sel = el('select', { id: 'lt-project', 'aria-label': 'Project' }, choices.map(function (p) { return el('option', { value: p.id, text: p.name }); }));
    var h = el('input', { id: 'lt-hours', inputmode: 'decimal', placeholder: '1.5', 'aria-label': 'Hours' });
    var note = el('input', { id: 'lt-note', maxlength: '300', placeholder: 'What you did', 'aria-label': 'What you did' });
    var date = el('input', { id: 'lt-date', type: 'date', value: S.today, 'aria-label': 'Date' });
    var form = el('form', { class: 'inline-add', onsubmit: async function (e) {
      e.preventDefault();
      var r = await act('POST', '/api/projects/' + sel.value + '/time', { hours: h.value, note: note.value, date: date.value }, 'Logged ' + h.value + ' h.');
      if (r) { var f = $('lt-hours'); if (f) f.focus(); }
    } }, [project ? null : field('Project', sel), field('Hours', h), field('Note', note), field('Date', date), el('button', { class: 'btn primary', type: 'submit', text: 'Log time' })]);
    if (project) form.appendChild(sel).hidden = true;
    return el('div', { class: 'card' }, [el('h2', { text: project ? 'Time' : 'Log time' }), form]);
  }

  function proposalRow(p) {
    var st = propStatus(p);
    return el('li', {}, [el('div', { class: 'main' }, [el('a', { href: '#/proposals/' + p.id, text: p.title || 'Untitled proposal' }), el('span', { class: 'sub', text: clientName(p.clientId) + ' · Proposal ' + p.number + (p.status === 'sent' && p.validUntil ? ' · valid until ' + niceDate(p.validUntil) : '') })]), el('span', { class: 'amt', text: money(E.proposalTotal(p).total) }), pill(st)]);
  }
  function projectRow(p) {
    var pct = taskPct(p);
    var next = p.tasks.filter(function (t) { return t.status !== 'done'; })[0];
    return el('li', {}, [el('div', { class: 'main' }, [el('a', { href: '#/projects/' + p.id, text: p.name }), el('span', { class: 'sub', text: clientName(p.clientId) + (next ? ' · next: ' + next.title : '') })]), bar(pct), el('span', { class: 'amt', text: Math.round(pct) + '%' })]);
  }
  function invoiceRow(d) {
    var t = M.totals(d);
    var st = invStatus(d);
    var sub = clientName(d.clientId) + ' · ' + (d.status === 'draft' ? 'not sent' : st === 'late' ? M.overdueDays(Object.assign({ kind: 'invoice' }, d), S.today) + ' days late' : d.status === 'paid' ? 'paid ' + niceDate(d.paidAt) : 'due ' + niceDate(d.dueDate));
    return el('li', {}, [el('div', { class: 'main' }, [el('a', { href: '#/invoices/' + d.id, text: 'Invoice ' + d.number + (d.title ? ': ' + d.title : '') }), el('span', { class: 'sub', text: sub })]), el('span', { class: 'amt', text: money(d.status === 'sent' ? t.due : t.total) }), pill(st)]);
  }

  /* ----- clients ----- */
  function viewClients() {
    var list = S.clients.slice().sort(function (a, b) { return a.name.localeCompare(b.name); });
    var name = el('input', { id: 'nc-name', maxlength: '120', placeholder: 'Such as Lumen Coffee', required: true });
    var add = el('form', { class: 'card inline-add', onsubmit: async function (e) {
      e.preventDefault();
      var r = await act('POST', '/api/clients', { name: name.value });
      if (r) location.hash = '#/clients/' + r.id;
    } }, [field('New client', name), el('button', { class: 'btn primary', type: 'submit', text: 'Add client' })]);
    var rows = list.map(function (c) {
      var open = S.invoices.filter(function (d) { return d.clientId === c.id && d.status === 'sent'; }).reduce(function (s, d) { return s + M.totals(d).due; }, 0);
      var projects = S.projects.filter(function (p) { return p.clientId === c.id && p.status === 'active'; }).length;
      return el('li', {}, [el('div', { class: 'main' }, [el('a', { href: '#/clients/' + c.id, text: c.name }), el('span', { class: 'sub', text: [c.contact, projects ? projects + ' project' + (projects > 1 ? 's' : '') + ' in progress' : ''].filter(Boolean).join(' · ') || 'No projects yet' })]), open ? el('span', { class: 'amt', text: money(open) + ' owed' }) : null]);
    });
    return el('div', {}, [head('Clients'), add, el('div', { class: 'card' }, [rows.length ? el('ul', { class: 'list' }, rows) : el('p', { class: 'empty', text: 'Add your first client above. Each client gets their own portal link.' })])]);
  }

  function viewClient(c) {
    var f = {
      name: el('input', { id: 'c-name', value: c.name, maxlength: '120' }), contact: el('input', { id: 'c-contact', value: c.contact, maxlength: '120' }),
      email: el('input', { id: 'c-email', type: 'email', value: c.email, maxlength: '200' }), address: el('textarea', { id: 'c-address', rows: '2', maxlength: '300', value: c.address }),
      notes: el('textarea', { id: 'c-notes', rows: '3', maxlength: '4000', value: c.notes }),
    };
    var form = el('form', { class: 'card form', onsubmit: function (e) { e.preventDefault(); act('PUT', '/api/clients/' + c.id, { name: f.name.value, contact: f.contact.value, email: f.email.value, address: f.address.value, notes: f.notes.value }, 'Saved.'); } }, [
      el('div', { class: 'two' }, [field('Name', f.name), field('Contact person', f.contact)]), field('Email', f.email), field('Address', f.address, 'Shown on their invoices'), field('Notes', f.notes, 'Only you see these'),
      el('div', { class: 'row-acts' }, [el('button', { class: 'btn primary', type: 'submit', text: 'Save' }), el('button', { class: 'btn danger', type: 'button', text: 'Delete client', onclick: async function () {
        if (!confirm('Delete ' + c.name + ', with their proposals, projects, files and draft invoices? This can\'t be undone.')) return;
        if (await act('DELETE', '/api/clients/' + c.id, undefined, 'Deleted.')) location.hash = '#/clients';
      } })]),
    ]);
    var url = portalUrl(c);
    var portal = el('div', { class: 'card' }, [el('h2', { text: 'Their portal' }), el('p', { class: 'mute', text: 'One link for everything you send ' + c.name + ': proposals to accept, project progress and the files you share, and invoices to pay. Send it once; it stays the same.' }),
      el('div', { class: 'portal-link' }, [el('code', { id: 'portal-url', text: url }), el('button', { class: 'btn small', type: 'button', text: 'Copy link', onclick: function () { copy(url, 'Portal link copied. Paste it into an email to ' + c.name + '.'); } }), el('button', { class: 'btn small', type: 'button', id: 'preview-portal', text: 'See what they see', onclick: function () { previewPortal(c); } })]),
      el('p', { class: 'hint' }, ['Anyone with this link can see the page. If it went to the wrong person, ', el('button', { class: 'icon-btn', type: 'button', text: 'make a new link', onclick: function () { if (confirm('Make a new link? The old one stops working, so send ' + c.name + ' the new one.')) act('POST', '/api/clients/' + c.id + '/portal-link', {}, 'New link made.'); } }), '.']),
    ]);
    var mine = function (list) { return S[list].filter(function (x) { return x.clientId === c.id; }); };
    var section = function (title, items, row, add) { return el('div', { class: 'card' }, [el('div', { class: 'head' }, [el('h2', { text: title }), add]), items.length ? el('ul', { class: 'list' }, items.map(row)) : el('p', { class: 'empty', text: 'None yet.' })]); };
    return el('div', {}, [head(c.name, [], ['Clients', '#/clients']), portal,
      section('Proposals', mine('proposals'), proposalRow, el('a', { class: 'btn small', href: '#/proposals/new?client=' + c.id, text: 'New proposal' })),
      section('Projects', mine('projects'), projectRow, el('a', { class: 'btn small', href: '#/projects/new?client=' + c.id, text: 'New project' })),
      section('Invoices', mine('invoices').sort(function (a, b) { return b.issueDate.localeCompare(a.issueDate); }), invoiceRow, el('a', { class: 'btn small', href: '#/invoices/new?client=' + c.id, text: 'New invoice' })),
      form]);
  }

  function needClient(what) {
    return el('div', {}, [head('New ' + what), el('div', { class: 'card' }, [el('p', { text: 'Add a client first, then make the ' + what + ' for them.' }), el('a', { class: 'btn primary', href: '#/clients', text: 'Add a client' })])]);
  }
  function chips(kind, options) {
    return el('div', { class: 'chips', role: 'group', 'aria-label': 'Show' }, options.map(function (o) {
      return el('button', { type: 'button', 'aria-pressed': String(filters[kind] === o[0]), text: o[1], onclick: function () { filters[kind] = o[0]; render(); } });
    }));
  }
  function newForm(kind, path, extra) {
    var client = clientSelect('new-client', route.query.client);
    var title = el('input', { id: 'new-title', maxlength: '160', required: true, placeholder: extra.placeholder });
    return el('div', {}, [head('New ' + kind, [], [kind.charAt(0).toUpperCase() + kind.slice(1) + 's', '#/' + kind + 's']), el('form', { class: 'card form', onsubmit: async function (e) {
      e.preventDefault();
      var body = { clientId: client.value };
      body[extra.key] = title.value;
      var r = await act('POST', path, body);
      if (r) location.hash = '#/' + kind + 's/' + r.id;
    } }, [field('Client', client), field(extra.label, title), el('div', { class: 'row-acts' }, [el('button', { class: 'btn primary', type: 'submit', text: 'Make the ' + kind })])])]);
  }

  /* ----- proposals ----- */
  function viewProposals() {
    var f = filters.proposals;
    var list = S.proposals.filter(function (p) { var st = propStatus(p); return f === 'all' || (f === 'open' ? st === 'sent' || st === 'draft' : st === f); }).sort(function (a, b) { return b.createdAt.localeCompare(a.createdAt); });
    return el('div', {}, [head('Proposals', [el('a', { class: 'btn primary', href: '#/proposals/new', text: 'New proposal' })]),
      chips('proposals', [['open', 'Open'], ['accepted', 'Accepted'], ['declined', 'Declined'], ['all', 'All']]),
      el('div', { class: 'card' }, [list.length ? el('ul', { class: 'list' }, list.map(proposalRow)) : el('p', { class: 'empty', text: f === 'open' ? 'No open proposals. Make one for a new piece of work: when the client accepts it, it becomes the project.' : 'Nothing here.' })])]);
  }

  function viewProposal(p) {
    var locked = p.status === 'accepted';
    var st = propStatus(p);
    var items = p.items.map(function (it) { return { title: it.title, desc: it.desc, price: plain(it.price) }; });
    if (!items.length) items.push({ title: '', desc: '', price: '' });
    var f = {
      client: clientSelect('p-client', p.clientId), title: el('input', { id: 'p-title', value: p.title, maxlength: '160', disabled: locked }),
      intro: el('textarea', { id: 'p-intro', rows: '4', maxlength: '6000', value: p.intro, disabled: locked }), terms: el('textarea', { id: 'p-terms', rows: '3', maxlength: '6000', value: p.terms, disabled: locked }),
      valid: el('input', { id: 'p-valid', type: 'date', value: p.validUntil || '', disabled: locked }), tax: el('input', { id: 'p-tax', inputmode: 'decimal', value: String(p.taxRate), disabled: locked }),
    };
    f.client.disabled = locked;
    var rows = el('tbody', { id: 'p-items' });
    var sums = el('tbody', { id: 'p-sums' });
    function draw() {
      rows.replaceChildren.apply(rows, items.map(function (it, i) {
        var t = el('input', { value: it.title, maxlength: '160', placeholder: 'Such as Identity and logo', 'aria-label': 'Part ' + (i + 1), disabled: locked, oninput: function (e) { it.title = e.target.value; } });
        var d = el('input', { value: it.desc, maxlength: '2000', placeholder: 'What it includes', 'aria-label': 'What part ' + (i + 1) + ' includes', disabled: locked, oninput: function (e) { it.desc = e.target.value; } });
        var pr = el('input', { class: 'price', value: it.price, inputmode: 'decimal', placeholder: '0.00', 'aria-label': 'Price of part ' + (i + 1), disabled: locked, oninput: function (e) { it.price = e.target.value; drawSums(); } });
        return el('tr', {}, [el('td', {}, [t, d]), el('td', { class: 'price' }, [pr]), el('td', {}, [locked ? null : el('button', { class: 'icon-btn', type: 'button', text: 'Remove', 'aria-label': 'Remove part ' + (i + 1), onclick: function () { items.splice(i, 1); draw(); } })])]);
      }));
      drawSums();
    }
    function drawSums() {
      var t = M.totals({ lines: items.map(function (it) { return { qty: 1, price: amount(it.price) }; }), taxRate: Number(f.tax.value) || 0 });
      sums.replaceChildren(el('tr', {}, [el('th', { text: 'Subtotal' }), el('td', { text: money(t.subtotal) })]), t.tax ? el('tr', {}, [el('th', { text: p.taxLabel + ' ' + f.tax.value + '%' }), el('td', { text: money(t.tax) })]) : null, el('tr', { class: 'grand' }, [el('th', { text: 'Total' }), el('td', { text: money(t.total) })]));
    }
    f.tax.addEventListener('input', drawSums);
    draw();
    var body = function () { return { clientId: f.client.value, title: f.title.value, intro: f.intro.value, terms: f.terms.value, validUntil: f.valid.value, taxRate: f.tax.value || 0, items: items.map(function (it) { return { title: it.title, desc: it.desc, price: amount(it.price) }; }) }; };
    var save = function (done) { return act('PUT', '/api/proposals/' + p.id, body(), done); };
    var acts = [];
    if (!locked) acts.push(el('button', { class: 'btn', type: 'button', text: 'Save', onclick: function () { save('Saved.'); } }));
    if (p.status === 'draft' || p.status === 'declined') acts.push(el('button', { class: 'btn primary', type: 'button', id: 'p-send', text: 'Mark as sent', onclick: async function () {
      if (!(await save())) return;
      if (await act('POST', '/api/proposals/' + p.id + '/send', {}, 'It\'s on ' + clientName(p.clientId) + '\'s portal now. Copy their portal link to send it.')) render();
    } }));
    if (p.status === 'sent') {
      acts.push(el('button', { class: 'btn primary', type: 'button', text: 'Mark accepted', onclick: async function () {
        if (!confirm('Mark this proposal accepted? It becomes a project, with a task for each part.')) return;
        var r = await act('POST', '/api/proposals/' + p.id + '/accept', {}, 'Accepted. Here\'s the project.');
        if (r) location.hash = '#/projects/' + r.projectId;
      } }));
      acts.push(el('button', { class: 'btn', type: 'button', text: 'Mark declined', onclick: function () { act('POST', '/api/proposals/' + p.id + '/decline', {}, 'Marked declined.'); } }));
    }
    if (p.projectId) acts.push(el('a', { class: 'btn primary', href: '#/projects/' + p.projectId, text: 'Open the project' }));
    if (p.status === 'draft') acts.push(el('button', { class: 'btn danger', type: 'button', text: 'Delete', onclick: async function () { if (confirm('Delete this draft?') && (await act('DELETE', '/api/proposals/' + p.id, undefined, 'Deleted.'))) location.hash = '#/proposals'; } }));
    var c = byId('clients', p.clientId);
    var note = p.status === 'draft' ? 'Only you can see a draft. When it\'s ready, mark it as sent: it shows on ' + clientName(p.clientId) + '\'s portal, where they can accept it.'
      : st === 'sent' ? 'Waiting for ' + clientName(p.clientId) + '. When they accept it on their portal, it becomes a project here.'
      : st === 'expired' ? 'This proposal\'s date has passed, so the client can\'t accept it. Change "Valid until" and save to open it again.'
      : p.status === 'accepted' ? 'Accepted by ' + p.acceptedBy + ' on ' + niceDate(p.acceptedAt) + '.' : 'Declined. Change it and mark it as sent again if you\'re trying once more.';
    return el('div', {}, [head('Proposal ' + p.number, acts, ['Proposals', '#/proposals']),
      el('p', {}, [pill(st), ' ', note]),
      c && p.status !== 'draft' ? el('div', { class: 'portal-link' }, [el('code', { text: portalUrl(c) }), el('button', { class: 'btn small', type: 'button', text: 'Copy portal link', onclick: function () { copy(portalUrl(c), 'Portal link copied.'); } }), el('button', { class: 'btn small', type: 'button', text: 'See what they see', onclick: function () { previewPortal(c); } })]) : null,
      el('div', { class: 'card form' }, [el('div', { class: 'two' }, [field('Client', f.client), field('Valid until', f.valid)]), field('Title', f.title), field('Introduction', f.intro, 'What the work is and why. The client reads this first.')]),
      el('div', { class: 'card' }, [el('h2', { text: 'Parts and prices' }), el('table', { class: 'lines' }, [el('thead', {}, [el('tr', {}, [el('th', { text: 'Part' }), el('th', { class: 'n', text: 'Price' }), el('th')])]), rows]),
        locked ? null : el('button', { class: 'btn small', type: 'button', text: 'Add a part', onclick: function () { items.push({ title: '', desc: '', price: '' }); draw(); } }),
        el('div', { class: 'row-acts' }, [el('label', {}, [p.taxLabel + ' %', f.tax])]), el('table', { class: 'sums' }, [sums])]),
      el('div', { class: 'card form' }, [field('Terms', f.terms, 'Such as how payment is split and how many rounds of changes')]),
    ]);
  }

  /* ----- projects ----- */
  function viewProjects() {
    var f = filters.projects;
    var list = S.projects.filter(function (p) { return f === 'all' || p.status === f; }).sort(function (a, b) { return b.createdAt.localeCompare(a.createdAt); });
    return el('div', {}, [head('Projects', [el('a', { class: 'btn primary', href: '#/projects/new', text: 'New project' })]),
      chips('projects', [['active', 'In progress'], ['paused', 'Paused'], ['done', 'Done'], ['all', 'All']]),
      el('div', { class: 'card' }, [list.length ? el('ul', { class: 'list' }, list.map(projectRow)) : el('p', { class: 'empty', text: 'Nothing here. A project starts when a client accepts a proposal, or you can make one yourself.' })])]);
  }

  function viewProject(p) {
    var base = '/api/projects/' + p.id;
    var status = el('select', { id: 'pr-status', 'aria-label': 'Project status', onchange: function (e) { act('PUT', base, { status: e.target.value }, 'Saved.'); } }, ['active', 'paused', 'done'].map(function (s) { return el('option', { value: s, text: LABEL[s], selected: p.status === s }); }));
    var NEXT = { todo: 'doing', doing: 'done', done: 'todo' };
    var tasks = el('ul', { class: 'tasks', id: 'tasks' }, p.tasks.map(function (t, i) {
      return el('li', { class: t.status }, [
        el('button', { class: 'status-btn ' + t.status, type: 'button', text: LABEL[t.status], title: 'Change to ' + LABEL[NEXT[t.status]], 'aria-label': t.title + ': ' + LABEL[t.status] + '. Change to ' + LABEL[NEXT[t.status]], onclick: function () { act('PUT', base + '/tasks/' + t.id, { status: NEXT[t.status] }); } }),
        el('span', { class: 't', text: t.title }), t.due ? el('span', { class: 'hint', text: niceDate(t.due) }) : null,
        el('label', { class: 'check hint' }, [el('input', { type: 'checkbox', checked: t.shared, 'aria-label': 'Client sees "' + t.title + '"', onchange: function (e) { act('PUT', base + '/tasks/' + t.id, { shared: e.target.checked }); } }), 'Client sees it']),
        i > 0 ? el('button', { class: 'icon-btn', type: 'button', text: '↑', 'aria-label': 'Move "' + t.title + '" up', onclick: function () { act('PUT', base + '/tasks/' + t.id, { move: -1 }); } }) : null,
        el('button', { class: 'icon-btn', type: 'button', text: 'Remove', 'aria-label': 'Remove "' + t.title + '"', onclick: function () { act('DELETE', base + '/tasks/' + t.id); } }),
      ]);
    }));
    var tTitle = el('input', { id: 't-title', maxlength: '200', placeholder: 'Such as Logo first round', required: true });
    var tDue = el('input', { id: 't-due', type: 'date', 'aria-label': 'Due' });
    var tShared = el('input', { id: 't-shared', type: 'checkbox', checked: true });
    var addTask = el('form', { class: 'inline-add', onsubmit: async function (e) { e.preventDefault(); if (await act('POST', base + '/tasks', { title: tTitle.value, due: tDue.value || null, shared: tShared.checked })) { var n = $('t-title'); if (n) n.focus(); } } },
      [field('New task', tTitle), field('Due', tDue), el('label', { class: 'check' }, [tShared, 'Client sees it']), el('button', { class: 'btn', type: 'submit', text: 'Add task' })]);
    var shared = p.tasks.filter(function (t) { return t.shared; });
    var taskCard = el('div', { class: 'card' }, [el('div', { class: 'head' }, [el('h2', { text: 'Tasks' }), el('span', { class: 'hint', text: shared.length + ' of ' + p.tasks.length + ' show on the client\'s portal' })]), p.tasks.length ? tasks : el('p', { class: 'empty', text: 'No tasks yet.' }), addTask]);

    var open = p.time.filter(function (t) { return !t.invoiceId; });
    var timeRows = p.time.slice().sort(function (a, b) { return b.date.localeCompare(a.date); }).map(function (t) {
      return el('tr', {}, [el('td', { text: niceDate(t.date) }), el('td', { text: t.note || '' }), el('td', { class: 'n', text: hours(t.hours) }), el('td', { class: 'n', text: money(Math.round(t.hours * t.rate)) }),
        el('td', {}, [t.invoiceId ? el('a', { href: '#/invoices/' + t.invoiceId, class: 'hint', text: 'Invoiced' }) : el('button', { class: 'icon-btn', type: 'button', text: 'Remove', 'aria-label': 'Remove ' + hours(t.hours) + ' on ' + niceDate(t.date), onclick: function () { act('DELETE', base + '/time/' + t.id); } })])]);
    });
    var timeCard = logTimeCard(p);
    timeCard.appendChild(p.time.length ? el('table', { id: 'time' }, [el('thead', {}, [el('tr', {}, [el('th', { text: 'Date' }), el('th', { text: 'Note' }), el('th', { class: 'n', text: 'Hours' }), el('th', { class: 'n', text: 'Value' }), el('th')])]), el('tbody', {}, timeRows)]) : el('p', { class: 'empty', text: 'No time logged yet.' }));
    timeCard.appendChild(el('p', { class: 'hint' }, [hours(p.time.reduce(function (s, t) { return s + t.hours; }, 0)) + ' in all. ' + hours(open.reduce(function (s, t) { return s + t.hours; }, 0)) + ' not invoiced yet, worth ' + money(unbilled(p)) + '.' + (p.hourlyRate ? '' : ' This project has no hourly rate, so its time is worth nothing on an invoice.')]));

    var fileInput = el('input', { id: 'f-file', type: 'file', 'aria-label': 'Choose a file' });
    var fShared = el('input', { id: 'f-shared', type: 'checkbox' });
    var upload = el('form', { class: 'inline-add', onsubmit: async function (e) {
      e.preventDefault();
      var file = fileInput.files[0];
      if (!file) return toast('Choose a file first.');
      if (file.size > S.setup.maxFile) return toast('Files can be up to 100 MB.');
      try {
        if (DEMO) await demo('POST', base + '/files', { file: file, shared: fShared.checked });
        else await api('POST', base + '/files', file, { 'X-Filename': encodeURIComponent(file.name), 'X-Shared': fShared.checked ? '1' : '0', 'Content-Type': 'application/octet-stream' });
        toast('Added ' + file.name + '.');
        render();
      } catch (err) { toast(err.message); }
    } }, [field('Add a file', fileInput, 'Up to 100 MB: documents, images, design files, ZIPs, audio and video'), el('label', { class: 'check' }, [fShared, 'Share with the client']), el('button', { class: 'btn', type: 'submit', text: 'Upload' })]);
    var files = el('ul', { class: 'list', id: 'files' }, p.files.map(function (f) {
      return el('li', {}, [el('div', { class: 'main' }, [el('b', { text: f.name }), el('span', { class: 'sub', text: (f.size > 1048576 ? (f.size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(f.size / 1024)) + ' KB') + ' · added ' + niceDate(f.addedAt) })]),
        el('label', { class: 'check hint' }, [el('input', { type: 'checkbox', checked: f.shared, 'aria-label': 'Share ' + f.name + ' with the client', onchange: function (e) { act('PUT', '/api/files/' + f.id, { shared: e.target.checked }, e.target.checked ? 'The client can download it now.' : 'Hidden from the client.'); } }), 'Shared']),
        el('button', { class: 'icon-btn', type: 'button', text: 'Download', onclick: function () { download(f); } }),
        el('button', { class: 'icon-btn', type: 'button', text: 'Delete', 'aria-label': 'Delete ' + f.name, onclick: function () { if (confirm('Delete ' + f.name + '?')) act('DELETE', '/api/files/' + f.id, undefined, 'Deleted.'); } })]);
    }));
    var fileCard = el('div', { class: 'card' }, [el('h2', { text: 'Files' }), p.files.length ? files : el('p', { class: 'empty', text: 'No files yet. Shared files show on the client\'s portal to download.' }), upload]);

    var rate = el('input', { id: 'pr-rate', inputmode: 'decimal', value: plain(p.hourlyRate) });
    var name = el('input', { id: 'pr-name', value: p.name, maxlength: '160' });
    var due = el('input', { id: 'pr-due', type: 'date', value: p.due || '' });
    var notes = el('textarea', { id: 'pr-notes', rows: '3', maxlength: '6000', value: p.notes });
    var settings = el('form', { class: 'card form', onsubmit: function (e) { e.preventDefault(); act('PUT', base, { name: name.value, hourlyRate: amount(rate.value), due: due.value || null, notes: notes.value }, 'Saved.'); } }, [
      el('h2', { text: 'Details' }), field('Name', name), el('div', { class: 'two' }, [field('Hourly rate', rate, 'For time you log from now on'), field('Due', due)]), field('Notes', notes, 'Only you see these'),
      el('div', { class: 'row-acts' }, [el('button', { class: 'btn primary', type: 'submit', text: 'Save' }), el('button', { class: 'btn danger', type: 'button', text: 'Delete project', onclick: async function () { if (confirm('Delete ' + p.name + ' with its tasks, time and files?') && (await act('DELETE', base, undefined, 'Deleted.'))) location.hash = '#/projects'; } })]),
    ]);
    var invs = S.invoices.filter(function (d) { return d.projectId === p.id; });
    var acts = [status, el('button', { class: 'btn primary', type: 'button', id: 'invoice-time', text: 'Invoice the time', disabled: !open.length, onclick: async function () { var r = await act('POST', base + '/invoice', { from: 'time' }, 'Draft invoice made from the hours.'); if (r) location.hash = '#/invoices/' + r.id; } })];
    if (p.proposalId) acts.push(el('button', { class: 'btn', type: 'button', text: 'Invoice the proposal', onclick: async function () { var r = await act('POST', base + '/invoice', { from: 'proposal' }, 'Draft invoice made from the proposal\'s parts.'); if (r) location.hash = '#/invoices/' + r.id; } }));
    var c = byId('clients', p.clientId);
    return el('div', {}, [head(p.name, acts, ['Projects', '#/projects']),
      el('p', { class: 'mute' }, [c ? el('a', { href: '#/clients/' + c.id, text: c.name }) : 'No client', p.proposalId ? el('span', {}, [' · from ', el('a', { href: '#/proposals/' + p.proposalId, text: 'its proposal' })]) : null]),
      el('div', { class: 'card' }, [el('div', { class: 'head' }, [el('h3', { text: Math.round(taskPct(p)) + '% done' }), c ? el('button', { class: 'btn small', type: 'button', text: 'See what the client sees', onclick: function () { previewPortal(c); } }) : null]), bar(taskPct(p))]),
      taskCard, timeCard, fileCard,
      invs.length ? el('div', { class: 'card' }, [el('h2', { text: 'Invoices' }), el('ul', { class: 'list' }, invs.map(invoiceRow))]) : null,
      settings]);
  }
  async function download(f) {
    if (!DEMO) { var a = el('a', { href: '/api/files/' + f.id, download: f.name }); document.body.appendChild(a); a.click(); a.remove(); return; }
    var data = E.disk.get('demo/files/' + f.id);
    var url = URL.createObjectURL(new Blob([data], { type: f.type }));
    var link = el('a', { href: url, download: f.name });
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }

  /* ----- invoices ----- */
  function viewInvoices() {
    var f = filters.invoices;
    var list = S.invoices.filter(function (d) { var st = invStatus(d); return f === 'all' || (f === 'open' ? st === 'sent' || st === 'late' : st === f); }).sort(function (a, b) { return b.issueDate.localeCompare(a.issueDate) || Number(b.number) - Number(a.number); });
    return el('div', {}, [head('Invoices', [el('a', { class: 'btn primary', href: '#/invoices/new', text: 'New invoice' })]),
      chips('invoices', [['open', 'Waiting for payment'], ['late', 'Late'], ['draft', 'Drafts'], ['paid', 'Paid'], ['all', 'All']]),
      el('div', { class: 'card' }, [list.length ? el('ul', { class: 'list' }, list.map(invoiceRow)) : el('p', { class: 'empty', text: 'Nothing here.' })])]);
  }

  function viewInvoice(d) {
    var locked = d.status === 'paid' || d.status === 'void';
    var st = invStatus(d);
    var lines = d.lines.map(function (l) { return { desc: l.desc, qty: String(l.qty), unit: l.unit, price: plain(l.price), taxable: l.taxable, timeIds: l.timeIds }; });
    if (!lines.length) lines.push({ desc: '', qty: '1', unit: '', price: '', taxable: true });
    var f = {
      client: clientSelect('i-client', d.clientId), title: el('input', { id: 'i-title', value: d.title, maxlength: '160', disabled: locked }),
      issue: el('input', { id: 'i-issue', type: 'date', value: d.issueDate, disabled: locked }), due: el('input', { id: 'i-due', type: 'date', value: d.dueDate || '', disabled: locked }),
      discount: el('input', { id: 'i-discount', inputmode: 'decimal', value: d.discount ? plain(d.discount) : '', placeholder: '0.00', disabled: locked }), tax: el('input', { id: 'i-tax', inputmode: 'decimal', value: String(d.taxRate), disabled: locked }),
      notes: el('textarea', { id: 'i-notes', rows: '3', maxlength: '2000', value: d.notes, disabled: locked }),
    };
    f.client.disabled = locked || d.status !== 'draft';
    var projects = el('select', { id: 'i-project', disabled: locked }, [el('option', { value: '', text: 'No project' })].concat(S.projects.filter(function (p) { return p.clientId === d.clientId; }).map(function (p) { return el('option', { value: p.id, text: p.name, selected: p.id === d.projectId }); })));
    var rows = el('tbody', { id: 'i-lines' });
    var sums = el('tbody', { id: 'i-sums' });
    function draw() {
      rows.replaceChildren.apply(rows, lines.map(function (l, i) {
        var n = i + 1;
        return el('tr', {}, [
          el('td', {}, [el('input', { value: l.desc, maxlength: '500', placeholder: 'What it\'s for', 'aria-label': 'Line ' + n, disabled: locked, oninput: function (e) { l.desc = e.target.value; } })]),
          el('td', { class: 'qty' }, [el('input', { class: 'qty', value: l.qty, inputmode: 'decimal', 'aria-label': 'Quantity on line ' + n, disabled: locked, oninput: function (e) { l.qty = e.target.value; drawSums(); } })]),
          el('td', { class: 'unit' }, [el('input', { class: 'unit', value: l.unit, maxlength: '12', placeholder: 'h', 'aria-label': 'Unit on line ' + n, disabled: locked, oninput: function (e) { l.unit = e.target.value; } })]),
          el('td', { class: 'price' }, [el('input', { class: 'price', value: l.price, inputmode: 'decimal', placeholder: '0.00', 'aria-label': 'Price on line ' + n, disabled: locked, oninput: function (e) { l.price = e.target.value; drawSums(); } })]),
          el('td', { class: 'n', text: money(Math.round((M.parseQty(l.qty) || 0) * amount(l.price))) }),
          el('td', {}, [locked ? null : el('button', { class: 'icon-btn', type: 'button', text: 'Remove', 'aria-label': 'Remove line ' + n, onclick: function () { lines.splice(i, 1); draw(); } })]),
        ]);
      }));
      drawSums();
    }
    function current() { return { lines: lines.map(function (l) { return { desc: l.desc, qty: M.parseQty(l.qty) === null ? l.qty : M.parseQty(l.qty), unit: l.unit, price: amount(l.price), taxable: l.taxable !== false, timeIds: l.timeIds }; }), discount: amount(f.discount.value), taxRate: Number(f.tax.value) || 0, payments: d.payments }; }
    function drawSums() {
      var t = M.totals(current());
      var r = function (label, v, cls) { return el('tr', { class: cls }, [el('th', { text: label }), el('td', { text: money(v) })]); };
      sums.replaceChildren(r('Subtotal', t.subtotal), t.discount ? r('Discount', -t.discount) : null, t.tax ? r(d.taxLabel + ' ' + f.tax.value + '%', t.tax) : null, r('Total', t.total, 'grand'), t.paid ? r('Paid', -t.paid) : null, t.paid ? r('Still owed', t.due, 'grand') : null);
      Array.prototype.forEach.call(rows.querySelectorAll('td.n'), function (cell, i) { var l = lines[i]; if (l) cell.textContent = money(Math.round((M.parseQty(l.qty) || 0) * amount(l.price))); });
    }
    [f.discount, f.tax].forEach(function (x) { x.addEventListener('input', drawSums); });
    draw();
    var body = function () { var c = current(); return { clientId: f.client.value, projectId: projects.value || null, title: f.title.value, issueDate: f.issue.value, dueDate: f.due.value || null, lines: c.lines, discount: c.discount, taxRate: f.tax.value || 0, notes: f.notes.value }; };
    var save = function (done) { var b = body(); if (d.status !== 'draft') delete b.clientId; return act('PUT', '/api/invoices/' + d.id, b, done); };
    var acts = [];
    if (!locked) acts.push(el('button', { class: 'btn', type: 'button', text: 'Save', onclick: function () { save('Saved.'); } }));
    if (d.status === 'draft') acts.push(el('button', { class: 'btn primary', type: 'button', id: 'i-send', text: 'Mark as sent', onclick: async function () {
      if (!(await save())) return;
      act('POST', '/api/invoices/' + d.id + '/send', {}, 'It\'s on ' + clientName(d.clientId) + '\'s portal now, ready to pay. Copy their portal link to send it.');
    } }));
    if (d.status === 'sent') acts.push(el('button', { class: 'btn', type: 'button', text: 'Void', onclick: function () { if (confirm('Void invoice ' + d.number + '? It stays in your list, marked void, and its hours can be invoiced again.')) act('POST', '/api/invoices/' + d.id + '/void', {}, 'Voided.'); } }));
    if (d.status === 'draft') acts.push(el('button', { class: 'btn danger', type: 'button', text: 'Delete', onclick: async function () { if (confirm('Delete this draft?') && (await act('DELETE', '/api/invoices/' + d.id, undefined, 'Deleted.'))) location.hash = '#/invoices'; } }));
    var t = M.totals(d);
    var payCard = null;
    if (d.status === 'sent' || d.status === 'paid') {
      var amt = el('input', { id: 'pay-amount', inputmode: 'decimal', value: plain(t.due) });
      var how = el('select', { id: 'pay-method' }, [['bank', 'Bank transfer'], ['card', 'Card'], ['cash', 'Cash'], ['check', 'Check'], ['other', 'Other']].map(function (o) { return el('option', { value: o[0], text: o[1] }); }));
      var when = el('input', { id: 'pay-date', type: 'date', value: S.today });
      payCard = el('div', { class: 'card' }, [el('h2', { text: 'Payments' }),
        d.payments.length ? el('ul', { class: 'list' }, d.payments.map(function (pm) { return el('li', {}, [el('div', { class: 'main' }, [el('b', { text: money(pm.amount) }), el('span', { class: 'sub', text: niceDate(pm.date) + ' · ' + ({ bank: 'bank transfer', card: 'card', cash: 'cash', check: 'check', other: 'other' })[pm.method] + (pm.method === 'card' && pm.ref ? ' through the portal' : '') })]), el('button', { class: 'icon-btn', type: 'button', text: 'Remove', 'aria-label': 'Remove the payment of ' + money(pm.amount), onclick: function () { if (confirm('Remove this payment? Only do this if it was recorded by mistake.')) act('DELETE', '/api/invoices/' + d.id + '/payments/' + pm.id, undefined, 'Removed.'); } })]); })) : el('p', { class: 'empty', text: 'No payments yet. Card payments made on the client\'s portal show here by themselves.' }),
        d.status === 'sent' ? el('form', { class: 'inline-add', onsubmit: function (e) { e.preventDefault(); act('POST', '/api/invoices/' + d.id + '/payments', { amount: amount(amt.value), method: how.value, date: when.value }, 'Payment recorded.'); } }, [field('Amount', amt), field('How', how), field('Date', when), el('button', { class: 'btn primary', type: 'submit', text: 'Record payment' })]) : null]);
    }
    var c = byId('clients', d.clientId);
    var note = d.status === 'draft' ? 'Only you can see a draft. Mark it as sent to put it on ' + clientName(d.clientId) + '\'s portal.'
      : st === 'late' ? 'Due ' + niceDate(d.dueDate) + ', ' + M.overdueDays(Object.assign({ kind: 'invoice' }, d), S.today) + ' days ago. ' + money(t.due) + ' still owed.'
      : d.status === 'sent' ? money(t.due) + ' owed, due ' + niceDate(d.dueDate) + '.' : d.status === 'paid' ? 'Paid in full on ' + niceDate(d.paidAt) + '.' : 'Voided on ' + niceDate(d.voidedAt) + '.';
    return el('div', {}, [head('Invoice ' + d.number, acts, ['Invoices', '#/invoices']),
      el('p', {}, [pill(st), ' ', note]),
      c && d.status !== 'draft' ? el('div', { class: 'portal-link' }, [el('code', { text: portalUrl(c) }), el('button', { class: 'btn small', type: 'button', text: 'Copy portal link', onclick: function () { copy(portalUrl(c), 'Portal link copied.'); } }), el('button', { class: 'btn small', type: 'button', text: 'See what they see', onclick: function () { previewPortal(c); } })]) : null,
      payCard,
      el('div', { class: 'card form' }, [el('div', { class: 'two' }, [field('Client', f.client), field('Project', projects)]), field('Title', f.title), el('div', { class: 'two' }, [field('Date', f.issue), field('Due', f.due)])]),
      el('div', { class: 'card' }, [el('h2', { text: 'Lines' }), el('table', { class: 'lines' }, [el('thead', {}, [el('tr', {}, [el('th', { text: 'Description' }), el('th', { text: 'Qty' }), el('th', { class: 'unit', text: 'Unit' }), el('th', { text: 'Price' }), el('th', { class: 'n', text: 'Amount' }), el('th')])]), rows]),
        locked ? null : el('button', { class: 'btn small', type: 'button', text: 'Add a line', onclick: function () { lines.push({ desc: '', qty: '1', unit: '', price: '', taxable: true }); draw(); } }),
        el('div', { class: 'two' }, [field('Discount', f.discount), field(d.taxLabel + ' %', f.tax)]), el('table', { class: 'sums' }, [sums])]),
      el('div', { class: 'card form' }, [field('Notes for the client', f.notes)]),
    ]);
  }

  /* ----- reports ----- */
  function viewReports() {
    var r = S.reports;
    var max = Math.max.apply(null, r.income.map(function (x) { return x.amount; }).concat([1]));
    var label = function (k) { try { return new Intl.DateTimeFormat(S.settings.locale, { month: 'short', timeZone: 'UTC' }).format(new Date(k + '-01T00:00:00Z')); } catch (e) { return k.slice(5); } };
    var chart = el('div', { class: 'chart', role: 'img', 'aria-label': 'Money in by month: ' + r.income.map(function (x) { return label(x.month) + ' ' + money(x.amount); }).join(', ') }, r.income.map(function (x, i) {
      var s = el('span', { title: label(x.month) + ': ' + money(x.amount) });
      s.style.height = Math.round((x.amount / max) * 100) + '%';
      return el('div', { class: 'col' + (i === r.income.length - 1 ? ' now' : '') }, [s]);
    }));
    var last12 = r.income.reduce(function (s, x) { return s + x.amount; }, 0);
    var hoursTable = r.hours.length ? el('table', {}, [el('thead', {}, [el('tr', {}, [el('th', { text: 'Project' }), el('th', { text: 'Client' }), el('th', { class: 'n', text: 'Last 30 days' }), el('th', { class: 'n', text: 'In all' }), el('th', { class: 'n', text: 'Not invoiced' })])]),
      el('tbody', {}, r.hours.map(function (h) { return el('tr', {}, [el('td', {}, [el('a', { href: '#/projects/' + h.projectId, text: h.name })]), el('td', { text: clientName(h.clientId) }), el('td', { class: 'n', text: hours(h.recent) }), el('td', { class: 'n', text: hours(h.all) }), el('td', { class: 'n', text: money(h.unbilled) })]); }))]) : el('p', { class: 'empty', text: 'No time logged yet.' });
    var byClient = S.clients.map(function (c) { return { c: c, paid: S.invoices.filter(function (d) { return d.clientId === c.id && d.status !== 'void'; }).reduce(function (s, d) { return s + M.totals(d).paid; }, 0) }; }).filter(function (x) { return x.paid; }).sort(function (a, b) { return b.paid - a.paid; });
    return el('div', {}, [head('Reports'),
      el('div', { class: 'grid' }, [
        el('div', { class: 'card stat good' }, [el('span', { class: 'mute', text: 'Paid to you in ' + S.today.slice(0, 4) }), el('div', { class: 'big', text: money(r.year) })]),
        el('div', { class: 'card stat' }, [el('span', { class: 'mute', text: 'Last 12 months' }), el('div', { class: 'big', text: money(last12) })]),
        el('div', { class: 'card stat' + (r.owed.late ? ' warn' : '') }, [el('span', { class: 'mute', text: 'Owed, of which late' }), el('div', { class: 'big', text: money(r.owed.open) }), el('span', { class: 'hint', text: money(r.owed.late) + ' late' })]),
      ]),
      el('div', { class: 'card' }, [el('h2', { text: 'Money in by month' }), chart, el('div', { class: 'months', 'aria-hidden': 'true' }, r.income.map(function (x) { return el('span', { text: label(x.month) }); }))]),
      el('div', { class: 'card' }, [el('h2', { text: 'Hours by project' }), hoursTable]),
      el('div', { class: 'card' }, [el('h2', { text: 'Paid by client, all time' }), byClient.length ? el('ul', { class: 'list' }, byClient.map(function (x) { return el('li', {}, [el('div', { class: 'main' }, [el('a', { href: '#/clients/' + x.c.id, text: x.c.name })]), el('span', { class: 'amt', text: money(x.paid) })]); })) : el('p', { class: 'empty', text: 'No payments yet.' })]),
    ]);
  }

  /* ----- settings ----- */
  function viewSettings() {
    var s = S.settings, st = s.studio;
    var i = function (id, v, attrs) { return el('input', Object.assign({ id: id, value: v === undefined || v === null ? '' : String(v) }, attrs || {})); };
    var f = {
      name: i('s-name', st.name, { maxlength: '120' }), email: i('s-email', st.email, { type: 'email', maxlength: '200' }), website: i('s-website', st.website, { maxlength: '200', placeholder: 'https://' }),
      address: el('textarea', { id: 's-address', rows: '2', maxlength: '300', value: st.address }), taxNumber: i('s-taxnumber', st.taxNumber, { maxlength: '60' }),
      accent: i('s-accent', s.accent, { type: 'color' }), currency: i('s-currency', s.currency, { maxlength: '3' }), locale: el('select', { id: 's-locale' }, ['en-US', 'en-GB', 'en-AU', 'en-CA', 'en-IN', 'de-DE', 'fr-FR', 'nl-NL', 'es-ES', 'it-IT', 'pt-BR', 'sv-SE', 'ja-JP'].map(function (l) { return el('option', { value: l, text: l, selected: l === s.locale }); })),
      rate: i('s-rate', plain(s.hourlyRate), { inputmode: 'decimal' }), taxLabel: i('s-taxlabel', s.taxLabel, { maxlength: '30' }), taxRate: i('s-taxrate', s.taxRate, { inputmode: 'decimal' }),
      terms: i('s-terms', s.termsDays, { inputmode: 'numeric' }), propDays: i('s-propdays', s.proposalDays, { inputmode: 'numeric' }), nextInv: i('s-nextinv', s.nextInvoice, { inputmode: 'numeric' }), nextProp: i('s-nextprop', s.nextProposal, { inputmode: 'numeric' }),
      pay: el('textarea', { id: 's-pay', rows: '3', maxlength: '1000', value: s.paymentInstructions, placeholder: 'Such as your bank details for transfers' }),
      stripe: i('s-stripe', '', { type: 'password', autocomplete: 'off', placeholder: s.hasStripe ? 'A key is saved. Paste a new one to change it.' : 'sk_live_… or rk_live_…', disabled: s.stripeFromServer }),
    };
    var save = el('form', { class: 'form', onsubmit: function (e) {
      e.preventDefault();
      var b = { studio: { name: f.name.value, email: f.email.value, website: f.website.value, address: f.address.value, taxNumber: f.taxNumber.value }, accent: f.accent.value, currency: f.currency.value, locale: f.locale.value, hourlyRate: amount(f.rate.value), taxLabel: f.taxLabel.value, taxRate: f.taxRate.value || 0, termsDays: Number(f.terms.value), proposalDays: Number(f.propDays.value), nextInvoice: Number(f.nextInv.value), nextProposal: Number(f.nextProp.value), paymentInstructions: f.pay.value };
      if (f.stripe.value.trim()) b.stripeKey = f.stripe.value.trim();
      act('PUT', '/api/settings', b, 'Saved.');
    } }, [
      el('div', { class: 'card form' }, [el('h2', { text: 'Your studio' }), el('p', { class: 'hint', text: 'Shown at the top and bottom of every client\'s portal.' }), el('div', { class: 'two' }, [field('Name', f.name), field('Email', f.email)]), el('div', { class: 'two' }, [field('Website', f.website), field('Tax or company number', f.taxNumber)]), field('Address', f.address), field('Portal colour', f.accent, 'Used for the buttons and progress bars your clients see')]),
      el('div', { class: 'card form' }, [el('h2', { text: 'Money' }), el('div', { class: 'three' }, [field('Currency', f.currency, 'Such as USD, GBP or EUR'), field('Number style', f.locale), field('Hourly rate', f.rate, 'For new projects')]), el('div', { class: 'three' }, [field('Tax name', f.taxLabel), field('Tax %', f.taxRate), field('Invoices due after', f.terms, 'Days')]), el('div', { class: 'three' }, [field('Proposals valid for', f.propDays, 'Days'), field('Next invoice number', f.nextInv), field('Next proposal number', f.nextProp)]),
        field('How to pay you', f.pay, 'Shown on each invoice in the portal')]),
      el('div', { class: 'card form' }, [el('h2', { text: 'Card payments' }), el('p', { class: 'mute', text: s.stripeFromServer ? 'Your Stripe key is set on the server.' : s.hasStripe ? 'Card payments are on' + (s.stripeTest ? ' with a test key, so no real money moves.' : '.') + ' Clients see a Pay by card button on each invoice.' : 'Add a Stripe secret key to let clients pay invoices by card from their portal. Stripe takes its fee; Selfmade takes nothing.' }), field('Stripe secret key', f.stripe, 'Kept on your server and never shown again')]),
      el('div', { class: 'row-acts' }, [el('button', { class: 'btn primary', type: 'submit', text: 'Save settings' })]),
    ]);
    return el('div', {}, [head('Settings', [S.setup.passwordSet && !DEMO ? el('button', { class: 'btn', type: 'button', text: 'Sign out', onclick: async function () { await api('POST', '/api/logout', {}); location.reload(); } }) : null]), save]);
  }

  /* ------------------------------------------------------------ routing */
  function parseRoute() {
    var h = location.hash.replace(/^#\/?/, '');
    var q = {};
    var at = h.indexOf('?');
    if (at >= 0) { h.slice(at + 1).split('&').forEach(function (kv) { var p = kv.split('='); q[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || ''); }); h = h.slice(0, at); }
    var parts = h.split('/');
    return { view: parts[0] || 'today', id: parts[1] || null, query: q };
  }
  function render() {
    if (!S) return;
    route = parseRoute();
    var v = route.view, id = route.id, out;
    var one = function (list, fn, back) { var x = byId(list, id); return x ? fn(x) : el('div', {}, [head('Not found', [], back), el('p', { class: 'mute', text: 'That isn\'t here any more.' })]); };
    if (v === 'clients') out = id ? one('clients', viewClient, ['Clients', '#/clients']) : viewClients();
    else if (v === 'proposals') out = id === 'new' ? (S.clients.length ? newForm('proposal', '/api/proposals', { key: 'title', label: 'Title', placeholder: 'Such as Lumen Coffee rebrand' }) : needClient('proposal')) : id ? one('proposals', viewProposal, ['Proposals', '#/proposals']) : viewProposals();
    else if (v === 'projects') out = id === 'new' ? (S.clients.length ? newForm('project', '/api/projects', { key: 'name', label: 'Name', placeholder: 'Such as Website refresh' }) : needClient('project')) : id ? one('projects', viewProject, ['Projects', '#/projects']) : viewProjects();
    else if (v === 'invoices') out = id === 'new' ? (S.clients.length ? newForm('invoice', '/api/invoices', { key: 'title', label: 'Title', placeholder: 'Such as Website, March' }) : needClient('invoice')) : id ? one('invoices', viewInvoice, ['Invoices', '#/invoices']) : viewInvoices();
    else if (v === 'reports') out = viewReports();
    else if (v === 'settings') out = viewSettings();
    else { v = 'today'; out = viewToday(); }
    var main = $('main');
    var same = render.last === location.hash;
    var y = window.scrollY;
    main.replaceChildren(out);
    Array.prototype.forEach.call(document.querySelectorAll('[data-nav]'), function (a) { if (a.getAttribute('data-nav') === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    $('studio-name').textContent = S.settings.studio.name;
    document.title = (out.querySelector('h1') ? out.querySelector('h1').textContent + ' · ' : '') + 'Selfmade';
    if (same) window.scrollTo(0, y); else { window.scrollTo(0, 0); main.focus({ preventScroll: true }); }
    render.last = location.hash;
  }

  /* ------------------------------------------------------------ start */
  function showLogin(passwordSet) {
    $('shell').hidden = true;
    $('login').hidden = false;
    if (passwordSet === false) $('login-error').textContent = 'Selfmade only opens on the computer it runs on until you set SELFMADE_PASSWORD. See the README.';
  }
  $('login-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    var res = await fetch('/api/login', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Selfmade': '1' }, body: JSON.stringify({ password: $('login-password').value }) });
    var data = {};
    try { data = await res.json(); } catch (err) { /* not JSON */ }
    if (!res.ok) { $('login-error').textContent = data.error || 'That didn\'t work.'; return; }
    location.reload();
  });
  $('preview-close').addEventListener('click', function () { $('portal-preview').close(); });
  window.addEventListener('hashchange', render);
  (async function start() {
    if (DEMO) $('demo-bar').hidden = false;
    try { await api('GET', '/api/state'); } catch (e) { return; }
    $('login').hidden = true;
    $('shell').hidden = false;
    render();
  })();
})();
