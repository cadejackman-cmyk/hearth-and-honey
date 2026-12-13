import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  OCCASIONS, TERMS_VERSION, isRush, minOrderDate, formatDate, formatUtahTime, validateOrder, buildOrderMail, normalizeOrder, utahToday,
} from '../../assets/js/order-core.js';

const today = new Date(2026, 8, 6); // Sunday, September 6, 2026 (local time)
const good = {
  occasion: 'celebration', quantity: '2 dozen', date: '2026-09-12', fulfillment: 'pickup', address: '', notes: 'About 20 people',
  name: 'Sam Lee', email: 'sam@example.com', phone: '', consentContact: true, agreeTerms: true,
};

test('occasions: the why comes first, with a catch-all', () => {
  assert.deepEqual(Object.keys(OCCASIONS), ['home', 'celebration', 'holiday', 'work', 'gift', 'other']);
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

test('formatUtahTime shows Utah time for the consent record', () => {
  assert.match(formatUtahTime(new Date(Date.UTC(2026, 11, 13, 10, 45))), /December 13, 2026.*3:45\sAM MST/);
});

test('validateOrder accepts complete pickup and delivery inquiries', () => {
  assert.deepEqual(validateOrder(good, today), {});
  assert.deepEqual(validateOrder({ ...good, fulfillment: 'delivery', address: '123 Main St, Lehi' }, today), {});
  assert.deepEqual(validateOrder({ ...good, notes: '', phone: '801-555-0100' }, today), {});
});

test('validateOrder flags every missing required answer, and nothing optional', () => {
  const errors = validateOrder({}, today);
  assert.deepEqual(Object.keys(errors).sort(), ['agreeTerms', 'consentContact', 'date', 'email', 'fulfillment', 'name', 'occasion', 'quantity']);
});

test('quantity is free text: required, trimmed, and capped at 100 characters', () => {
  assert.equal(normalizeOrder({ ...good, quantity: '  enough for 30 people ' }).quantity, 'enough for 30 people');
  assert.match(validateOrder({ ...good, quantity: '   ' }, today).quantity, /how many rolls/);
  assert.match(validateOrder({ ...good, quantity: 'x'.repeat(101) }, today).quantity, /under 100/);
  assert.deepEqual(validateOrder({ ...good, quantity: 'x'.repeat(100) }, today), {});
});

test('a long quantity is shortened in the subject but kept whole in the body', () => {
  const q = 'two dozen please, plus a few extra for the neighbors next door';
  const m = buildOrderMail({ ...good, quantity: q }, { today });
  assert.match(m.subject, /^Order inquiry: two dozen please, plus a few extra for t…, /);
  assert.match(m.body, new RegExp(`Rolls wanted: ${q}`));
});

test('an unknown occasion is rejected', () => {
  assert.match(validateOrder({ ...good, occasion: 'resale' }, today).occasion, /what the rolls are for/);
});

test('both consents are required and must be real checks, not any truthy value', () => {
  assert.ok(validateOrder({ ...good, consentContact: false }, today).consentContact);
  assert.ok(validateOrder({ ...good, agreeTerms: 'maybe' }, today).agreeTerms);
  assert.deepEqual(validateOrder({ ...good, consentContact: 'yes', agreeTerms: 'on' }, today), {});
});

test('delivery needs an address', () => {
  assert.match(validateOrder({ ...good, fulfillment: 'delivery', address: '' }, today).address, /delivery address/);
});

test('past days and today are refused; tomorrow is the earliest', () => {
  assert.match(validateOrder({ ...good, date: '2026-09-06' }, today).date, /Monday, September 7, 2026 or later/);
  assert.match(validateOrder({ ...good, date: '2020-01-01' }, today).date, /or later/);
});

test('a day inside the notice window is a rush request that must be acknowledged', () => {
  assert.equal(isRush('2026-09-07', today), true);
  assert.equal(isRush('2026-09-08', today), false);
  assert.equal(isRush('2026-09-06', today), false, 'today is refused, not a rush');
  const errors = validateOrder({ ...good, date: '2026-09-07' }, today);
  assert.equal(errors.date, undefined);
  assert.match(errors.rush, /rush request/);
  assert.deepEqual(validateOrder({ ...good, date: '2026-09-07', rush: true }, today), {});
});

test('a rush inquiry is flagged in the subject and body', () => {
  const m = buildOrderMail({ ...good, date: '2026-09-07', rush: true }, { receivedAt: new Date(2026, 8, 6, 12), today });
  assert.match(m.subject, /^RUSH Order inquiry:/);
  assert.match(m.body, /RUSH REQUEST: less than 2 days' notice/);
  assert.doesNotMatch(buildOrderMail(good, { today }).subject, /RUSH/);
});

test('bad email and bad phone are rejected', () => {
  const errors = validateOrder({ ...good, email: 'sam@', phone: 'call me' }, today);
  assert.match(errors.email, /typo/);
  assert.match(errors.phone, /digits/);
});

test('buildOrderMail composes subject, body, and the consent record', () => {
  const at = new Date(Date.UTC(2026, 8, 6, 18, 5));
  const m = buildOrderMail({ ...good, fulfillment: 'delivery', address: '123 Main St\nLehi', phone: '801-555-0100' }, { receivedAt: at });
  assert.equal(m.subject, 'Order inquiry: 2 dozen, Birthday or celebration, delivery on Saturday, September 12, 2026 (Sam Lee)');
  assert.match(m.body, /Occasion: Birthday or celebration/);
  assert.match(m.body, /Delivery address: 123 Main St Lehi/);
  assert.match(m.body, /Details from the customer:\nAbout 20 people/);
  assert.match(m.body, /Phone: 801-555-0100/);
  assert.match(m.body, /Rolls wanted: 2 dozen\n/);
  assert.match(m.body, /number of rolls \(\$4\.49 per roll, \$31\.99 per dozen, half-dozen minimum, plus the delivery fee\)/);
  assert.match(m.body, /by email, phone call, or text message/);
  assert.ok(m.body.includes(`Terms of Use (version of ${TERMS_VERSION})`));
  assert.match(m.body, /Submitted Sunday, September 6, 2026 at 12:05\sPM MDT/);
});

test('buildOrderMail keeps the subject on one line and omits blank optional fields', () => {
  const m = buildOrderMail({ ...good, name: 'Sam\r\nBcc: x@y.z', notes: '' });
  assert.doesNotMatch(m.subject, /[\r\n]/);
  assert.doesNotMatch(m.body, /Phone:|Delivery address:|phone call/);
  assert.match(m.body, /Details from the customer:\n\(none\)/);
});
