import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAmount, parseQty, totals, lineTotal, formatMoney, plainAmount, minorDigits, overdueDays, addDays } from '../src/money.js';

test('amounts people type become whole cents', () => {
  assert.equal(parseAmount('12.50'), 1250);
  assert.equal(parseAmount('$1,234.5'), 123450);
  assert.equal(parseAmount('1,234'), 123400, 'a comma before three digits is a thousands separator');
  assert.equal(parseAmount('12,50', 'EUR'), 1250, 'a comma before two digits is the decimal point');
  assert.equal(parseAmount('1.234,56', 'EUR'), 123456);
  assert.equal(parseAmount('65'), 6500);
  assert.equal(parseAmount('0.1'), 10);
  assert.equal(parseAmount('1500', 'JPY'), 1500);
  assert.equal(parseAmount('abc'), null);
  assert.equal(parseAmount(''), null);
  assert.equal(minorDigits('JPY'), 0);
  assert.equal(minorDigits('KWD'), 3);
});

test('quantities keep up to three decimals', () => {
  assert.equal(parseQty('1.5'), 1.5);
  assert.equal(parseQty('2,25'), 2.25);
  assert.equal(parseQty('0.3333'), 0.333);
  assert.equal(parseQty('-1'), null);
  assert.equal(parseQty('x'), null);
});

test('line totals and tax round half up, once', () => {
  assert.equal(lineTotal({ qty: 6, price: 6500 }), 39000);
  assert.equal(lineTotal({ qty: 0.333, price: 1000 }), 333);
  assert.equal(lineTotal({ qty: 1.5, price: 333 }), 500, '499.5 rounds up');
  const t = totals({ taxRate: 8, lines: [{ qty: 6, price: 6500 }, { qty: 4, price: 1200 }, { qty: 1, price: 6000 }] });
  assert.deepEqual(t, { subtotal: 49800, discount: 0, taxable: 49800, tax: 3984, total: 53784, paid: 0, due: 53784 }, 'the example on the website: $537.84');
  // 8.25% of 10.10 is 0.83325, which rounds to 0.83
  assert.equal(totals({ taxRate: 8.25, lines: [{ qty: 1, price: 1010 }] }).tax, 83);
  // tax is rounded on the total, not per line: 3 x 8% of 0.10 is 0.024 -> 0.02, not 3 x 0.01
  assert.equal(totals({ taxRate: 8, lines: [{ qty: 1, price: 10 }, { qty: 1, price: 10 }, { qty: 1, price: 10 }] }).tax, 2);
});

test('untaxed lines and discounts', () => {
  const t = totals({ taxRate: 10, discount: 2000, lines: [{ qty: 1, price: 10000, taxable: true }, { qty: 1, price: 10000, taxable: false }] });
  assert.equal(t.subtotal, 20000);
  assert.equal(t.discount, 2000);
  assert.equal(t.taxable, 9000, 'half the discount comes off the taxable half');
  assert.equal(t.tax, 900);
  assert.equal(t.total, 18900);
  assert.equal(totals({ discount: 99999, lines: [{ qty: 1, price: 500 }] }).total, 0, 'a discount can\'t make the total negative');
});

test('payments reduce what is owed', () => {
  const t = totals({ lines: [{ qty: 1, price: 10000 }], payments: [{ amount: 4000 }, { amount: 1000 }] });
  assert.equal(t.paid, 5000);
  assert.equal(t.due, 5000);
});

test('money is shown in the business\'s own style', () => {
  assert.equal(formatMoney(53784, 'USD', 'en-US'), '$537.84');
  assert.equal(formatMoney(150000, 'JPY', 'ja-JP'), '￥150,000');
  assert.match(formatMoney(123456, 'EUR', 'de-DE'), /^1\.234,56\s€$/);
  assert.equal(plainAmount(53784, 'USD'), '537.84');
  assert.equal(plainAmount(5, 'USD'), '0.05');
  assert.equal(plainAmount(-5, 'USD'), '-0.05');
  assert.equal(plainAmount(1500, 'JPY'), '1500');
});

test('overdue days', () => {
  const inv = { kind: 'invoice', status: 'sent', dueDate: '2027-03-01' };
  assert.equal(overdueDays(inv, '2027-03-05'), 4);
  assert.equal(overdueDays(inv, '2027-03-01'), 0);
  assert.equal(overdueDays({ ...inv, status: 'paid' }, '2027-03-05'), 0);
  assert.equal(addDays('2027-02-27', 2), '2027-03-01');
});
