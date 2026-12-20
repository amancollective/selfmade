// Card payments through the business's own Stripe account, with Stripe Checkout.
// Selfmade never sees card details: the customer pays on Stripe's page and comes back.
// Docs: https://docs.stripe.com/api/checkout/sessions

export class StripeError extends Error {}

function form(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') form(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

async function call({ key, apiBase = 'https://api.stripe.com', fetch: doFetch = fetch }, method, path, body) {
  let res;
  try {
    res = await doFetch(apiBase + path, {
      method,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Version': '2024-06-20' },
      body: body ? form(body).toString() : undefined,
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new StripeError('Selfmade couldn\'t reach Stripe. Try again in a minute.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) throw new StripeError('Stripe didn\'t accept the key in Settings.');
    throw new StripeError(`Stripe said: ${String(data?.error?.message ?? `error ${res.status}`).slice(0, 200)}`);
  }
  return data;
}

/** Starts a payment for what's still owed on an invoice. */
export async function createCheckout(opts, { amount, currency, invoice, business, email, successUrl, cancelUrl }) {
  const s = await call(opts, 'POST', '/v1/checkout/sessions', {
    mode: 'payment',
    success_url: successUrl,
    cancel_url: cancelUrl,
    client_reference_id: invoice.id,
    customer_email: email || undefined,
    metadata: { selfmade_invoice: invoice.id, invoice_number: invoice.number },
    payment_intent_data: { description: `Invoice ${invoice.number}${business ? ` from ${business}` : ''}`.slice(0, 300), metadata: { selfmade_invoice: invoice.id } },
    line_items: { 0: { quantity: 1, price_data: { currency: currency.toLowerCase(), unit_amount: amount, product_data: { name: `Invoice ${invoice.number}${invoice.title ? `: ${invoice.title}` : ''}`.slice(0, 250) } } } },
  });
  if (!s.url || !/^https:\/\/checkout\.stripe\.com\//.test(s.url)) throw new StripeError('Stripe didn\'t send back a payment page.');
  return { id: s.id, url: s.url };
}

/** Looks the payment up at Stripe, so a paid invoice is only marked paid when Stripe says so. */
export async function getCheckout(opts, id) {
  if (!/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(String(id))) throw new StripeError('That isn\'t a Stripe payment.');
  const s = await call(opts, 'GET', `/v1/checkout/sessions/${encodeURIComponent(id)}`);
  return { id: s.id, paid: s.payment_status === 'paid', amount: s.amount_total, currency: String(s.currency ?? '').toUpperCase(), invoiceId: s.metadata?.selfmade_invoice ?? s.client_reference_id ?? null, paymentIntent: s.payment_intent ?? null };
}
