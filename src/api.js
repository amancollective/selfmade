/* The app's JSON API, apart from sign-in and files. The server uses it, and so does the demo
   on GitHub Pages, which runs this same code in the browser with a pretend disk. */
import { InputError, MAX_FILE } from './store.js';
import { incomeByMonth, owed, hoursByProject, yearTotal } from './reports.js';

const ID = '([a-f0-9]{12})';
const R = (s) => new RegExp(`^${s.replace(/:id/g, ID)}$`);

export function appState(store, today, extra = {}) {
  const c = store.config;
  const key = extra.stripeKey ?? c.stripeKey ?? '';
  return {
    today,
    clients: store.clients, proposals: store.proposals, projects: store.projects, invoices: store.invoices,
    reports: { income: incomeByMonth(store.invoices, today, 12), owed: owed(store.invoices, today), hours: hoursByProject(store.projects, today), year: yearTotal(store.invoices, today) },
    settings: {
      studio: c.studio, accent: c.accent, currency: c.currency, locale: c.locale, taxRate: c.taxRate, taxLabel: c.taxLabel, termsDays: c.termsDays, proposalDays: c.proposalDays,
      hourlyRate: c.hourlyRate, paymentInstructions: c.paymentInstructions, nextInvoice: c.nextInvoice, nextProposal: c.nextProposal,
      hasStripe: Boolean(key), stripeFromServer: Boolean(extra.stripeFromServer), stripeTest: /^(sk|rk)_test_/.test(key),
    },
    publicUrl: extra.publicUrl ?? '',
    setup: { passwordSet: Boolean(extra.passwordSet), maxFile: MAX_FILE },
  };
}

/** Runs one API call. Returns { status, data } with data merged over the app's state, or null if no route matches. */
export function handle(store, method, route, body, today) {
  let m;
  const is = (verb, pattern) => method === verb && (m = route.match(R(pattern)));
  const ok = (status = 200, data = {}) => ({ status, data });
  const b = body ?? {};

  if (is('PUT', '/api/settings')) { store.setSettings(b); return ok(); }

  if (is('POST', '/api/clients')) return ok(201, { id: store.addClient(b).id });
  if (is('PUT', '/api/clients/:id')) { store.updateClient(m[1], b); return ok(); }
  if (is('DELETE', '/api/clients/:id')) { store.deleteClient(m[1]); return ok(); }
  if (is('POST', '/api/clients/:id/portal-link')) { store.newPortalLink(m[1]); return ok(); }

  if (is('POST', '/api/proposals')) return ok(201, { id: store.addProposal(b, today).id });
  if (is('PUT', '/api/proposals/:id')) { store.updateProposal(m[1], b); return ok(); }
  if (is('DELETE', '/api/proposals/:id')) { store.deleteProposal(m[1]); return ok(); }
  if (is('POST', '/api/proposals/:id/send')) { store.sendProposal(m[1]); return ok(); }
  if (is('POST', '/api/proposals/:id/accept')) return ok(200, { projectId: store.acceptProposal(m[1], 'you', today).id });
  if (is('POST', '/api/proposals/:id/decline')) { store.declineProposal(m[1]); return ok(); }

  if (is('POST', '/api/projects')) return ok(201, { id: store.addProject(b).id });
  if (is('PUT', '/api/projects/:id')) { store.updateProject(m[1], b); return ok(); }
  if (is('DELETE', '/api/projects/:id')) { store.deleteProject(m[1]); return ok(); }
  if (is('POST', '/api/projects/:id/tasks')) { store.addTask(m[1], b); return ok(201); }
  if (is('PUT', '/api/projects/:id/tasks/:id')) { store.updateTask(m[1], m[2], b); return ok(); }
  if (is('DELETE', '/api/projects/:id/tasks/:id')) { store.deleteTask(m[1], m[2]); return ok(); }
  if (is('POST', '/api/projects/:id/time')) { store.addTime(m[1], b, today); return ok(201); }
  if (is('DELETE', '/api/projects/:id/time/:id')) { store.deleteTime(m[1], m[2]); return ok(); }
  if (is('POST', '/api/projects/:id/invoice')) return ok(201, { id: store.invoiceForProject(m[1], b, today).id });

  if ((m = route.match(/^\/api\/files\/([a-f0-9]{24})$/))) {
    if (method === 'PUT') { store.updateFile(m[1], b); return ok(); }
    if (method === 'DELETE') { store.deleteFile(m[1]); return ok(); }
  }

  if (is('POST', '/api/invoices')) return ok(201, { id: store.addInvoice(b, today).id });
  if (is('PUT', '/api/invoices/:id')) { store.updateInvoice(m[1], b); return ok(); }
  if (is('DELETE', '/api/invoices/:id')) { store.deleteInvoice(m[1]); return ok(); }
  if (is('POST', '/api/invoices/:id/send')) { store.sendInvoice(m[1]); return ok(); }
  if (is('POST', '/api/invoices/:id/void')) { store.voidInvoice(m[1]); return ok(); }
  if (is('POST', '/api/invoices/:id/payments')) { store.addPayment(m[1], b, today); return ok(); }
  if (is('DELETE', '/api/invoices/:id/payments/:id')) { store.removePayment(m[1], m[2]); return ok(); }
  return null;
}

export { InputError };
