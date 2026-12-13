// Order form: validates in the browser, shows the price, checks Turnstile, and posts the order to
// /api/order (functions/api/order.js), which emails it through Microsoft 365. If sending fails,
// the visitor gets a copy of the order and an email link so nothing is lost.
import {
  ORDER_EMAIL, QUANTITIES, minOrderDate, validateOrder, buildOrderMail, priceCents, formatMoney, quantityLabel,
} from './order-core.js';

const form = document.getElementById('order-form');

if (form) {
  const FIELDS = ['name', 'email', 'phone', 'instagram', 'quantity', 'date', 'fulfillment', 'address', 'notes', 'agree'];
  const $ = (id) => document.getElementById(id);
  const control = (key) => form.elements.namedItem(key);
  const errorFor = (key) => $(`${key}-error`);
  // The element that gets focus and aria-invalid for each field (radios: the first one).
  const focusTarget = (key) => (key === 'fulfillment' ? $('fulfillment-pickup') : control(key));
  const summary = $('order-errors');
  const status = $('order-status');
  const submit = $('order-submit');
  const total = $('order-total');
  const addressField = $('address-field');
  const copyPanel = $('order-copy');
  const copyText = $('order-copy-text');
  const copyButton = $('order-copy-button');
  const done = $('order-done');

  // /order/?qty=12 preselects a quantity.
  const wanted = Number(new URLSearchParams(window.location.search).get('qty'));
  if (QUANTITIES.includes(wanted)) control('quantity').value = String(wanted);

  control('date').min = minOrderDate();

  const read = () => ({
    name: control('name').value,
    email: control('email').value,
    phone: control('phone').value,
    instagram: control('instagram').value,
    quantity: control('quantity').value,
    date: control('date').value,
    fulfillment: form.querySelector('input[name="fulfillment"]:checked')?.value || '',
    address: control('address').value,
    notes: control('notes').value,
    agree: control('agree').checked,
  });

  function updateTotal() {
    const qty = Number(control('quantity').value);
    const delivery = form.querySelector('input[name="fulfillment"]:checked')?.value === 'delivery';
    total.value = QUANTITIES.includes(qty)
      ? `${formatMoney(priceCents(qty))} for ${quantityLabel(qty).toLowerCase()}${delivery ? ', plus a delivery fee we confirm by email' : ''}`
      : 'choose a quantity';
  }

  function updateAddress() {
    const delivery = form.querySelector('input[name="fulfillment"]:checked')?.value === 'delivery';
    addressField.hidden = !delivery;
    control('address').required = delivery;
    control('address').setAttribute('aria-required', String(delivery));
  }

  function setFieldError(key, message) {
    errorFor(key).textContent = message || '';
    if (key === 'fulfillment') {
      form.querySelectorAll('input[name="fulfillment"]').forEach((r) => r.setAttribute('aria-invalid', message ? 'true' : 'false'));
    } else {
      control(key).setAttribute('aria-invalid', message ? 'true' : 'false');
    }
  }

  function render(errors) {
    for (const key of FIELDS) setFieldError(key, errors[key]);
    const keys = FIELDS.filter((k) => errors[k]);
    if (keys.length === 0) {
      summary.hidden = true;
      summary.replaceChildren();
      return;
    }
    const title = document.createElement('h2');
    title.className = 'error-summary__title';
    title.textContent = `Please fix ${keys.length === 1 ? 'this' : `these ${keys.length} things`} before sending:`;
    const ul = document.createElement('ul');
    for (const key of keys) {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = `#${focusTarget(key).id}`;
      a.textContent = errors[key];
      a.addEventListener('click', (e) => { e.preventDefault(); focusTarget(key).focus(); });
      li.append(a);
      ul.append(li);
    }
    summary.replaceChildren(title, ul);
    summary.hidden = false;
    summary.focus();
  }

  // Cloudflare Turnstile, rendered explicitly once its script has loaded.
  const box = $('turnstile');
  let widgetId = null;
  let token = '';
  const turnstileError = (msg) => { $('turnstile-error').textContent = msg; };
  const tsScript = document.createElement('script');
  tsScript.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  tsScript.async = true;
  tsScript.addEventListener('load', () => {
    widgetId = window.turnstile.render(box, {
      // Cloudflare's always-pass test key on a local preview; the real key everywhere else.
      sitekey: /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? '1x00000000000000000000AA' : box.dataset.sitekey,
      action: 'order',
      theme: 'light',
      size: 'flexible',
      language: 'en',
      'response-field': false,
      callback: (t) => { token = t; turnstileError(''); },
      'expired-callback': () => { token = ''; turnstileError('The security check timed out. It refreshes on its own; wait a moment, then send again.'); },
      'error-callback': () => { token = ''; turnstileError('The security check could not load. Refresh the page, or email your order instead.'); },
    });
  });
  tsScript.addEventListener('error', () => turnstileError('The security check could not load. Check your connection and refresh the page, or email your order to ' + ORDER_EMAIL + '.'));
  // Load Turnstile only once someone starts on the form or scrolls near the check: faster page, and
  // visitors who are only reading never contact Cloudflare's challenge service.
  let tsLoaded = false;
  const loadTurnstile = () => {
    if (tsLoaded) return;
    tsLoaded = true;
    document.head.append(tsScript);
  };
  form.addEventListener('focusin', loadTurnstile, { once: true });
  form.addEventListener('pointerdown', loadTurnstile, { once: true });
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { io.disconnect(); loadTurnstile(); }
    }, { rootMargin: '400px' });
    io.observe(box);
  } else {
    loadTurnstile();
  }
  const turnstileToken = () => token;
  const resetTurnstile = () => { token = ''; try { if (widgetId !== null) window.turnstile.reset(widgetId); } catch { /* widget gone */ } };

  function showFallback(data) {
    const mail = buildOrderMail(data);
    copyText.value = `To: ${ORDER_EMAIL}\nSubject: ${mail.subject}\n\n${mail.body}`;
    $('order-copy-mailto').href = `mailto:${ORDER_EMAIL}?subject=${encodeURIComponent(mail.subject)}&body=${encodeURIComponent(mail.body)}`;
    copyPanel.hidden = false;
  }

  let sending = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending) return;
    const data = read();
    const errors = validateOrder(data);
    render(errors);
    if (Object.keys(errors).length > 0) return;

    const tsToken = turnstileToken();
    if (!tsToken) {
      turnstileError('Please wait for the security check to finish (or select its checkbox), then send again.');
      box.scrollIntoView({ block: 'center' });
      status.textContent = 'The security check is not finished yet.';
      return;
    }

    sending = true;
    submit.setAttribute('aria-disabled', 'true');
    submit.textContent = 'Sending…';
    status.textContent = 'Sending your order…';
    copyPanel.hidden = true;

    try {
      const res = await fetch('/api/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, website: control('website').value, turnstileToken: tsToken }),
      });
      const out = await res.json().catch(() => ({}));
      if (res.ok && out.ok) {
        form.hidden = true;
        $('order-done-text').textContent =
          `Thanks, ${data.name.trim()}! We will email you at ${data.email.trim()} to confirm your date, total, and payment. Your order is confirmed once we reply.`;
        done.hidden = false;
        done.focus();
        window.scrollTo({ top: done.getBoundingClientRect().top + window.scrollY - 120 });
        return;
      }
      if (out.errors) {
        render(out.errors);
        status.textContent = 'Please fix the highlighted fields.';
      } else if (out.code === 'turnstile') {
        turnstileError(out.message);
        status.textContent = out.message;
      } else {
        status.textContent = `${out.message || 'Your order could not be sent.'} Your details are below so you can email them instead.`;
        showFallback(data);
      }
    } catch {
      status.textContent = 'We could not reach the server. Your details are below so you can email them instead.';
      showFallback(data);
    } finally {
      sending = false;
      submit.removeAttribute('aria-disabled');
      submit.textContent = 'Send my order';
      resetTurnstile();
    }
  });

  form.addEventListener('change', (event) => {
    if (event.target.name === 'fulfillment') updateAddress();
    if (event.target.name === 'quantity' || event.target.name === 'fulfillment') updateTotal();
  });

  // Clear a field's error as soon as it is corrected.
  form.addEventListener('input', (event) => {
    const key = event.target.name;
    if (!FIELDS.includes(key) || !errorFor(key).textContent) return;
    if (!validateOrder(read())[key]) setFieldError(key, '');
  });

  copyButton.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(copyText.value);
      copyButton.textContent = 'Copied!';
    } catch {
      copyText.select();
      copyButton.textContent = 'Press Ctrl+C or Cmd+C to copy';
    }
    setTimeout(() => { copyButton.textContent = 'Copy order details'; }, 2500);
  });

  updateAddress();
  updateTotal();
}
