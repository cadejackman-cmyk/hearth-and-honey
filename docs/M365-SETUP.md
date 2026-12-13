# Order form email: Microsoft 365 setup

The order form's server function (`functions/api/order.js`) sends each order through Microsoft Graph as
`noreply@hearthhoneybakery.com`, to `megangjackman@gmail.com` with `orders@hearthhoneybakery.com` in CC.
It signs in as an **app** (client-credentials flow), not as a person, so it needs an app registration that is
allowed to send mail **only** from the noreply mailbox.

Allow about 20 minutes, plus up to 2 hours for Exchange to apply the permission.

## What you need

- A Microsoft 365 admin account in the tenant that hosts `hearthhoneybakery.com` (Global Administrator, or
  Application Administrator plus Exchange Administrator).
- `noreply@hearthhoneybakery.com` (the sender) must be a real **mailbox**, either a user mailbox or a shared mailbox (shared mailboxes are
  free and need no license). An alias or a distribution group cannot send. Check in the Exchange admin center →
  Recipients → Mailboxes.
- PowerShell 7 or Windows PowerShell 5.1, with the Exchange Online module:
  `Install-Module ExchangeOnlineManagement -Scope CurrentUser`

## 1. Register the app (Microsoft Entra admin center)

1. https://entra.microsoft.com → **Identity → Applications → App registrations → New registration**.
2. Name: `Hearth & Honey website order form`. Supported account types: **Accounts in this organizational
   directory only**. Redirect URI: leave empty. **Register**.
3. On the app's Overview page, copy:
   - **Application (client) ID** → this is `MS_CLIENT_ID`
   - **Directory (tenant) ID** → this is `MS_TENANT_ID`
4. **Certificates & secrets → Client secrets → New client secret**. Description `cloudflare-pages`, expiry
   **24 months**. Copy the **Value** right away (it is shown once). This is `MS_CLIENT_SECRET`.
   Put a calendar reminder about two weeks before it expires (see "Renewing the secret" below).
5. **Do not** add the Microsoft Graph `Mail.Send` *application* permission under API permissions. Granted there,
   it lets the app send as **every** mailbox in the tenant. Step 2 grants the same permission limited to the
   noreply mailbox. (If you already added and consented `Mail.Send`, remove it: API permissions → `Mail.Send` → …
   → **Revoke admin consent**, then **Remove permission**. Microsoft's docs say an unscoped Entra grant cancels
   out the mailbox scope.)
6. Go to **Identity → Applications → Enterprise applications**, search for the same app name, and copy its
   **Object ID** from the Overview page. This is the *service principal* object ID, which differs from the object ID shown
   on the App registrations page. You need it in step 2.

## 2. Limit the app to the noreply mailbox (Exchange Online PowerShell)

This uses Exchange's *RBAC for Applications*, which replaces the older "application access policies".

```powershell
Connect-ExchangeOnline -UserPrincipalName you@yourtenant.com

$appId    = "<Application (client) ID from step 1.3>"
$spObject = "<Enterprise application Object ID from step 1.6>"

# Tell Exchange about the app
New-ServicePrincipal -AppId $appId -ObjectId $spObject -DisplayName "Hearth & Honey website order form"

# A scope that contains only the noreply mailbox
New-ManagementScope -Name "Hearth & Honey noreply mailbox" `
  -RecipientRestrictionFilter "PrimarySmtpAddress -eq 'noreply@hearthhoneybakery.com'"

# Allow Mail.Send, only inside that scope
New-ManagementRoleAssignment -Name "Hearth & Honey website - Mail.Send" `
  -Role "Application Mail.Send" -App $appId -CustomResourceScope "Hearth & Honey noreply mailbox"
```

Check it (this bypasses Exchange's permission cache, so it works right away):

```powershell
# Should list "Application Mail.Send" with InScope = True
Test-ServicePrincipalAuthorization -Identity $appId -Resource noreply@hearthhoneybakery.com

# Any other mailbox in the tenant should show InScope = False
Test-ServicePrincipalAuthorization -Identity $appId -Resource <another-mailbox@yourtenant.com>
```

Actual sending can take **30 minutes to 2 hours** to start working after the role assignment.

## 3. Make sure Gmail trusts the mail

Orders go to a Gmail address, so `hearthhoneybakery.com` needs working email authentication or Gmail may
put them in spam:

- **SPF**: a TXT record at `hearthhoneybakery.com` that includes `include:spf.protection.outlook.com`.
- **DKIM**: Microsoft Defender portal → Email & collaboration → Policies & rules → Threat policies → Email
  authentication settings → DKIM → `hearthhoneybakery.com` → enable. It asks for two CNAME records
  (`selector1._domainkey`, `selector2._domainkey`); add them in Cloudflare DNS (DNS only, not proxied).
- **DMARC**: a TXT record at `_dmarc.hearthhoneybakery.com`, for example `v=DMARC1; p=none; rua=mailto:orders@hearthhoneybakery.com`
  to start.

On the first test order, check Gmail's spam folder and mark the message "Not spam" if needed.

## 4. Give the values to Cloudflare

Cloudflare dashboard → **Workers & Pages → hearth-and-honey → Settings → Variables and Secrets**. Add each
as type **Secret**, for **Production** and again for **Preview**:

| Name | Value |
|---|---|
| `MS_TENANT_ID` | Directory (tenant) ID |
| `MS_CLIENT_ID` | Application (client) ID |
| `MS_CLIENT_SECRET` | Client secret value |

(`TURNSTILE_SECRET_KEY` is already set.) Then **Deployments → latest production deployment → … → Retry
deployment**, because new secrets apply only to new deployments.

The recipients are not secrets. They live in `wrangler.toml` (`MAIL_FROM`, `MAIL_TO`, `MAIL_CC`).

## 5. Test

Place a real order on the site (for example a half dozen, pickup, a date two days out, with "TEST" in the notes).
Within a few seconds the email should arrive at `megangjackman@gmail.com`, with a copy in the
`orders@` mailbox (CC), and in the Sent Items of `noreply@`. Pressing Reply should address the customer.

If it fails, the page shows the copy-and-email fallback. The cause is in Cloudflare → hearth-and-honey →
Functions/Logs (real-time logs). Typical messages:

| Log message | Meaning |
|---|---|
| `token HTTP 401 invalid_client` | Wrong or expired client secret, or wrong client ID |
| `token HTTP 400 ... tenant` | Wrong tenant ID |
| `sendMail HTTP 403 ErrorAccessDenied` | Role assignment not active yet (wait up to 2 hours), wrong scope, or `MAIL_FROM` not inside the scope |
| `sendMail HTTP 404 ... MailboxNotEnabledForRESTAPI` / `ResourceNotFound` | `noreply@` (`MAIL_FROM`) is not a mailbox (alias or group) |
| `not configured, missing ...` | A secret is not set for this environment (Production vs Preview) |
| `turnstile rejected` | Bot check failed. Normal for bots; if real customers hit it, check the widget's hostnames in Cloudflare → Turnstile |

## Renewing the secret

Before `MS_CLIENT_SECRET` expires: Entra → App registrations → the app → Certificates & secrets → New client
secret → update `MS_CLIENT_SECRET` in Cloudflare (Production and Preview) → Retry deployment → place a test
order → delete the old secret in Entra.
