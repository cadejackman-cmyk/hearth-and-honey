// Order rules shared by the browser (assets/js/order.js) and the server (functions/api/order.js).
// No DOM and no network here, so Node can unit-test it (tools/tests). Change a rule once, here,
// and the form, the server check, and the email all follow.

export const ORDER_EMAIL = 'orders@hearthhoneybakery.com';
export const PRODUCT = 'Cinnamon Rolls';
export const LEAD_DAYS = 2; // Required notice in days. Policies, FAQ, and menu copy state the same number.
export const PRICE_PER_ROLL_CENTS = 449; // $4.49
export const PRICE_PER_DOZEN_CENTS = 3199; // $31.99
export const MIN_ROLLS = 6; // Half dozen
export const STEP_ROLLS = 6; // Online orders are in half-dozen steps
export const MAX_ROLLS_ONLINE = 72; // Six dozen. Bigger orders go through the bulk-order email.
export const NOTES_MAX = 2000;
export const FULFILLMENT = { pickup: 'Pickup', delivery: 'Delivery' };

/** Allowed quantities for the online form: 6, 12, 18 ... 72. */
export const QUANTITIES = Array.from({ length: MAX_ROLLS_ONLINE / STEP_ROLLS }, (_, i) => (i + 1) * STEP_ROLLS);

/** 6 -> 'Half dozen (6 rolls)', 12 -> '1 dozen (12 rolls)', 18 -> '1½ dozen (18 rolls)'. */
export function quantityLabel(rolls) {
  const dozens = Math.floor(rolls / 12);
  const half = rolls % 12 === 6;
  const name = dozens === 0 ? 'Half dozen' : `${dozens}${half ? '½' : ''} dozen`;
  return `${name} (${rolls} rolls)`;
}

/** Price in cents: whole dozens at the dozen price, any extra rolls at the single-roll price. */
export function priceCents(rolls) {
  return Math.floor(rolls / 12) * PRICE_PER_DOZEN_CENTS + (rolls % 12) * PRICE_PER_ROLL_CENTS;
}

export const formatMoney = (cents) => `$${(cents / 100).toFixed(2)}`;

const pad = (n) => String(n).padStart(2, '0');

/**
 * Today's calendar date in Utah, as a local Date at midnight. The server runs in UTC, so
 * "today" must be worked out in America/Denver or evening orders would be judged a day late.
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

/** 'YYYY-MM-DD' -> 'Saturday, September 12, 2026', parsed as a local date so it never shifts a day. */
export function formatDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

const str = (v) => (typeof v === 'string' ? v.trim() : '');

/** Trims every field and keeps only the ones the order uses. */
export function normalizeOrder(f = {}) {
  return {
    name: str(f.name),
    email: str(f.email),
    phone: str(f.phone),
    quantity: str(String(f.quantity ?? '')),
    fulfillment: str(f.fulfillment),
    address: str(f.address),
    date: str(f.date),
    instagram: str(f.instagram).replace(/^@/, ''),
    notes: str(f.notes),
    agree: f.agree === true || f.agree === 'yes' || f.agree === 'on',
  };
}

/** Returns { field: message } for every problem. An empty object means the order is valid. */
export function validateOrder(raw, today = utahToday()) {
  const f = normalizeOrder(raw);
  const errors = {};
  if (!f.name) errors.name = 'Please tell us your name.';
  else if (f.name.length > 100) errors.name = 'Please shorten your name to 100 characters or fewer.';
  if (!f.email) errors.email = 'Please add your email so we can confirm your order.';
  else if (f.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) errors.email = 'That email doesn’t look right. Check for a typo?';
  if (f.phone && !/^[0-9()+.\-\s]{7,20}$/.test(f.phone)) errors.phone = 'Please enter a phone number using digits, or leave it blank.';
  const qty = Number(f.quantity);
  if (!QUANTITIES.includes(qty)) errors.quantity = 'Please choose a quantity from the list. Orders start at a half dozen.';
  if (!FULFILLMENT[f.fulfillment]) errors.fulfillment = 'Please choose pickup or delivery.';
  else if (f.fulfillment === 'delivery' && f.address.length < 8) errors.address = 'Please enter the delivery address, including the city.';
  else if (f.address.length > 300) errors.address = 'Please shorten the address to 300 characters or fewer.';
  if (!f.date) errors.date = 'Please pick the day you’d like your order.';
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) errors.date = 'Please enter the date as YYYY-MM-DD.';
  else if (f.date < minOrderDate(today)) errors.date = `Orders need at least ${LEAD_DAYS} days’ notice. The earliest day is ${formatDate(minOrderDate(today))}. For a rush order, email ${ORDER_EMAIL}.`;
  if (f.instagram.length > 60) errors.instagram = 'Please check your Instagram handle.';
  if (f.notes.length > NOTES_MAX) errors.notes = `Please keep notes under ${NOTES_MAX} characters.`;
  if (!f.agree) errors.agree = 'Please confirm you have read the order terms.';
  return errors;
}

/** Builds the email Megan receives from a validated order. Plain text; the server escapes it for HTML. */
export function buildOrderMail(raw) {
  const f = normalizeOrder(raw);
  const qty = Number(f.quantity);
  const when = formatDate(f.date);
  const oneLine = (s) => s.replace(/[\r\n]+/g, ' ');
  const subject = oneLine(`Order request: ${quantityLabel(qty)} for ${FULFILLMENT[f.fulfillment].toLowerCase()} on ${when} (${f.name})`);
  const lines = [
    'New order request from hearthhoneybakery.com',
    '',
    `Item: ${PRODUCT}`,
    `Quantity: ${quantityLabel(qty)}`,
    `Price shown on the site: ${formatMoney(priceCents(qty))}${f.fulfillment === 'delivery' ? ' plus a delivery fee' : ''}`,
    `Pickup or delivery: ${FULFILLMENT[f.fulfillment]}`,
    f.fulfillment === 'delivery' ? `Delivery address: ${oneLine(f.address)}` : null,
    `Date wanted: ${when}`,
    '',
    `Name: ${f.name}`,
    `Email: ${f.email}`,
    f.phone ? `Phone: ${f.phone}` : null,
    f.instagram ? `Instagram: @${f.instagram}` : null,
    '',
    'Notes:',
    f.notes || '(none)',
    '',
    'The customer confirmed they read the order terms (notice, cancellation, homemade food disclosure).',
    'Reply to this email to answer the customer directly.',
  ].filter((line) => line !== null);
  return { subject, body: lines.join('\n') };
}
