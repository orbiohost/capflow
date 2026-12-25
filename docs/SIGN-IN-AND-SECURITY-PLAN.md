# Sign-in, email verification, payments and security

Written 2026-12-25. Status is kept at the end of this file.

## What was found

Severity: **A** = someone can take over or get paid things free, **B** = money or credits go wrong, **C** = tidy.

| # | Sev. | Hole | Fix |
|---|------|------|-----|
| 1 | A | Signing up with an address from `ADMIN_EMAILS` made that account an admin, without proof that the address is theirs | Admin only after the address is proven (email link or Google) |
| 2 | A | An upload link given to an AI assistant is signed with the same key as the login cookie, and the login check did not tell them apart: the link could be used as a login | The login check refuses every token made for something else |
| 3 | A | A paid plan's end date was only looked at in the browser. AI connectors, AI jobs and the caption worker kept the paid plan after it had ended | One rule for the end date, used in every place |
| 4 | A | Free credits again and again: no proof of address, `a.b+1@gmail.com` counts as new, delete the account and sign up again | Verified address, one free grant for each real address, remembered (as a hash) after deletion |
| 5 | A | A refund or a lost bank dispute left the plan and the credits in place | The webhook takes back what was paid for |
| 6 | A | With Razorpay test keys on the live site, a test card buys a real plan | On the live site test keys only work for admins |
| 7 | B | A crash while a payment was handled left it stuck for good, or gave the invoice or the credits twice on the next try | Every step happens once; a stuck payment is taken up again |
| 8 | B | Old open orders: two plans paid one after the other, a renewal that did not add its month, an old price paid much later | Dates are worked out when the money arrives; an order that can't be honoured is refunded |
| 9 | B | After a plan ended, bought credits could become unusable (the used credits of the old plan ate them) | Bought credits are counted on their own |
| 10 | B | A month from 31 January ended on 3 March | Ends on the last day of the month |
| 11 | B | "Transcribe again" on a project that was still working queued it, and charged it, twice | Refused while it works |
| 12 | C | Changing the password left other devices signed in; no "forgot password" | Both added |
| 13 | C | Translations had no limit for each user | Limit added |

Checked and fine: Razorpay signatures and amounts, prices always come from the server, invoices and
projects of others, uploads and media links, the safe download of outside links, connector sign-in
(PKCE, one-time codes), cross-site requests, admin routes, `npm audit` (0 known problems).

Known limits, not fixable in code alone:
- The watermark and the resolution of an export made **in the browser** are applied by the browser.
  Someone who changes the page's code can leave them out. Exports made on the server can't be changed.
- Paid plans get new credits on the 1st. Someone who buys on the 30th gets two allowances for one month.
  That is what the site promises today; counting from the day of purchase would close it.

## Phase 1: verification emails (Resend)

- New accounts get a link by email (24 hours, works once). Until it is opened: no uploads, no AI, no
  checkout, no connectors. The app shows "Check your email" with **Send again** (once a minute, 5 an hour).
- Opened where the user is logged in, the link confirms by itself. Anywhere else the page asks for one
  click, so mail scanners that open links do nothing.
- Accounts from before this change are not asked for anything.
- Without a Resend key everything works as before, except that nobody becomes admin by address alone.
- Forgot password: a link by email (1 hour, works once). It signs out every device and disconnects
  connectors. The answer is the same whether the address exists or not.

## Phase 2: Google

- "Continue with Google" on Sign up and Log in, shown once the Google keys are set.
- Google's answer goes server to server, tied to the browser it started in (state, nonce, PKCE).
- Same address as an existing account: signed in to that account. If its address was never proven, the old
  password and devices are removed first, so nobody can prepare an account for someone else's address.
- A Google account on a non-Google address does not open an existing password account by itself: log in,
  then connect Google under Account.
- Account page: connect, disconnect, set a password (for people who only use Google), delete the account.
- Windows and Android apps: Google does not allow its sign-in inside app windows, so the button is hidden
  there. People set a password with "Forgot password" and use that.

## Phase 3: payments and security

Numbers 1 to 13 above, each with a check in `npm run check:accounts`.

## What you have to set up

**1. Resend** (verification and password emails)
1. Make an account at resend.com, then Domains -> Add domain -> `framity.com`.
2. Add the DNS records it shows (SPF, DKIM) where the domain is managed, and wait for "Verified".
3. API Keys -> Create, permission "Sending access".
4. On the server, in `/opt/framity/server/.env`:
   ```
   RESEND_API_KEY="re_..."
   MAIL_FROM="Framity <hello@framity.com>"
   ```

**2. Google**
1. console.cloud.google.com -> make or pick a project -> Google Auth Platform -> Branding: app name, your
   support address, home page `https://framity.com`. It also asks for a privacy policy page, which the
   site does not have yet.
2. Audience: External, then **Publish app** (otherwise only test users can sign in).
3. Clients -> Create client -> Web application. Authorised redirect URIs, exactly:
   - `https://framity.com/api/auth/google/callback`
   - `http://localhost:3000/api/auth/google/callback` (for your computer)
4. In the same `.env`:
   ```
   GOOGLE_CLIENT_ID="....apps.googleusercontent.com"
   GOOGLE_CLIENT_SECRET="..."
   ```

**3. Razorpay** -> Webhooks -> the existing one -> also tick `refund.processed` and `payment.dispute.lost`.

After changing `.env`, restart the API container.

## Status

2026-12-25: phases 1, 2 and 3 are built. `npm run check:accounts` passes (31 checks, with Resend, Google and
Razorpay played by the test), and the pages were tried in a browser. Not tried yet with the real services:
that needs the keys above.
