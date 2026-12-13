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

await page.goto(url + '/order/?qty=12', { waitUntil: 'load' });
check((await page.locator('#quantity').inputValue()) === '12', '?qty= preselects the quantity');
check(!(await page.locator('#quantity option[value="1"]').count()), 'no single-roll option');
check((await page.locator('#order-total').textContent()).includes('$31.99'), 'price shows for the chosen quantity');
check((await page.locator('#date').getAttribute('min')) !== null, 'date field has a min set by script');
check(await page.locator('#address-field').isHidden(), 'address field hidden until delivery is chosen');
await page.locator('#order-form button[type=submit]').click();
check(await page.locator('#order-errors').isVisible(), 'error summary appears on an empty submit');
check(await page.evaluate(() => document.activeElement?.id === 'order-errors'), 'error summary receives focus');
check((await page.locator('#name').getAttribute('aria-invalid')) === 'true', 'invalid field is marked aria-invalid');
check((await page.locator('#fulfillment-error').textContent()).length > 0, 'pickup/delivery error is shown');
check((await page.locator('#agree-error').textContent()).length > 0, 'terms checkbox error is shown');
await page.locator('#order-errors a').first().click();
check(await page.evaluate(() => document.activeElement?.id === 'name'), 'error summary link moves focus to the field');
await page.fill('#name', 'Sam Lee');
check((await page.locator('#name').getAttribute('aria-invalid')) === 'false', 'error clears when the field is corrected');
await page.fill('#email', 'sam@example.com');
await page.fill('#date', await page.locator('#date').getAttribute('min'));
// Keyboard: reach the delivery radio and choose it with the arrow keys
await page.locator('#fulfillment-pickup').focus();
await page.keyboard.press('Space');
check(await page.locator('#fulfillment-pickup').isChecked(), 'Space selects pickup');
await page.keyboard.press('ArrowRight');
check(await page.locator('#fulfillment-delivery').isChecked(), 'arrow key moves to delivery');
check(await page.locator('#address-field').isVisible(), 'address field appears for delivery');
check((await page.locator('#order-total').textContent()).includes('delivery fee'), 'total mentions the delivery fee');
await page.fill('#address', '123 Main St, Provo');
await page.locator('#agree').focus();
await page.keyboard.press('Space');
check(await page.locator('#agree').isChecked(), 'terms checkbox toggles with Space');
// Turnstile test key passes on 127.0.0.1; wait for its token (needs network to challenges.cloudflare.com).
await page.waitForFunction(() => document.querySelector('#turnstile iframe'), null, { timeout: 15000 }).catch(() => {});
await page.waitForTimeout(4000);
await page.locator('#order-form button[type=submit]').click();
await page.waitForSelector('#order-done:not([hidden])', { timeout: 10000 }).catch(() => {});
check(await page.locator('#order-done').isVisible(), 'thank-you panel appears after a successful send');
check(await page.evaluate(() => document.activeElement?.id === 'order-done'), 'thank-you panel receives focus');
check((await page.locator('#order-done-text').textContent()).includes('sam@example.com'), 'thank-you text repeats the email');

// Failure path: the copy-and-email fallback
await page.goto(url + '/order/?qty=6', { waitUntil: 'load' });
await page.fill('#name', 'Sam fail');
await page.fill('#email', 'sam@example.com');
await page.fill('#date', await page.locator('#date').getAttribute('min'));
await page.check('#fulfillment-pickup');
await page.check('#agree');
await page.waitForTimeout(4000);
await page.locator('#order-form button[type=submit]').click();
await page.waitForSelector('#order-copy:not([hidden])', { timeout: 10000 }).catch(() => {});
check(await page.locator('#order-copy').isVisible(), 'copy panel appears when sending fails');
const composed = await page.locator('#order-copy-text').inputValue();
check(composed.includes('To: orders@hearthhoneybakery.com'), 'fallback email is addressed to orders@');
check(composed.includes('Half dozen (6 rolls) for pickup'), 'fallback subject carries quantity and pickup');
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
