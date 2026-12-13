// axe-core WCAG 2.2 AA scan of every page at two widths, then keyboard/behavior checks that axe cannot see.
import { chromium } from 'playwright-core';
import AxeBuilder from '@axe-core/playwright';
import { startServer } from '../serve.mjs';

const PAGES = ['/', '/menu/', '/about/', '/order/', '/policies/', '/404.html'];
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
const { url, close } = await startServer();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
let failures = 0;
const check = (ok, message) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${message}`); if (!ok) failures++; };

for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  for (const path of PAGES) {
    await page.goto(url + path, { waitUntil: 'load' });
    await page.waitForTimeout(path === '/order/' ? 4000 : 300);
    const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    console.log(`${viewport.width}px ${path}: ${violations.length} violation(s)`);
    for (const v of violations) {
      failures++;
      console.log(`  - [${v.impact}] ${v.id}: ${v.help}`);
      for (const node of v.nodes.slice(0, 4)) console.log(`      ${node.target.join(' ')}`);
    }
  }
  await context.close();
}

// Keyboard and behavior, mobile width
const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await mobile.newPage();
await page.goto(url + '/', { waitUntil: 'load' });
await page.keyboard.press('Tab');
check(await page.evaluate(() => document.activeElement?.classList.contains('skip-link')), 'first Tab lands on the skip link');
await page.keyboard.press('Enter');
check(await page.evaluate(() => location.hash === '#main'), 'skip link jumps to #main');
const toggle = page.locator('.nav-toggle');
await toggle.focus();
await page.keyboard.press('Enter');
check((await toggle.getAttribute('aria-expanded')) === 'true', 'nav toggle opens with Enter');
check(await page.locator('#site-nav a').first().isVisible(), 'nav links are visible when open');
await page.keyboard.press('Escape');
check((await toggle.getAttribute('aria-expanded')) === 'false', 'Escape closes the nav');
check(await page.evaluate(() => document.activeElement?.classList.contains('nav-toggle')), 'focus returns to the toggle after Escape');

// Order inquiry: one question per step, keyboard only where it matters
const next = () => page.locator('#order-submit').click();
const visibleStep = () => page.evaluate(() => [...document.querySelectorAll('.step')].filter((s) => !s.hidden).map((s) => s.dataset.step).join(','));
const focusedId = () => page.evaluate(() => document.activeElement?.id);
await page.goto(url + '/order/', { waitUntil: 'load' });
check((await visibleStep()) === 'occasion', 'only the first question (occasion) shows');
check(await page.locator('#step-back').isHidden(), 'Back is hidden on the first question');
check((await page.locator('#quantity').getAttribute('type')) === 'text', 'quantity is a free-text box, not a picker');
await next();
check((await page.locator('#occasion-error').textContent()).length > 0, 'occasion error on Continue with no answer');
check((await focusedId()) === 'occasion-home', 'focus moves to the occasion choices');
check((await page.locator('#occasion-home').getAttribute('aria-invalid')) === 'true', 'occasion marked aria-invalid');
await page.keyboard.press('Space');
await page.keyboard.press('ArrowDown');
check(await page.locator('#occasion-celebration').isChecked(), 'arrow keys move between occasions');
check((await page.locator('#occasion-error').textContent()) === '', 'occasion error clears once answered');
await page.locator('#order-submit').focus();
await page.keyboard.press('Enter');
check((await visibleStep()) === 'quantity', 'Continue (Enter) moves to the how-many question');
check((await focusedId()) === 'step-quantity-title', 'focus lands on the new question');
check((await page.locator('#inquiry-bar').getAttribute('style')).includes('28.5'), 'progress bar advances');
await page.locator('#quantity').press('Enter');
check((await page.locator('#quantity-error').textContent()).includes('how many rolls'), 'quantity is required');
check((await focusedId()) === 'quantity', 'focus moves to the quantity box');
check((await page.locator('#quantity').getAttribute('aria-invalid')) === 'true', 'quantity marked aria-invalid');
await page.locator('#quantity').pressSequentially('2 dozen');
await page.locator('#quantity').press('Enter');
check((await visibleStep()) === 'date', 'typing a quantity and pressing Enter moves to the day question');
check((await focusedId()) === 'step-date-title', 'focus lands on the day question');
const min = await page.locator('#date').getAttribute('min');
check(min !== null, 'date field has a min set by script');
await page.fill('#date', '2020-01-01');
await next();
check((await page.locator('#date-error').textContent()).includes('or later'), 'a past day is refused');
check(await page.locator('#rush-field').isHidden(), 'no rush note for a refused day');
await page.fill('#date', min);
check(await page.locator('#rush-field').isVisible(), 'a day under 2 days away shows the rush note');
await next();
check((await focusedId()) === 'rush', 'Continue without acknowledging the rush focuses its checkbox');
check((await page.locator('#rush-error').textContent()).includes('rush request'), 'rush error explains the fee');
await page.keyboard.press('Space');
check(await page.locator('#rush').isChecked(), 'rush checkbox toggles with Space');
const regular = await page.evaluate(() => { const d = new Date(); d.setDate(d.getDate() + 3); return d.toLocaleDateString('en-CA'); });
await page.fill('#date', regular);
check(await page.locator('#rush-field').isHidden() && !(await page.locator('#rush').isChecked()), 'choosing a regular day hides and clears the rush box');
await page.locator('#date').press('Enter');
check((await visibleStep()) === 'fulfillment', 'Enter in the date field moves on');
await page.locator('#step-back').click();
check((await visibleStep()) === 'date', 'Back returns to the previous question');
await next();
check(await page.locator('#address-field').isHidden(), 'address hidden until delivery is chosen');
await page.locator('#fulfillment-pickup').focus();
await page.keyboard.press('Space');
await page.keyboard.press('ArrowRight');
check(await page.locator('#fulfillment-delivery').isChecked(), 'arrow key moves to delivery');
check(await page.locator('#address-field').isVisible(), 'address field appears for delivery');
await next();
check((await focusedId()) === 'address', 'missing address gets focus');
await page.fill('#address', '123 Main St, Provo');
await next();
check((await visibleStep()) === 'details', 'details question is next');
await page.fill('#notes', 'About 20 people');
await next();
check((await visibleStep()) === 'contact', 'contact information comes last');
await next();
check((await focusedId()) === 'name', 'missing name gets focus');
await page.fill('#name', 'Sam Lee');
check((await page.locator('#name').getAttribute('aria-invalid')) === 'false', 'error clears when the field is corrected');
await page.fill('#email', 'sam@example.com');
await page.locator('#email').press('Enter');
check((await visibleStep()) === 'review', 'review step after contact');
check((await page.locator('#order-submit').textContent()) === 'Send inquiry', 'last button reads Send inquiry');
const reviewText = await page.locator('#review-list').textContent();
check(reviewText.includes('Birthday or celebration') && reviewText.includes('2 dozen') && reviewText.includes('123 Main St, Provo') && reviewText.includes('sam@example.com'), 'review lists every answer');
await page.getByRole('button', { name: 'Edit day' }).click();
check((await visibleStep()) === 'date' && (await page.locator('#order-submit').textContent()) === 'Back to review', 'Edit jumps to that question with a way back');
await next();
check((await visibleStep()) === 'review', 'returns to review after editing');
await page.waitForTimeout(600); // let the step's slide-in animation finish before measuring colors
for (const step of ['review']) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  check(violations.length === 0, `axe: 0 violations on the ${step} step`);
  for (const v of violations) for (const node of v.nodes.slice(0, 4)) console.log(`  - ${v.id}: ${node.target.join(' ')} ${node.failureSummary?.split('\n').slice(1, 2).join('') || ''}`);
}
check(!(await page.locator('#consentContact').isChecked()) && !(await page.locator('#agreeTerms').isChecked()), 'consent boxes start unchecked');
await page.waitForFunction(() => document.querySelector('#turnstile iframe'), null, { timeout: 15000 }).catch(() => {});
await page.waitForTimeout(4000);
await next();
check((await focusedId()) === 'consentContact', 'sending without consent focuses the contact consent');
check((await page.locator('#agreeTerms-error').textContent()).length > 0, 'terms error shown along with the consent error');
await page.keyboard.press('Space');
await page.locator('#agreeTerms').focus();
await page.keyboard.press('Space');
check(await page.locator('#agreeTerms').isChecked(), 'terms checkbox toggles with Space');
check((await page.locator('a[href="/policies/#terms"]').getAttribute('target')) === '_blank', 'terms link opens in a new tab so answers are kept');
await next();
await page.waitForSelector('#order-done:not([hidden])', { timeout: 10000 }).catch(() => {});
check(await page.locator('#order-done').isVisible(), 'thank-you panel appears after a successful send');
check((await focusedId()) === 'order-done', 'thank-you panel receives focus');
check((await page.locator('#order-done-text').textContent()).includes('sam@example.com'), 'thank-you text repeats the email');

// Failure path: the copy-and-email fallback
await page.goto(url + '/order/', { waitUntil: 'load' });
await page.check('#occasion-home'); await next();
await page.fill('#quantity', '1 dozen'); await next();
await page.fill('#date', await page.evaluate(() => { const d = new Date(); d.setDate(d.getDate() + 3); return d.toLocaleDateString('en-CA'); })); await next();
await page.check('#fulfillment-pickup'); await next();
await next();
await page.fill('#name', 'Sam fail'); await page.fill('#email', 'sam@example.com'); await next();
await page.check('#consentContact'); await page.check('#agreeTerms');
await page.waitForFunction(() => document.querySelector('#turnstile iframe'), null, { timeout: 15000 }).catch(() => {});
await page.waitForTimeout(4000);
await next();
await page.waitForSelector('#order-copy:not([hidden])', { timeout: 10000 }).catch(() => {});
check(await page.locator('#order-copy').isVisible(), 'copy panel appears when sending fails');
const composed = await page.locator('#order-copy-text').inputValue();
check(composed.includes('To: orders@hearthhoneybakery.com'), 'fallback email is addressed to orders@');
check(composed.includes('Order inquiry: 1 dozen, A treat for home, pickup on'), 'fallback subject carries occasion and pickup');
await mobile.close();

// Reduced motion
const reduced = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
const r = await reduced.newPage();
await r.goto(url + '/', { waitUntil: 'load' });
check((await r.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)) === 0, 'no running animations under prefers-reduced-motion');
await reduced.close();
const normal = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const n = await normal.newPage();
await n.goto(url + '/', { waitUntil: 'load' });
check((await n.evaluate(() => document.getAnimations().length)) > 0, 'steam animates when motion is allowed');
await normal.close();

await browser.close();
close();
if (failures) { console.error(`\n${failures} accessibility/behavior failure(s)`); process.exit(1); }
console.log('\nAll accessibility and behavior checks passed');
