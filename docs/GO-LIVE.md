# Go-live guide (production)

Live app: https://down-site-ticketing.vercel.app
Production database: Supabase project `down-site-ticketing-prod` (`oslmmuydxhjzrgpdbmsu`).
Test database: `down-site-ticketing` (`xtyvbjyxabwkpueffzhu`), used by `npm run dev` and the tests.

## How updates reach the live site
1. Changes are made and tested on the laptop (test database).
2. `git push` → Vercel builds and publishes automatically (2–3 minutes).
3. Database changes (new files in `supabase/migrations/`) go to production with:
   ```powershell
   npx supabase db push --linked
   ```
   (CLI is linked to the production project.)

## Automatic email sending (every 5 minutes)
The production database calls the live app every 5 minutes when an email is queued. It needs the
same secret as `CRON_SECRET` in Vercel, stored once in the Supabase Vault:

1. Supabase → `down-site-ticketing-prod` → **SQL Editor** → New query.
2. Paste, replacing the text in quotes with your CRON_SECRET (the same value as in Vercel), and **Run**:
   ```sql
   select vault.create_secret('PASTE-YOUR-CRON-SECRET-HERE', 'cron_secret');
   ```
3. Delete the query text afterwards (do not save it).

Nothing is actually sent until both switches allow it (see below).

## Switching email on
1. Vercel → project → Settings → Environment Variables: add (Secret) `SMTP_USER`, `SMTP_PASSWORD`
   (Gmail **app password**), and (Config) `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`,
   `EMAIL_FROM=DICT R3 Free Wi-Fi <the-gmail-address>`.
2. Test first: set `EMAIL_MODE=redirect` in Vercel, redeploy; in the app **Admin → Settings → Email**
   set the test address and choose **Redirect**. Open a test ticket → the email arrives only at the test address.
3. Go live: `EMAIL_MODE=live` in Vercel, redeploy; in the app choose **Live** (tick the confirmation).

## DICT Google sign-in (@dict.gov.ph)
DICT IT may need to approve an OAuth app for the dict.gov.ph Google Workspace.

1. https://console.cloud.google.com → create a project (e.g. "DICT R3 Down-Site Ticketing").
2. **APIs & Services → OAuth consent screen**: User type **Internal** (only dict.gov.ph accounts; needs a
   dict.gov.ph Google account with permission) or **External**; app name, support email; save.
3. **Credentials → Create credentials → OAuth client ID** → Web application.
   - Authorised redirect URI: `https://oslmmuydxhjzrgpdbmsu.supabase.co/auth/v1/callback`
   - Copy the **Client ID** and **Client secret** (keep the secret private).
4. Supabase prod → **Authentication → Sign In / Providers → Google**: enable, paste Client ID and secret, save.
5. Supabase prod → **Authentication → URL Configuration**:
   - Site URL: `https://down-site-ticketing.vercel.app`
   - Redirect URLs: add `https://down-site-ticketing.vercel.app/auth/callback`
6. Vercel → Environment Variables (Config): `NEXT_PUBLIC_GOOGLE_LOGIN=on` → redeploy.

A person can only sign in with Google if an admin already added their @dict.gov.ph address under
**Admin → Users** (sign-up stays off). Providers keep using email + password.

## First-day checklist
- [x] Admin account works (2026-11-30).
- [ ] Add the second admin and engineers in **Admin → Users**.
- [ ] Providers with L1/L2/L3 emails in **Admin → Providers**.
- [ ] Import the real site masterlist (**Admin → Sites → Import from CSV**).
- [ ] Check **Admin → Settings**: SLA levels (defaults 24 h / 48 h), reminder hours, TOD Chief and provincial engineer emails.
- [x] Email timer migration pushed to production (2026-11-30).
- [x] Vault secret for the email timer (checked 2026-11-30: live site answered 200, secret matches).
- [x] Supabase prod: sign-up off (2026-11-30). Leaked-password protection: optional, if the plan allows.
- [x] Production database password reset (2026-11-30).
