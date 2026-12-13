// Order inquiry form, one question per step: occasion → how many rolls → day → pickup or delivery → details →
// contact → review and send. Each step is checked before moving on (same rules as the server,
// from order-core.js). The last step runs Cloudflare Turnstile and posts to /api/order
// (functions/api/order.js), which emails the inquiry through Microsoft 365. If sending fails, the
// visitor gets a copy of the inquiry and an email link so nothing is lost.
//
// Accessibility: every step is a fieldset whose legend is the question. Moving between steps puts
// focus on the new question; a field with an error gets focus and announces its message through
// aria-describedby. Nothing advances on its own: people move on with Continue (or Enter).
import {
  ORDER_EMAIL, OCCASIONS, FULFILLMENT, RUSH_MIN_DAYS, minOrderDate, formatDate, isRush, utahToday, validateOrder, buildOrderMail,
} from './order-core.js';

const form = document.getElementById('order-form');

if (form) {
  const $ = (id) => document.getElementById(id);
  const STEPS = ['occasion', 'quantity', 'date', 'fulfillment', 'details', 'contact', 'review'];
  const STEP_FIELDS = {
    occasion: ['occasion'],
    quantity: ['quantity'],
    date: ['date', 'rush'],
    fulfillment: ['fulfillment', 'address'],
    details: ['notes'],
    contact: ['name', 'email', 'phone'],
    review: ['consentContact', 'agreeTerms'],
  };
  const FIELDS = Object.values(STEP_FIELDS).flat();
  const RADIOS = new Set(['occasion', 'fulfillment']);
  const fieldsets = STEPS.map((key) => $(`step-${key}`));
  const control = (key) => form.elements.namedItem(key);
  const checked = (name) => form.querySelector(`input[name="${name}"]:checked`)?.value || '';
  const errorFor = (key) => $(`${key}-error`);
  // The element that gets focus for each field (radios: the chosen one, or the first).
  const focusTarget = (key) => (RADIOS.has(key)
    ? form.querySelector(`input[name="${key}"]:checked`) || form.querySelector(`input[name="${key}"]`)
    : control(key));
  const stepOf = (key) => STEPS.find((s) => STEP_FIELDS[s].includes(key));

  const bar = $('inquiry-bar');
  const back = $('step-back');
  const submit = $('order-submit');
  const status = $('order-status');
  const addressField = $('address-field');
  const rushField = $('rush-field');
  const review = $('review-list');
  const copyPanel = $('order-copy');
  const copyText = $('order-copy-text');
  const copyButton = $('order-copy-button');
  const done = $('order-done');

  control('date').min = minOrderDate(utahToday(), RUSH_MIN_DAYS);

  const read = () => ({
    occasion: checked('occasion'),
    quantity: control('quantity').value,
    date: control('date').value,
    rush: control('rush').checked,
    fulfillment: checked('fulfillment'),
    address: control('address').value,
    notes: control('notes').value,
    name: control('name').value,
    email: control('email').value,
    phone: control('phone').value,
    consentContact: control('consentContact').checked,
    agreeTerms: control('agreeTerms').checked,
  });

  function setFieldError(key, message) {
    errorFor(key).textContent = message || '';
    const invalid = message ? 'true' : 'false';
    if (RADIOS.has(key)) form.querySelectorAll(`input[name="${key}"]`).forEach((r) => r.setAttribute('aria-invalid', invalid));
    else control(key).setAttribute('aria-invalid', invalid);
  }

  function updateAddress() {
    const delivery = checked('fulfillment') === 'delivery';
    addressField.hidden = !delivery;
    control('address').required = delivery;
    control('address').setAttribute('aria-required', String(delivery));
    if (!delivery) setFieldError('address', '');
  }

  // A day sooner than the required notice is a rush request: show the note and its checkbox.
  function updateRush() {
    const rush = isRush(control('date').value);
    rushField.hidden = !rush;
    if (!rush) { control('rush').checked = false; setFieldError('rush', ''); }
  }

  // ---- Review step: built with DOM nodes (never innerHTML) so customer text stays text.
  function buildReview() {
    const d = read();
    const rows = [
      ['Occasion', OCCASIONS[d.occasion] || '', 'occasion'],
      ['Rolls', d.quantity.trim(), 'quantity'],
      ['Day', d.date ? `${formatDate(d.date)}${isRush(d.date) ? ' (rush request)' : ''}` : '', 'date'],
      ['Pickup or delivery', FULFILLMENT[d.fulfillment]
        ? `${FULFILLMENT[d.fulfillment]}${d.fulfillment === 'delivery' ? `\n${d.address.trim()}` : ''}` : '', 'fulfillment'],
      ['Details', d.notes.trim() || 'None', 'details'],
      ['Name', d.name.trim(), 'contact'],
      ['Email', d.email.trim(), 'contact'],
      ['Phone', d.phone.trim() || 'Not given', 'contact'],
    ];
    review.replaceChildren(...rows.map(([label, value, step]) => {
      const row = document.createElement('div');
      row.className = 'review__row';
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = value;
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'review__edit';
      edit.textContent = 'Edit';
      const hidden = document.createElement('span');
      hidden.className = 'visually-hidden';
      hidden.textContent = ` ${label.toLowerCase()}`;
      edit.append(hidden);
      edit.addEventListener('click', () => goTo(STEPS.indexOf(step), { returnToReview: true }));
      const actions = document.createElement('dd');
      actions.className = 'review__actions';
      actions.append(edit);
      row.append(dt, dd, actions);
      return row;
    }));
  }

  // ---- Steps
  let current = 0;
  let returnToReview = false;
  const last = STEPS.length - 1;

  function goTo(index, opts = {}) {
    const forward = index > current;
    returnToReview = Boolean(opts.returnToReview);
    current = index;
    fieldsets.forEach((fs, i) => {
      fs.hidden = i !== index;
      fs.classList.remove('is-next', 'is-back');
    });
    const fs = fieldsets[index];
    if (opts.animate !== false) fs.classList.add(forward ? 'is-next' : 'is-back');
    bar.style.width = `${((index + 1) / STEPS.length) * 100}%`;
    back.hidden = index === 0;
    submit.textContent = index === last ? 'Send inquiry' : returnToReview ? 'Back to review' : 'Continue';
    status.textContent = '';
    if (STEPS[index] === 'review') {
      buildReview();
      renderTurnstile();
    }
    if (opts.focus !== false) {
      $(`step-${STEPS[index]}-title`).focus({ preventScroll: true });
      const top = form.getBoundingClientRect().top;
      if (top < 0 || top > window.innerHeight * 0.4) {
        window.scrollTo({ top: top + window.scrollY - 110, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      }
    }
  }

  /** Shows errors for the given fields only; returns the first field with a problem, or null. */
  function check(keys, errors) {
    let first = null;
    for (const key of keys) {
      setFieldError(key, errors[key]);
      if (errors[key] && !first) first = key;
    }
    return first;
  }

  back.addEventListener('click', () => goTo(returnToReview ? last : current - 1));

  // ---- Cloudflare Turnstile: script loads once someone starts the form; the widget renders on
  // the review step (a widget rendered while hidden can fail to size itself).
  const box = $('turnstile');
  let widgetId = null;
  let token = '';
  let tsReady = false;
  const turnstileError = (msg) => { $('turnstile-error').textContent = msg; };
  function renderTurnstile() {
    if (!tsReady || widgetId !== null || STEPS[current] !== 'review') return;
    widgetId = window.turnstile.render(box, {
      // Cloudflare's always-pass test key on a local preview; the real key everywhere else.
      sitekey: /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? '1x00000000000000000000AA' : box.dataset.sitekey,
      action: 'order',
      theme: 'light',
      size: 'flexible',
      language: 'en',
      'response-field': false,
      callback: (t) => { token = t; turnstileError(''); },
      'expired-callback': () => { token = ''; },
      'error-callback': () => { token = ''; turnstileError('The security check could not load. Refresh the page, or email your inquiry instead.'); },
    });
  }
  let tsRequested = false;
  function loadTurnstile() {
    if (tsRequested) return;
    tsRequested = true;
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.addEventListener('load', () => { tsReady = true; renderTurnstile(); });
    s.addEventListener('error', () => turnstileError(`The security check could not load. Check your connection and refresh the page, or email your inquiry to ${ORDER_EMAIL}.`));
    document.head.append(s);
  }
  form.addEventListener('focusin', loadTurnstile, { once: true });
  form.addEventListener('pointerdown', loadTurnstile, { once: true });
  const resetTurnstile = () => { token = ''; try { if (widgetId !== null) window.turnstile.reset(widgetId); } catch { /* widget gone */ } };

  function showFallback(data) {
    const mail = buildOrderMail(data);
    copyText.value = `To: ${ORDER_EMAIL}\nSubject: ${mail.subject}\n\n${mail.body}`;
    copyPanel.hidden = false;
  }

  // ---- Continue / Send (also what Enter does inside a text field)
  let sending = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending) return;
    const data = read();
    const errors = validateOrder(data);

    if (current < last) {
      const bad = check(STEP_FIELDS[STEPS[current]], errors);
      if (bad) { focusTarget(bad).focus(); return; }
      goTo(returnToReview ? last : current + 1);
      return;
    }

    // Last step: every earlier answer must still be valid (the date can go stale overnight).
    const firstBad = FIELDS.find((k) => errors[k]);
    if (firstBad) {
      const step = STEPS.indexOf(stepOf(firstBad));
      if (step !== current) goTo(step, { focus: false });
      check(STEP_FIELDS[STEPS[step]], errors);
      focusTarget(firstBad).focus();
      return;
    }
    if (!token) {
      turnstileError('Please wait for the security check to finish (or select its checkbox), then send again.');
      status.textContent = 'The security check is not finished yet.';
      return;
    }

    sending = true;
    submit.setAttribute('aria-disabled', 'true');
    submit.textContent = 'Sending…';
    status.textContent = 'Sending your inquiry…';
    copyPanel.hidden = true;

    try {
      const res = await fetch('/api/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, website: control('website').value, turnstileToken: token }),
      });
      const out = await res.json().catch(() => ({}));
      if (res.ok && out.ok) {
        form.hidden = true;
        $('order-done-text').textContent =
          `Thanks, ${data.name.trim()}! We will email you at ${data.email.trim()} to agree on how many rolls, your total, and payment. Your order is confirmed once we reply.`;
        done.hidden = false;
        done.focus();
        window.scrollTo({ top: done.getBoundingClientRect().top + window.scrollY - 120 });
        return;
      }
      if (out.errors) {
        const bad = FIELDS.find((k) => out.errors[k]);
        if (bad) {
          const step = STEPS.indexOf(stepOf(bad));
          goTo(step, { focus: false });
          check(STEP_FIELDS[STEPS[step]], out.errors);
          focusTarget(bad).focus();
        }
        status.textContent = 'Please fix the highlighted answer.';
      } else if (out.code === 'turnstile') {
        turnstileError(out.message);
        status.textContent = out.message;
      } else {
        status.textContent = `${out.message || 'Your inquiry could not be sent.'} Your details are below so you can email them instead.`;
        showFallback(data);
      }
    } catch {
      status.textContent = 'We could not reach the server. Your details are below so you can email them instead.';
      showFallback(data);
    } finally {
      sending = false;
      submit.removeAttribute('aria-disabled');
      if (!form.hidden) submit.textContent = current === last ? 'Send inquiry' : 'Continue';
      resetTurnstile();
    }
  });

  form.addEventListener('change', (event) => {
    if (event.target.name === 'fulfillment') updateAddress();
    if (event.target.name === 'date') updateRush();
  });

  // Clear a field's error as soon as it is corrected.
  form.addEventListener('input', (event) => {
    const key = event.target.name;
    if (key === 'date') updateRush();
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
    setTimeout(() => { copyButton.textContent = 'Copy inquiry details'; }, 2500);
  });

  updateAddress();
  updateRush();
  form.classList.add('is-stepper');
  goTo(0, { focus: false, animate: false });
}
