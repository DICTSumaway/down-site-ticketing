# Progress and handoff notes

Read this after SPEC.md and CLAUDE.md. It says where the build stands so a new session does not
need the old conversation.

## Status (2026-11-30)

| Phase | Status | Notes |
|---|---|---|
| 1 Tickets, statuses, timeline | ✅ done | |
| 2 Login, roles, RLS, invites | ✅ done | email+password; one-time "set password" links (no email sent) |
| 3 Closure request = incident report, uploads, exclusions, downtime rule | ✅ done | SPEC 2A / 3 / 3A |
| 4 Monthly per-site service credits, reports (CSV/Excel), dashboard | ✅ done | |
| 5 SLA levels, 15-min pg_cron scheduler, breach flag, settings | ✅ done | |
| 6 Email module (log/redirect/live), email_log | ✅ done | real sending not yet tried (needs Gmail app password) |
| 7 Admin: providers, contracts, sites, CSV import, user edit | ✅ done | |
| 8 Deploy (Vercel), production Supabase, DICT Google login, scheduled email send | ✅ live | https://down-site-ticketing.vercel.app; remaining steps for Joshua in docs/GO-LIVE.md (Vault secret, Google OAuth, team accounts, masterlist) |
| 9 Auto-open tickets from monitoring | later | |

## After go-live (2026-11-30)
- Done: minimal navy UI + logos; New ticket = province/provider filters, site list closes on pick, outage photos, review page; auto Incident Management Report PDF (template = Joshua's Google Doc) on opening and on provider closure, attached to emails (email waits for the PDF, max 15 min); approval blocked without PDF; PDF links on ticket page + dashboard; Dashboard shortcut to NMS Region III (NMS blocks embedding, no API).
- Checked 2026-11-30: site fix is in prod (835 sites, 7 R3 provinces). Only 2 users (both admin). Provider emails entered by Joshua; gaps: DF (FPIAP) none, Data Lake L2+L3, Converge L2, iOne L3 (missing level → email logged as "skipped"). ITBS L1/L3 are Gmail addresses.
- Users created by Joshua (prod: 5 admin, 4 engineer, 1 viewer, no provider logins yet).
- Every email now always CCs all active admins + assigned engineer (migration `20261130124040`, applied to TEST; Joshua pushes to prod).
- Flaky: running the full `test:rls` can rarely fail the redirect-dispatch tests (other test files' emails land in the brief redirect window); re-run passes.
- Provider logins created (script, now removed): 23 provider accounts; 29 accounts not activated (prod, 2026-11-30).
- Account activation emails built: new user form tick box, Admin → Providers "Create logins & email links", Admin → Users "Not activated" status + "Resend activation email" (one / all). Same log/redirect/live switches as ticket emails; email_log event `account_activation` (link not stored). Code: `src/lib/email/account.ts`, `src/lib/users-admin.ts`.
- Ticket emails (migration `20261130140257`): one conversation per ticket (later emails `Re: <first subject>` + In-Reply-To/References headers), fixed CC list in setting `email_always_cc` (joshua.sumaway@, freewifi.ro3@), and no provider address → sent To DICT instead of skipped. Redirect test of a ticket email worked (2026-11-30).
- "Ticket cancelled" email (migration `20261130142805`): To provider NOC, CC AM (L2+) / management (L3) + DICT CCs, with the reason, same conversation.
- UI: left sidebar menu (icons, Tickets/Admin groups, collapsible, phone drawer), Admin tiles with icons, compact Users table actions. Joshua approved (2026-11-30).
- Monitoring page (/monitoring, DICT roles only): field guide Part 5 — flow, quick links, cloud tools, 24 monitored contracts, daily/monthly checklists (ticks in browser). Data in src/lib/monitoring/data.ts. Go-live (email Live) postponed by Joshua.
- Dashboard: Sites online now (offline = site with an unfinished ticket), online % tiles + bar, tables per province and per contract (src/lib/dashboard/online.ts, unit-tested). Providers see only their own sites (RLS).
- Renamed app to "DICT Region 3 - NOC Monitoring Ticketing" (UI, emails incl. migration 20261130154926 in prod, PDF, exports). New look: Public Sans, plain government style. URL unchanged.
- Sites cleanup (migration 20261130160203): B/C duplicate sites removed in PIALEOS RPS, PROVINET- Zambales, PROVINET- Pampanga, S&D Voucher (835 -> 612; Joshua expected 797, confirmed 612). R3-2026-00003 moved to PROV-III-0013A. Admin can delete sites without tickets; Sites page has a Contract filter.
- `.env.test.local` went missing once; `npm run test-users:seed` recreates it.
- Joshua may delete `.env.prod.local` (prod secret key, no longer needed).
- Sites synced with the implementation sheet tab "Active File" (migration 20261201025140): 831 sites. Added PIALEOS R3 (62), PICS MUNI Phase 2 (81), PICS PP Phase 3 (75), R3-PP2-PAM-001A. New providers Sinagtech Inc., GOVNET, Venn Mark Corp (no emails yet). PROVINET- Pampanga -> PROVINET (Sinagtech) + PROVINET - GOVNET (PROV-III-0049A); PROVINET- Zambales -> S&D Last Mile (Venn Mark); Mabalacat POP -> Sinagtech. Provider DICT FPIAP now has no sites. Kept R3-26-PPPA-NE-004A/NE-008A: the sheet repeats codes BAT-004A/NE-004B for both by mistake.
- Status 2026-12-01: prod has 831 sites.
- Reports page: "Monthly Service & Downtime Report (Word)" = DICT template, one contract, any date range (/reports/service-report). Logic: src/lib/reports/service-report.ts (+tests). Word = DICT template filled with docxtemplater (service-docx.ts); template src/lib/reports/templates/service-downtime-report.docx is made from docs/templates/...-ORIGINAL.docx by scripts/make-service-report-template.mjs (re-run if DICT changes the template). Options: whole contract or one site; for one site, Network Logs photos (browser shrinks to 1600px JPEG, max 6 per box, 4 MB total, POST /reports/service-report). One row per site (no AP list); Acceptance date and Network Logs left blank to fill by hand; service extension = sum of each calendar month band in the range; Prepared by = signed-in user.
- Speed: Vercel functions ran in iad1 (Washington) while the DB is in ap-southeast-1 (Singapore); vercel.json now pins functions to sin1. Note: listActiveSites (new-ticket form) has no paging; Supabase returns max 1000 rows, so page it if sites ever pass 1000. Email is in REDIRECT (SMTP set up in Vercel, redirect tests passed). NOT live: Joshua presents the app first.
- NEXT (in order): 1) changes from the presentation feedback; 2) go-live: Vercel EMAIL_MODE=live + redeploy, Admin > Settings > Email = Live; 3) Admin > Users > "Resend activation email to all not activated"; 4) fill provider email gaps (Sinagtech, GOVNET, Venn Mark new; DF none, Data Lake L2/L3, Converge L2, iOne L3); 5) deactivate the Joshua_test account.
- Unconfirmed: PDF says "Network Monitoring", template says "Networking Monitoring".

## Open items / decisions waiting
- Production: see the checklist at the end of `docs/GO-LIVE.md`. Prod DB `oslmmuydxhjzrgpdbmsu`; the Supabase CLI is linked to it (`npx supabase db push --linked` for new migrations); apply new migrations to the test project via MCP first and name the file with that version.
- SLA levels were changed in Settings to L2 = 72 h, L3 = 360 h (defaults 24/48). Confirm these are the real contract values.
- Second admin `freewifiro3.noc@dict.gov.ph`: Joshua adds it via Admin → Users.
- Provider email fields hold one address each; Joshua may want several per level (comma-separated) → small change if asked.
- Real masterlist CSV: if it has no unique site code per location, agree on one.
- Supabase "leaked password protection" (Auth settings) recommended; may need a paid plan.
- SPEC 9 items: preventive maintenance notice, exclusion proof types, DICT adding exclusions directly, bands per contract.

## How things are built (short)
- Next.js 16 (App Router, `cacheComponents` on: live-data pages export `instant = false`), Tailwind 4, Supabase.
- `src/lib/supabase/server.ts` = per-user client (RLS applies). `admin.ts` = secret key, only for user admin + email sending.
- All writes go through SECURITY DEFINER SQL functions that check the role (tickets, closures, exclusions, settings), or RLS policies (admin master data).
- Migrations: `supabase/migrations/` (applied via the Supabase MCP; file name = version in `list_migrations`).
- Downtime rules: `src/lib/tickets/downtime.ts` (ticket), `src/lib/reports/monthly.ts` (monthly per site) and SQL `public.site_month_downtime` (must stay identical: a live test compares them).
- Scheduler: `private.run_sla_scheduler`, pg_cron every 15 min. Emails: trigger `private.queue_ticket_email` → `email_log`; sender `src/lib/email/*`.

## Commands
```powershell
npm run dev            # app at http://localhost:3000
npm test               # unit tests (64)
npm run test:rls       # live tests against Supabase (74), needs .env.test.local
npm run test-users:seed  # (re)creates TEST users incl. admin.test@example.com; passwords → .env.test.local
npm run admin:bootstrap -- you@dict.gov.ph "Full Name"   # creates an admin, prints set-password link
```

## Gotchas learned
- Never read `.env.local` / `.env.test.local` contents (secrets); append with shell heredocs only.
- Live tests must read current SLA levels/settings (`loadSlaConfig`), never assume defaults.
- If Next.js dev shows odd "is not a function" or broken `.next/dev/types`, stop the dev server and move `.next` aside, then restart.
- Avoid regex-based file edits containing `|` (perl alternation garbled files twice); prefer the Edit tool or node scripts with exact strings.
- Each live test run leaves closed TEST tickets (tickets cannot be deleted by design). TEST-R3-0010 is an open report fixture on purpose.
