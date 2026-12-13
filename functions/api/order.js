// POST /api/order — receives the order inquiry form, checks Cloudflare Turnstile, re-validates the
// inquiry with the same rules the browser uses, and emails it through Microsoft Graph (Microsoft 365)
// from noreply@ to Megan, CC orders@, with Reply-To set to the customer.
//
// Settings (Cloudflare dashboard → Workers & Pages → hearth-and-honey → Settings → Variables and Secrets):
//   TURNSTILE_SECRET_KEY  secret  Turnstile widget secret key
//   MS_TENANT_ID          secret  Microsoft Entra tenant (directory) ID
//   MS_CLIENT_ID          secret  App registration's application (client) ID
//   MS_CLIENT_SECRET      secret  App registration's client secret value
//   MAIL_FROM             var     Microsoft 365 mailbox the email is sent from (wrangler.toml)
//   MAIL_TO               var     Comma-separated recipients (wrangler.toml)
//   MAIL_CC               var     Comma-separated CC recipients (wrangler.toml)
//   TURNSTILE_HOSTNAMES   var     Comma-separated hostnames a Turnstile token may come from (wrangler.toml)
import { validateOrder, buildOrderMail, normalizeOrder, utahToday } from '../../assets/js/order-core.js';

const MAX_BODY_BYTES = 16 * 1024;

const json = (status, data) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

const list = (value) => String(value || '').split(',').map((s) => s.trim()).filter(Boolean);

const escapeHtml = (s) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function verifyTurnstile(token, ip, env) {
  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET_KEY);
  form.append('response', token);
  if (ip) form.append('remoteip', ip);
  form.append('idempotency_key', crypto.randomUUID());
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
  if (!res.ok) return { success: false, reason: `siteverify HTTP ${res.status}` };
  const out = await res.json();
  if (!out.success) return { success: false, reason: (out['error-codes'] || []).join(',') };
  if (out.action && out.action !== 'order') return { success: false, reason: `unexpected action ${out.action}` };
  const allowed = list(env.TURNSTILE_HOSTNAMES);
  const host = out.hostname || '';
  const hostOk = allowed.length === 0 || allowed.some((h) => host === h || (h.startsWith('.') && host.endsWith(h)));
  if (!hostOk) return { success: false, reason: `unexpected hostname ${host}` };
  return { success: true };
}

// App-only Graph token, reused while it is valid (a warm isolate serves many requests).
let cachedToken = null;
async function graphToken(env) {
  if (cachedToken && cachedToken.expires > Date.now() + 60_000) return cachedToken.value;
  const body = new URLSearchParams({
    client_id: env.MS_CLIENT_ID,
    client_secret: env.MS_CLIENT_SECRET,
    scope: 'https://graph.microsoft.com/.default',
    grant_type: 'client_credentials',
  });
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(env.MS_TENANT_ID)}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.access_token) throw new Error(`token HTTP ${res.status} ${out.error || ''} ${out.error_description || ''}`.trim());
  cachedToken = { value: out.access_token, expires: Date.now() + (out.expires_in || 3600) * 1000 };
  return cachedToken.value;
}

async function sendMail(env, { subject, body, replyTo, replyName }) {
  const token = await graphToken(env);
  const recipients = (addresses) => list(addresses).map((address) => ({ emailAddress: { address } }));
  const html = `<pre style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;white-space:pre-wrap">${escapeHtml(body)}</pre>`;
  const message = {
    subject,
    body: { contentType: 'HTML', content: html },
    toRecipients: recipients(env.MAIL_TO),
    ccRecipients: recipients(env.MAIL_CC),
    replyTo: [{ emailAddress: { address: replyTo, name: replyName } }],
  };
  const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(env.MAIL_FROM)}/sendMail`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, saveToSentItems: true }),
  });
  if (res.status !== 202) {
    const detail = await res.text().catch(() => '');
    if (res.status === 401) cachedToken = null;
    throw new Error(`sendMail HTTP ${res.status} ${detail.slice(0, 500)}`);
  }
}

export async function onRequestPost({ request, env }) {
  const missing = ['TURNSTILE_SECRET_KEY', 'MS_TENANT_ID', 'MS_CLIENT_ID', 'MS_CLIENT_SECRET', 'MAIL_FROM', 'MAIL_TO'].filter((k) => !env[k]);
  if (missing.length) {
    console.error('order: not configured, missing', missing.join(','));
    return json(503, { ok: false, message: 'Online inquiries are not available right now.' });
  }

  const length = Number(request.headers.get('Content-Length') || 0);
  if (length > MAX_BODY_BYTES) return json(413, { ok: false, message: 'That inquiry is too large to send.' });
  if (!(request.headers.get('Content-Type') || '').includes('application/json')) {
    return json(415, { ok: false, message: 'Unsupported request.' });
  }

  let data;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) return json(413, { ok: false, message: 'That inquiry is too large to send.' });
    data = JSON.parse(text);
  } catch {
    return json(400, { ok: false, message: 'We could not read that inquiry.' });
  }

  // Honeypot: a field people never see. Bots that fill it get a quiet "ok" and nothing is sent.
  if (typeof data.website === 'string' && data.website.trim() !== '') return json(200, { ok: true });

  const token = typeof data.turnstileToken === 'string' ? data.turnstileToken : '';
  if (!token || token.length > 2048) {
    return json(400, { ok: false, code: 'turnstile', message: 'Please complete the security check, then send again.' });
  }
  const check = await verifyTurnstile(token, request.headers.get('CF-Connecting-IP'), env);
  if (!check.success) {
    console.warn('order: turnstile rejected', check.reason);
    return json(403, { ok: false, code: 'turnstile', message: 'The security check did not go through. Please try it again.' });
  }

  const errors = validateOrder(data, utahToday());
  if (Object.keys(errors).length) return json(422, { ok: false, errors });

  const order = normalizeOrder(data);
  const mail = buildOrderMail(order, { receivedAt: new Date() });
  try {
    await sendMail(env, { ...mail, replyTo: order.email, replyName: order.name });
  } catch (err) {
    console.error('order: send failed', err.message);
    return json(502, { ok: false, message: 'Your inquiry could not be sent.' });
  }
  return json(200, { ok: true });
}

export function onRequest() {
  return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'POST', 'Cache-Control': 'no-store' } });
}
