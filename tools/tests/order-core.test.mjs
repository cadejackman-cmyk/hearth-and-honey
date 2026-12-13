import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  QUANTITIES, minOrderDate, formatDate, validateOrder, buildOrderMail, priceCents, formatMoney, quantityLabel, utahToday,
} from '../../assets/js/order-core.js';

const today = new Date(2026, 8, 6); // Sunday, September 6, 2026 (local time)
const good = {
  name: 'Sam Lee', email: 'sam@example.com', phone: '', quantity: '12', fulfillment: 'pickup', address: '',
  date: '2026-09-12', instagram: '@samlee', notes: 'Birthday!', agree: true,
};

test('quantities are half-dozen steps from 6 to 72', () => {
  assert.deepEqual(QUANTITIES, [6, 12, 18, 24, 30, 36, 42, 48, 54, 60, 66, 72]);
});

test('pricing: $4.49 a roll, $31.99 a dozen', () => {
  assert.equal(formatMoney(priceCents(6)), '$26.94');
  assert.equal(formatMoney(priceCents(12)), '$31.99');
  assert.equal(formatMoney(priceCents(18)), '$58.93');
  assert.equal(formatMoney(priceCents(24)), '$63.98');
  assert.equal(formatMoney(priceCents(72)), '$191.94');
});

test('quantity labels', () => {
  assert.equal(quantityLabel(6), 'Half dozen (6 rolls)');
  assert.equal(quantityLabel(12), '1 dozen (12 rolls)');
  assert.equal(quantityLabel(30), '2½ dozen (30 rolls)');
});

test('minOrderDate adds the lead time in local time and rolls over months', () => {
  assert.equal(minOrderDate(today, 2), '2026-09-08');
  assert.equal(minOrderDate(new Date(2026, 11, 31), 2), '2027-01-02');
});

test('utahToday uses the Utah calendar date, not UTC', () => {
  // 03:30 UTC on Dec 13 is still the evening of Dec 12 in Utah (UTC-7).
  const d = utahToday(new Date(Date.UTC(2026, 11, 13, 3, 30)));
  assert.deepEqual([d.getFullYear(), d.getMonth(), d.getDate()], [2026, 11, 12]);
});

test('formatDate renders a local date without timezone drift', () => {
  assert.equal(formatDate('2026-09-12'), 'Saturday, September 12, 2026');
});

test('validateOrder accepts complete pickup and delivery orders', () => {
  assert.deepEqual(validateOrder(good, today), {});
  assert.deepEqual(validateOrder({ ...good, fulfillment: 'delivery', address: '123 Main St, Lehi' }, today), {});
});

test('validateOrder flags every missing required field', () => {
  const errors = validateOrder({}, today);
  assert.deepEqual(Object.keys(errors).sort(), ['agree', 'date', 'email', 'fulfillment', 'name', 'quantity']);
});

test('single rolls, odd quantities, and over-limit quantities are rejected', () => {
  for (const q of ['1', '5', '7', '13', '78', '12.5', 'abc']) {
    assert.match(validateOrder({ ...good, quantity: q }, today).quantity, /half dozen/, q);
  }
});

test('delivery needs an address', () => {
  assert.match(validateOrder({ ...good, fulfillment: 'delivery', address: '' }, today).address, /delivery address/);
});

test('a too-soon date points to rush orders', () => {
  const errors = validateOrder({ ...good, date: '2026-09-07' }, today);
  assert.match(errors.date, /September 8, 2026/);
  assert.match(errors.date, /rush order/);
});

test('bad email and bad phone are rejected', () => {
  const errors = validateOrder({ ...good, email: 'sam@', phone: 'call me' }, today);
  assert.match(errors.email, /typo/);
  assert.match(errors.phone, /digits/);
});

test('buildOrderMail composes subject and body', () => {
  const m = buildOrderMail({ ...good, fulfillment: 'delivery', address: '123 Main St\nLehi', phone: '801-555-0100' });
  assert.equal(m.subject, 'Order request: 1 dozen (12 rolls) for delivery on Saturday, September 12, 2026 (Sam Lee)');
  assert.match(m.body, /Quantity: 1 dozen \(12 rolls\)/);
  assert.match(m.body, /Price shown on the site: \$31\.99 plus a delivery fee/);
  assert.match(m.body, /Delivery address: 123 Main St Lehi/);
  assert.match(m.body, /Phone: 801-555-0100/);
  assert.match(m.body, /Instagram: @samlee/);
  assert.match(m.body, /Notes:\nBirthday!/);
});

test('buildOrderMail keeps the subject on one line and omits blank optional fields', () => {
  const m = buildOrderMail({ ...good, name: 'Sam\r\nBcc: x@y.z', instagram: '', notes: '' });
  assert.doesNotMatch(m.subject, /[\r\n]/);
  assert.doesNotMatch(m.body, /Instagram:|Phone:|Delivery address:/);
  assert.match(m.body, /Notes:\n\(none\)/);
});
