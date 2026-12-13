// Inquiry rules shared by the browser (assets/js/order.js) and the server (functions/api/order.js).
// No DOM and no network here, so Node can unit-test it (tools/tests). Change a rule once, here,
// and the form, the server check, and the email all follow.
//
// The form is an order *inquiry*: the customer tells us the occasion, roughly how many rolls (free
// text), the day, pickup or delivery, and how to reach them. Megan replies to confirm the count, the
// total, and payment.

export const ORDER_EMAIL = 'orders@hearthhoneybakery.com';
export const PRODUCT = 'Cinnamon Rolls';
export const LEAD_DAYS = 2; // Required notice in days. Policies, FAQ, and menu copy state the same number.
// Earliest day the form accepts at all. Days from here up to LEAD_DAYS are rush requests (extra fee,
// confirmed only if Megan can fit them in); the customer must tick a box acknowledging that.
export const RUSH_MIN_DAYS = 1;
export const NOTES_MAX = 2000;
export const QUANTITY_MAX = 100;
// Date of the Terms of Use / Privacy wording the customer agrees to. Keep in step with the
// "Last updated" date on /policies/ so each inquiry email records which version was accepted.
export const TERMS_VERSION = 'December 13, 2026';
export const PRICING_NOTE = '$4.49 per roll, $31.99 per dozen, half-dozen minimum';

/** Why the customer is ordering. Keys are what the form sends; labels are what people read. */
export const OCCASIONS = {
  home: 'A treat for home',
  celebration: 'Birthday or celebration',
  holiday: 'Holiday or family gathering',
  work: 'Work, school, or team event',
  gift: 'A gift for someone',
  other: 'Something else',
};
export const FULFILLMENT = { pickup: 'Pickup', delivery: 'Delivery' };

const pad = (n) => String(n).padStart(2, '0');

/**
 * Today's calendar date in Utah, as a local Date at midnight. The server runs in UTC, so
 * "today" must be worked out in America/Denver or evening inquiries would be judged a day late.
 */
export function utahToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Denver', year: 'numeric', month: 'numeric', day: 'numeric' })
    .formatToParts(now)
    .reduce((acc, p) => ({ ...acc, [p.type]: Number(p.value) }), {});
  return new Date(parts.year, parts.month - 1, parts.day);
}

/** Local-date ISO string (YYYY-MM-DD) for `today` plus `leadDays`. */
export function minOrderDate(today = utahToday(), leadDays = LEAD_DAYS) {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + leadDays);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** True when the day is allowed but sooner than the required notice, so the inquiry is a rush request. */
export function isRush(date, today = utahToday()) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= minOrderDate(today, RUSH_MIN_DAYS) && date < minOrderDate(today);
}

/** 'YYYY-MM-DD' -> 'Saturday, September 12, 2026', parsed as a local date so it never shifts a day. */
export function formatDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

/** A moment in Utah time, for the consent record: 'Sunday, December 13, 2026 at 3:45 AM MST'. */
export function formatUtahTime(when = new Date()) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Denver', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format(when);
}

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const yes = (v) => v === true || v === 'yes' || v === 'on';

/** Trims every field and keeps only the ones the inquiry uses. Anything else sent is dropped. */
export function normalizeOrder(f = {}) {
  return {
    occasion: str(f.occasion),
    quantity: str(f.quantity),
    date: str(f.date),
    rush: yes(f.rush),
    fulfillment: str(f.fulfillment),
    address: str(f.address),
    notes: str(f.notes),
    name: str(f.name),
    email: str(f.email),
    phone: str(f.phone),
    consentContact: yes(f.consentContact),
    agreeTerms: yes(f.agreeTerms),
  };
}

/** Returns { field: message } for every problem. An empty object means the inquiry is valid. */
export function validateOrder(raw, today = utahToday()) {
  const f = normalizeOrder(raw);
  const errors = {};
  if (!OCCASIONS[f.occasion]) errors.occasion = 'Please choose what the rolls are for.';
  if (!f.quantity) errors.quantity = 'Please tell us how many rolls you would like, for example "1 dozen".';
  else if (f.quantity.length > QUANTITY_MAX) errors.quantity = `Please keep this under ${QUANTITY_MAX} characters.`;
  if (!f.date) errors.date = 'Please pick the day you’d like your rolls.';
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) errors.date = 'Please enter the date as YYYY-MM-DD.';
  else if (f.date < minOrderDate(today, RUSH_MIN_DAYS)) errors.date = `Please choose ${formatDate(minOrderDate(today, RUSH_MIN_DAYS))} or later.`;
  else if (isRush(f.date, today) && !f.rush) errors.rush = `That day is less than ${LEAD_DAYS} days away, so it is a rush request. Please tick the box to confirm you understand the rush fee, or choose ${formatDate(minOrderDate(today))} or later.`;
  if (!FULFILLMENT[f.fulfillment]) errors.fulfillment = 'Please choose pickup or delivery.';
  else if (f.fulfillment === 'delivery' && f.address.length < 8) errors.address = 'Please enter the delivery address, including the city.';
  if (f.address.length > 300) errors.address = 'Please shorten the address to 300 characters or fewer.';
  if (f.notes.length > NOTES_MAX) errors.notes = `Please keep this under ${NOTES_MAX} characters.`;
  if (!f.name) errors.name = 'Please tell us your name.';
  else if (f.name.length > 100) errors.name = 'Please shorten your name to 100 characters or fewer.';
  if (!f.email) errors.email = 'Please add your email so we can reply.';
  else if (f.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) errors.email = 'That email doesn’t look right. Check for a typo?';
  if (f.phone && !/^[0-9()+.\-\s]{7,20}$/.test(f.phone)) errors.phone = 'Please enter a phone number using digits, or leave it blank.';
  if (!f.consentContact) errors.consentContact = 'Please agree that we may contact you about this inquiry, so we can reply.';
  if (!f.agreeTerms) errors.agreeTerms = 'Please agree to the Terms of Use to send your inquiry.';
  return errors;
}

/**
 * Builds the email Megan receives from a validated inquiry. Plain text; the server escapes it for HTML.
 * `receivedAt` is when the server accepted it, recorded with the customer's consent.
 */
export function buildOrderMail(raw, { receivedAt = new Date(), today = utahToday(receivedAt) } = {}) {
  const f = normalizeOrder(raw);
  const rush = isRush(f.date, today);
  const when = formatDate(f.date);
  const oneLine = (s) => s.replace(/[\r\n]+/g, ' ');
  const how = FULFILLMENT[f.fulfillment];
  const subject = oneLine(`${rush ? 'RUSH ' : ''}Order inquiry: ${f.quantity.length > 40 ? `${f.quantity.slice(0, 40)}…` : f.quantity}, ${OCCASIONS[f.occasion]}, ${how.toLowerCase()} on ${when} (${f.name})`);
  const lines = [
    'New order inquiry from hearthhoneybakery.com',
    '',
    `Occasion: ${OCCASIONS[f.occasion]}`,
    `Rolls wanted: ${oneLine(f.quantity)}`,
    `Date wanted: ${when}`,
    rush ? `RUSH REQUEST: less than ${LEAD_DAYS} days' notice. The customer acknowledged the additional rush fee and that it is not confirmed until you reply.` : null,
    `Pickup or delivery: ${how}`,
    f.fulfillment === 'delivery' ? `Delivery address: ${oneLine(f.address)}` : null,
    '',
    'Details from the customer:',
    f.notes || '(none)',
    '',
    `Name: ${f.name}`,
    `Email: ${f.email}`,
    f.phone ? `Phone: ${f.phone}` : null,
    '',
    `Next step: reply to confirm the number of rolls (${PRICING_NOTE}${f.fulfillment === 'delivery' ? ', plus the delivery fee' : ''}), the total, and payment. The order is confirmed once you reply.`,
    '',
    'Consent recorded on the website:',
    `- Agreed that Hearth & Honey may contact them about this inquiry and order by email${f.phone ? ', phone call, or text message' : ''} at the details above.`,
    `- Agreed to the Terms of Use (version of ${TERMS_VERSION}), including the homemade food disclosure, and acknowledged the Privacy Policy.`,
    `- Submitted ${formatUtahTime(receivedAt)}.`,
    '',
    'Reply to this email to answer the customer directly.',
  ].filter((line) => line !== null);
  return { subject, body: lines.join('\n') };
}
