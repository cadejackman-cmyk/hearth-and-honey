# Hearth & Honey — website

The public site for Hearth & Honey Bakery, Draper, Utah. Live at https://hearthhoneybakery.com, hosted on **Cloudflare Pages** (project `hearth-and-honey`), built from the `main` branch of this repository.

Plain HTML, one CSS file, a few small scripts, and one server function for the order form. Pushing to `main` publishes within a minute or two. Pushing any other branch makes a private preview at `https://<branch>.hearth-and-honey.pages.dev`.

## Where things are

| Path | What it is |
|---|---|
| `index.html` | Home |
| `menu/index.html` | Cinnamon Rolls page (prices, ingredients, allergens, storage). The URL stays `/menu/`. |
| `about/index.html` | Meet Megan |
| `order/index.html` | Order inquiry form (one question per step), bulk orders, FAQ |
| `policies/index.html` | Ordering terms, privacy notice, accessibility statement |
| `404.html` | Not-found page |
| `assets/css/site.css` | All styling. Colors and type sizes are variables at the top. |
| `assets/js/order-core.js` | **Inquiry rules**: occasions, notice, validation, consent wording version, email text. Used by the page *and* the server. |
| `assets/js/order.js` | Inquiry form behavior in the browser (steps, review, Turnstile, sending, fallback) |
| `assets/js/site.js` | Mobile navigation |
| `assets/js/analytics.js` | Google Analytics 4 config |
| `functions/api/order.js` | Server function at `/api/order`: checks Turnstile, re-checks the order, emails it through Microsoft 365 |
| `_headers` | Security headers (Content-Security-Policy etc.) and cache lifetimes |
| `wrangler.toml` | Cloudflare Pages settings and the email recipients |
| `robots.txt`, `sitemap.xml`, `llms.txt`, `site.webmanifest` | Search-engine and AI-crawler files |
| `tools/build-site.mjs` | Pages build step: copies only the public files into `dist/` |
| `tools/` | Tests and helper scripts. Never published. |
| `docs/` | Design spec, plan, and `M365-SETUP.md` (Microsoft side of the order form) |

## How the order form works

1. The visitor answers one question per step: the occasion, the day, pickup or delivery (and address), optional details, then name, email, and optional phone. `order.js` checks each step before moving on. There is no roll count; Megan agrees on it by email.
2. The last step shows a review with Edit links and two required, unticked checkboxes: consent to be contacted about the inquiry, and agreement to the Terms of Use (with the homemade food disclosure) and Privacy Policy. Cloudflare Turnstile (free bot check) runs there and gives a one-time token.
3. The form posts to `/api/order`. `functions/api/order.js` verifies the token with Cloudflare, re-checks the inquiry with the same rules (`order-core.js`), and sends an email through Microsoft Graph. The email ends with a consent record (what they agreed to, the Terms version date, and the time sent):
   - **From:** `noreply@hearthhoneybakery.com` (a shared mailbox)
   - **To:** `megangjackman@gmail.com`
   - **CC:** `orders@hearthhoneybakery.com`
   - **Reply-To:** the customer, so pressing Reply answers them directly.
4. If sending fails, the visitor sees their inquiry in a copy box with an email link, so nothing is lost.

Recipients live in `wrangler.toml` (`MAIL_TO`, `MAIL_CC`, `MAIL_FROM`). Secrets live only in Cloudflare (Workers & Pages → hearth-and-honey → Settings → Variables and Secrets), set for both Production and Preview:

| Secret | What it is |
|---|---|
| `TURNSTILE_SECRET_KEY` | Turnstile widget "Hearth & Honey order form" secret (Cloudflare → Turnstile) |
| `MS_TENANT_ID` | Microsoft Entra tenant ID |
| `MS_CLIENT_ID` | App registration's Application (client) ID |
| `MS_CLIENT_SECRET` | App registration's client secret **value**. It expires; see `docs/M365-SETUP.md` for renewal. |

If any secret is missing, the form says ordering is unavailable and shows the email fallback.

## Everyday edits

**Voice.** The site speaks as "we/us" (Hearth & Honey) and refers to Megan by name. Keep new copy the same way.

**Change words.** Open the page, find the text, change it. The header and footer repeat in every page (`index.html`, `menu/`, `about/`, `order/`, `policies/`, `404.html`), so a change there goes in all six.

**Set the pickup location** (when chosen). Search all pages for `set pickup location` and `finalizing the exact spot` and replace them with the spot. Places: Home step 3, Cinnamon Rolls notes, Order form hint and FAQ (also in the FAQ JSON near the top of `order/index.html`), Policies → Pickup, About → What to expect, and `llms.txt`.

**Change prices.** Prices appear in several places, so change all of them together:
- `assets/js/order-core.js`: `PRICING_NOTE` (the price reminder in each inquiry email)
- `order/index.html`: the quick facts, the price line on the Details step, the FAQ answer, and the FAQ JSON near the top
- `index.html`, `menu/index.html`: the price list, the hero line, and the `offers` in the JSON near the top
- `policies/index.html` (Prices) and `llms.txt`

**Change notice (lead time).** `LEAD_DAYS` in `order-core.js`, plus every "2 days' notice" in the pages and `llms.txt`.

**Add a product later.** Add it to the Cinnamon Rolls page as a second card (copy the `card--feature` article), add it to the menu and product JSON, and then add a "Which treat?" step to the inquiry form: an `item` field in `order-core.js` (validation and email) and a new step in `order/index.html` and `order.js` (`STEPS` and `STEP_FIELDS`). Rename the nav item "Cinnamon Rolls" to "Menu" in all six pages.

**Swap in a real photo.** Every product card has a `PHOTO SLOT` comment. Put the photo in `assets/img/` (WebP or JPEG, about 800 px wide, under 150 KB) under a **new filename**, and replace the `<img>` as the comment shows.

**Expand Megan's bio.** `about/index.html`, look for the `BIO` comment.

**Legal text.** The homemade-food disclosure (footer, Cinnamon Rolls page, Policies, and the "Before you send" box on the order form) follows Utah Code 4-5a-104. Keep "Not for resale" and "Processed and prepared without state or local inspection" wherever it appears. Update the "Last updated" date on `/policies/` whenever you change policy text, and set `TERMS_VERSION` in `order-core.js` to the same date so each inquiry email records which version the customer accepted.

## Hosting (Cloudflare Pages)

Pages project settings (Workers & Pages → hearth-and-honey → Settings → Build):

- Production branch: `main`
- Build command: `node tools/build-site.mjs`
- Build output directory: `dist`
- Root directory: (blank)

Custom domains: `hearthhoneybakery.com` and `www.hearthhoneybakery.com`, both added under the project's Custom domains tab (Cloudflare creates the DNS records).

Caching: Cloudflare Pages caches the site at the edge and refreshes it on every deploy, so no manual purge is needed. `_headers` keeps fonts for a year and images for 30 days in browsers; if you replace an image, use a new filename.

Security headers come from `_headers`. If you add a third-party script or service, add its domain to the Content-Security-Policy there.

## Tools (optional)

Node 24+ and Chrome installed. From `tools/`: `npm install` once, then:

- `npm run serve`: preview at http://127.0.0.1:8080. The order form posts to a stand-in that always succeeds (or fails when the name contains "fail"), and Turnstile uses Cloudflare's test key.
- `npm run verify`: unit tests (order rules and the server function), contrast, HTML validation, links, structured data, axe accessibility plus keyboard checks, Lighthouse
- `npm run build:images`, `npm run build:illustrations`, `npm run fetch:fonts`: regenerate images, illustrations, fonts

To run the real server function locally: `node tools/build-site.mjs && npx wrangler pages dev`, with a `.dev.vars` file (git-ignored) holding the secrets. Use Turnstile's test secret `1x0000000000000000000000000000000AA` there.

Reports land in `tools/reports/` (ignored by git).
