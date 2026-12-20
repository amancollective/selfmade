// Simple reports: money in by month, what's owed, and hours by project.
import { totals, overdueDays, addDays } from './money.js';

/** Payments received in each of the last `months` months, oldest first. */
export function incomeByMonth(invoices, today, months = 12) {
  const keys = [];
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7));
  for (let i = 0; i < months; i++) { keys.unshift(`${y}-${String(m).padStart(2, '0')}`); m--; if (!m) { m = 12; y--; } }
  const sums = Object.fromEntries(keys.map((k) => [k, 0]));
  for (const inv of invoices) {
    if (inv.status === 'void') continue;
    for (const p of inv.payments ?? []) { const k = p.date.slice(0, 7); if (k in sums) sums[k] += p.amount; }
  }
  return keys.map((k) => ({ month: k, amount: sums[k] }));
}

export function owed(invoices, today) {
  let open = 0, late = 0, lateCount = 0;
  for (const inv of invoices) {
    if (inv.status !== 'sent') continue;
    const due = totals(inv).due;
    open += due;
    if (overdueDays({ ...inv, kind: 'invoice' }, today)) { late += due; lateCount++; }
  }
  return { open, late, lateCount };
}

/** Hours on each project: in the last 30 days, in all, and the value of time not invoiced yet. */
export function hoursByProject(projects, today) {
  const since = addDays(today, -29);
  return projects.map((p) => {
    const recent = p.time.filter((t) => t.date >= since && t.date <= today).reduce((s, t) => s + t.hours, 0);
    const all = p.time.reduce((s, t) => s + t.hours, 0);
    const unbilled = p.time.filter((t) => !t.invoiceId).reduce((s, t) => s + Math.round(t.hours * t.rate), 0);
    return { projectId: p.id, name: p.name, clientId: p.clientId, recent: Math.round(recent * 100) / 100, all: Math.round(all * 100) / 100, unbilled };
  }).filter((r) => r.all > 0).sort((a, b) => b.recent - a.recent || b.all - a.all);
}

export function yearTotal(invoices, today) {
  const year = today.slice(0, 4);
  return invoices.filter((i) => i.status !== 'void').flatMap((i) => i.payments ?? []).filter((p) => p.date.startsWith(year)).reduce((s, p) => s + p.amount, 0);
}
