// Tests functions/api/order.js with Turnstile and Microsoft Graph replaced by a fake fetch.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost, onRequest } from '../../functions/api/order.js';
import { minOrderDate, utahToday } from '../../assets/js/order-core.js';

const env = {
  TURNSTILE_SECRET_KEY: 'ts-secret', MS_TENANT_ID: 'tenant', MS_CLIENT_ID: 'client', MS_CLIENT_SECRET: 'secret',
  MAIL_FROM: 'noreply@hearthhoneybakery.com', MAIL_TO: 'megangjackman@gmail.com', MAIL_CC: 'orders@hearthhoneybakery.com',
  TURNSTILE_HOSTNAMES: 'hearthhoneybakery.com,.hearth-and-honey.pages.dev',
};
const order = () => ({
  occasion: 'work', quantity: '3 dozen', date: minOrderDate(utahToday()), fulfillment: 'delivery', address: '1 Main St, Provo', notes: 'Hi',
  name: 'Sam <b>Lee</b>', email: 'sam@example.com', phone: '', consentContact: true, agreeTerms: true,
  website: '', turnstileToken: 'tok',
});
const req = (data, headers = {}) => new Request('https://hearthhoneybakery.com/api/order', {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9', ...headers }, body: JSON.stringify(data),
});

let calls;
let turnstile;
let sendStatus;
beforeEach(() => {
  calls = [];
  turnstile = { success: true, action: 'order', hostname: 'hearthhoneybakery.com' };
  sendStatus = 202;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).includes('turnstile')) return Response.json(turnstile);
    if (String(url).includes('login.microsoftonline.com')) return Response.json({ access_token: 'graph-token', expires_in: 3600 });
    if (String(url).includes('graph.microsoft.com')) return new Response(sendStatus === 202 ? null : 'nope', { status: sendStatus });
    throw new Error(`unexpected fetch ${url}`);
  };
});

test('valid inquiry: verifies Turnstile, then sends through Graph to Megan with orders@ in CC', async () => {
  const res = await onRequestPost({ request: req(order()), env });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  const ts = calls.find((c) => c.url.includes('siteverify'));
  assert.equal(ts.init.body.get('secret'), 'ts-secret');
  assert.equal(ts.init.body.get('response'), 'tok');
  assert.equal(ts.init.body.get('remoteip'), '203.0.113.9');
  const send = calls.find((c) => c.url.includes('graph.microsoft.com'));
  assert.equal(send.url, 'https://graph.microsoft.com/v1.0/users/noreply%40hearthhoneybakery.com/sendMail');
  assert.equal(send.init.headers.Authorization, 'Bearer graph-token');
  const { message, saveToSentItems } = JSON.parse(send.init.body);
  assert.equal(saveToSentItems, true);
  assert.deepEqual(message.toRecipients, [{ emailAddress: { address: 'megangjackman@gmail.com' } }]);
  assert.deepEqual(message.ccRecipients, [{ emailAddress: { address: 'orders@hearthhoneybakery.com' } }]);
  assert.equal(message.replyTo[0].emailAddress.address, 'sam@example.com');
  assert.match(message.subject, /^Order inquiry: 3 dozen, Work, school, or team event, delivery on /);
  assert.match(message.body.content, /Consent recorded on the website/);
  assert.ok(message.body.content.includes('Sam &lt;b&gt;Lee&lt;/b&gt;'), 'customer text is HTML-escaped');
  assert.ok(!message.body.content.includes('<b>Lee'), 'no raw customer HTML');
});

test('missing Turnstile token is refused before anything is sent', async () => {
  const res = await onRequestPost({ request: req({ ...order(), turnstileToken: '' }), env });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).code, 'turnstile');
  assert.equal(calls.length, 0);
});

test('failed Turnstile check is refused and no mail is sent', async () => {
  turnstile = { success: false, 'error-codes': ['invalid-input-response'] };
  const res = await onRequestPost({ request: req(order()), env });
  assert.equal(res.status, 403);
  assert.ok(!calls.some((c) => c.url.includes('graph')));
});

test('Turnstile token from another hostname or action is refused', async () => {
  turnstile = { success: true, action: 'order', hostname: 'evil.example' };
  assert.equal((await onRequestPost({ request: req(order()), env })).status, 403);
  turnstile = { success: true, action: 'login', hostname: 'hearthhoneybakery.com' };
  assert.equal((await onRequestPost({ request: req(order()), env })).status, 403);
  turnstile = { success: true, action: 'order', hostname: 'abc123.hearth-and-honey.pages.dev' };
  assert.equal((await onRequestPost({ request: req(order()), env })).status, 200);
});

test('server re-validates: missing consent is rejected even with a good token', async () => {
  const res = await onRequestPost({ request: req({ ...order(), consentContact: false, agreeTerms: false }), env });
  assert.equal(res.status, 422);
  const { errors } = await res.json();
  assert.ok(errors.consentContact && errors.agreeTerms);
  assert.ok(!calls.some((c) => c.url.includes('graph')));
});

test('honeypot filled: quiet ok, nothing verified or sent', async () => {
  const res = await onRequestPost({ request: req({ ...order(), website: 'http://spam' }), env });
  assert.equal(res.status, 200);
  assert.equal(calls.length, 0);
});

test('Graph failure returns 502 so the page shows the email fallback', async () => {
  sendStatus = 403;
  const res = await onRequestPost({ request: req(order()), env });
  assert.equal(res.status, 502);
});

test('missing configuration returns 503', async () => {
  const res = await onRequestPost({ request: req(order()), env: { ...env, MS_CLIENT_SECRET: '' } });
  assert.equal(res.status, 503);
});

test('non-JSON and oversized bodies are refused', async () => {
  const form = new Request('https://hearthhoneybakery.com/api/order', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'x' });
  assert.equal((await onRequestPost({ request: form, env })).status, 415);
  assert.equal((await onRequestPost({ request: req({ ...order(), notes: 'x'.repeat(20000) }), env })).status, 413);
});

test('GET is not allowed', () => {
  assert.equal(onRequest().status, 405);
});
