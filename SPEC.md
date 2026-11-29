# Down-Site Ticketing System — Specification (v0.1)

**Owner:** Engr. Joshua P. Sumaway, Engineer III — DICT Region III, Technical Operations Division
**Program:** Free Public Internet Access Program (FPIAP)
**Purpose:** Track Free Wi-Fi site outages from report to verified restoration, with an audit trail, automatic SLA escalation, automatic email follow-ups, and a DICT approval step before any ticket is closed.

---

## 1. Users and roles

Login is **invite-only** (no public sign-up). An admin creates every account.

| Role | Who | Can do |
|---|---|---|
| `dict_admin` | Joshua | Everything. Manage users, providers, contracts, sites, SLA matrix, email settings. |
| `dict_engineer` | DICT R3 Free Wi-Fi team | Create tickets, assign to provider, edit ticket details, comment, approve/reject closure requests, cancel tickets (with reason), view all tickets and reports. |
| `provider` | ISP / service provider staff | See **only tickets of their own company**. Acknowledge, post updates/comments, upload attachments, submit a closure request (restoration report). Cannot approve, cancel, or edit DICT fields. |
| `viewer` | DICT management | Read-only: dashboard, tickets, reports. |

- DICT users: sign in with Google, restricted to `@dict.gov.ph` (fallback during development: email magic link).
- Provider users: email invite, sign in with email (magic link or password).
- Provider isolation MUST be enforced in the database with Supabase Row-Level Security, not only in the UI.

---

## 2. Ticket lifecycle

```
OPEN ──(provider acknowledges)──► ACKNOWLEDGED ──► IN_PROGRESS
                                                     │
                              (provider submits closure request / restoration report)
                                                     ▼
                                          PENDING_VERIFICATION
                                           │                │
                                DICT approves          DICT rejects (reason required)
                                           ▼                │
                                        CLOSED              └──► IN_PROGRESS
```

- `CANCELLED`: DICT only, from any non-closed status, reason required (duplicate, false alarm, wrong site).
- A provider may post updates in OPEN/ACKNOWLEDGED/IN_PROGRESS. Posting an update auto-acknowledges an OPEN ticket.
- If a site goes down again after CLOSED, a **new ticket** is opened (link to previous ticket optional).
- Every action is written to the append-only event log (Section 5).

---

## 2A. Closure request = incident report (agreed)

When the provider asks DICT to verify that a site is restored (IN_PROGRESS → PENDING_VERIFICATION), they must submit a closure request. The form answers **are the incident report**; no separate report file is needed (one may be attached optionally). The system shows a printable incident report for each closure request.

Required answers:
1. **Restored at**: date and time the site came back (not in the future, not before `down_since`).
2. **Problem found**: what the problem was.
3. **Cause of outage**.
4. **Action taken**.
5. **Beneficiary confirmation**: name, position, contact number, and date/time the beneficiary confirmed the site is working.

Required attachments:
- **At least 2 site photos** (for example the working access point and a speed test or connected-device screenshot).
- **Signed beneficiary confirmation**: a photo or scan of the signed confirmation.

Optional: incident report file, other supporting files.

Rules:
- The request cannot be submitted until every required answer and attachment is present. This is checked in the database, not only on screen.
- Allowed file types: JPG, PNG, WEBP, PDF (photos must be images). Size limit per file to be set in Phase 3 (proposed 10 MB).
- Files are stored in Supabase Storage. Provider isolation applies: a provider can only see files of their own company's tickets.
- DICT reviews the answers and attachments, then approves or rejects (Section 2, Section 3). A rejected request and its attachments are kept permanently as evidence.

---

## 3. Downtime and SLA clock rules (agreed)

1. **Clock start** = `down_since` — when the site actually went down (from monitoring). Defaults to ticket creation time; DICT can edit it (edit is logged).
2. **Provider submits closure** with `restored_at` (their claimed restoration time, cannot be in the future or before `down_since`).
3. **DICT approves** → downtime = `down_since` → `restored_at` of the **approved** closure request. DICT review time is never counted against the provider.
4. **DICT rejects** → that closure request is void. The clock is treated **as if it never stopped** (retroactive). Escalation level is recomputed from `down_since`.
5. If the provider closes again and DICT approves → downtime = `down_since` → the **latest approved** `restored_at`.
6. All closure attempts and rejections (with reasons) are kept permanently as evidence for penalty computation and disputes.

**Example:** Down Mon 08:00 → provider closes Mon 14:00 → DICT rejects Tue 10:00 (still down) → provider restores Tue 16:00 → DICT approves. **Downtime = 32 hrs.**

**SLA:** there is no per-ticket hour limit. The SLA is the **monthly per-site availability table** in Section 3A. A ticket is flagged `sla_breached` when its site's downtime for the month exceeds the 0% band (more than 2,160 minutes).

---

## 3A. Monthly availability and service credits (agreed)

The contract SLA is measured **per site, per calendar month** (months in Asia/Manila time).

**Service credit bands** (defaults, editable by `dict_admin`, stored in `service_credit_bands`):

| Downtime from (min) | Downtime to (min) | Monthly availability | Service credit (% of month) | Days of extension service |
|---|---|---|---|---|
| 0 | 2,160 | 95 – 100% | 0% | 0 |
| 2,161 | 4,320 | 90 – 94.99% | 20% | 6 |
| 4,321 | 8,640 | 80 – 89.99% | 40% | 12 |
| 8,641 | 12,960 | 70 – 79.99% | 60% | 18 |
| 12,961 | 21,600 | 50 – 69.99% | 80% | 24 |
| 21,601 | and above | < 50% | 100% | 30 |

Rules:
1. **Minutes are authoritative.** The band is chosen by total downtime minutes, not by the availability % (the % column assumes a 30-day month and is for display only). Downtime is counted in whole minutes.
2. **Monthly site downtime** = sum of each ticket's downtime minutes for that site that fall inside the month, **minus approved exclusions**. If periods overlap, each minute is counted once.
3. **Tickets crossing months are split** at midnight Asia/Manila. Example: down Jan 31 20:00 → restored Feb 1 04:00 = 240 min in January + 240 min in February.
4. **Open tickets keep counting.** A ticket not yet closed counts up to now (for the current month) or to the end of the month (for past months), and continues into the next month. This includes tickets in PENDING_VERIFICATION and tickets whose closure was rejected (Section 3 rule 4).
5. A closed ticket counts from `down_since` to its approved `restored_at` (Section 3 rule 3).
6. **SLA colour on screens** (per site, current month): green below 75% of 2,160 min; amber from 75% up to 2,160 min; red above 2,160 min.
7. Reports show per site per month: total downtime, excluded minutes, net downtime, availability %, band, service credit %, extension days.

**Exclusions** (time not counted against the provider):
- Types: `power_interruption`, `preventive_maintenance`, `force_majeure`.
- Recorded as **excluded time periods** on a ticket (start, end, type, remarks, proof attachments). Only those minutes are removed. Example: a 20-hour outage containing a 5-hour power interruption counts 15 hours.
- An excluded period must lie within the ticket's downtime (between `down_since` and `restored_at`, or now if still open).
- **Provider requests, DICT approves:** the provider submits the exclusion with proof; a DICT engineer approves or rejects it (reason required for rejection). Only **approved** exclusions are subtracted. Every request, approval and rejection is kept permanently and written to the event log.

---

## 4. Escalation matrix and automatic emails

All values below are **defaults, editable by `dict_admin`** in a settings screen (stored in the `sla_levels` table). Actual values to be confirmed against each contract.

| Level | Triggered when time since `down_since` ≥ | Email To | Email CC | Follow-up every |
|---|---|---|---|---|
| L1 | 0 h (ticket opened) | Provider NOC | Assigned DICT engineer | 4 h |
| L2 | 24 h | Provider account manager | + Provincial engineer | 8 h |
| L3 | 48 h | Provider management | + TOD Chief (configurable address) | 24 h |
| Breach | site's monthly downtime > 2,160 min (Section 3A) | (flag only, shown in reports) | — | — |

Other timers:
- **Acknowledgement reminder:** if OPEN for more than 2 h without provider acknowledgement → reminder to provider NOC.
- **While PENDING_VERIFICATION:** provider follow-ups pause. **DICT verification deadline = 24 h** — if exceeded, reminder to the assigned engineer; after another 24 h, to `dict_admin`.
- **After rejection:** provider follow-ups resume at the level computed from `down_since`.

Emails sent automatically:
| Event | To |
|---|---|
| Ticket opened | Provider NOC, CC assigned engineer |
| Follow-up (per level interval) | Per level above |
| Escalated to a higher level | Per new level |
| Closure request submitted | Assigned engineer |
| Closure approved (ticket closed) | Provider contacts, CC assigned engineer |
| Closure rejected (with reason) | Provider contacts, CC assigned engineer |
| Verification overdue | Assigned engineer, then admin |

- Every email includes ticket number, site code/name, location, down since, elapsed time, current level, and a link to the ticket.
- Every email (sent or failed) is written to `email_log` and to the ticket's event log.
- **Development safety:** an `EMAIL_MODE` setting — `log` (default: never sends, just records in `email_log` and console), `redirect` (sends everything to one test address), `live`. Real ISP addresses must never receive email until `live` is turned on deliberately.
- **Two switches (as built in Phase 6):** the app's Settings page holds the email mode (applied when each email is created), and the server's `EMAIL_MODE` in `.env.local` caps what the server may send (`log` = nothing, `redirect` = redirect-mode emails only, `live` = redirect and live). An email is sent only if both allow it.
- Missing recipient addresses (e.g. no provincial engineer email for a province) are listed on the email; an email with no "To" address is recorded as skipped.
- In development, queued emails are sent right after the user action that created them, or with "Send queued now" on the Email log page; scheduler-created emails are sent by a scheduled call in production (Phase 8).

**Scheduler:** a job runs every 15 minutes (Supabase `pg_cron` calling a function/edge function) to recompute levels, flag breaches, and send due follow-ups. It must be idempotent (never double-send the same follow-up).

---

## 5. Data model (Supabase Postgres)

Store all timestamps in UTC (`timestamptz`); display in **Asia/Manila**.

- **providers** — id, name, short_code, noc_email, account_manager_email, management_email, phone, active
- **contracts** — id, provider_id, name, program (PIALEOS / PICS / SINAG / SUCs / PROVINET / other), start_date, end_date, active (no per-ticket SLA hours; the SLA is Section 3A)
- **sites** — id, site_code (unique), site_name, province, municipality, barangay, site_type (school, LGU, market, RHU, etc.), contract_id, provider_id, active
- **profiles** — id (= auth user id), full_name, email, role, provider_id (required when role = provider), province (optional), active
- **tickets** — id, ticket_no (format `R3-YYYY-NNNNN`), site_id, provider_id, contract_id, status, issue_category (no internet / equipment / power / other), description, down_since, opened_at, opened_by, assigned_engineer_id, acknowledged_at, current_level, last_followup_at, sla_breached, downtime_minutes (set on approval), restored_at (from approved request), closed_at, closed_by, cancelled_reason
- **closure_requests** — id, ticket_id, submitted_by, submitted_at, restored_at, problem_found (what the problem was), cause_of_outage, action_taken, beneficiary_name, beneficiary_position, beneficiary_contact_no, beneficiary_confirmed_at, status (pending / approved / rejected), reviewed_by, reviewed_at, rejection_reason. This row is the provider's **incident report** (Section 2A).
- **ticket_events** (append-only audit log) — id, ticket_id, actor_id (null = system), event_type (created, edited, acknowledged, status_changed, comment, attachment_added, closure_requested, closure_approved, closure_rejected, exclusion_requested, exclusion_approved, exclusion_rejected, escalated, followup_sent, verification_overdue, cancelled, email), from_status, to_status, remarks, metadata (jsonb), created_at. No updates or deletes allowed.
- **downtime_exclusions** — id, ticket_id, exclusion_type (power_interruption / preventive_maintenance / force_majeure), excluded_from, excluded_to, remarks, status (pending / approved / rejected), submitted_by, submitted_at, reviewed_by, reviewed_at, rejection_reason. Kept permanently.
- **service_credit_bands** — id, downtime_from_min, downtime_to_min (null = and above), availability_label, credit_percent, extension_days
- **attachments** — id, ticket_id, closure_request_id (optional), exclusion_id (optional), kind (site_photo / beneficiary_confirmation / incident_report / exclusion_proof / other), uploaded_by, file_path (Supabase Storage), file_name, mime_type, created_at
- **sla_levels** — level, trigger_hours, to_recipients, cc_recipients, followup_interval_hours
- **settings** — key/value (TOD Chief email, provincial engineer emails per province, ack reminder hours, verification deadline hours, EMAIL_MODE, test address)
- **email_log** — id, ticket_id, event, to, cc, subject, body, mode, status (logged / sent / failed), error, created_at

---

## 6. Screens

1. **Login**
2. **Dashboard** — counts by status, open by province/provider, tickets near/over SLA (colour-coded: green / amber / red), pending DICT verification.
3. **Ticket list** — filters: status, province, provider, contract/program, level, breached, date range; search by ticket no / site code / name. Shows elapsed downtime live.
4. **New ticket** (DICT) — pick site (searchable by code/name); provider and contract fill in from the site; down_since; category; description; assigned engineer.
5. **Ticket detail** — header (status, level, elapsed time, site's downtime this month vs. 2,160 min), timeline of all events, comments, attachments, exclusions (with status), action buttons by role (Acknowledge, Update, Request Closure, Approve, Reject, Cancel, Request Exclusion, Approve/Reject Exclusion).
6. **Closure request form** (provider) — the incident report and proof described in Section 2A; a printable incident report view of each closure request.
7. **Exclusion request form** (provider) — type, excluded from/to, remarks, proof attachments.
8. **Reports** — per site per month: downtime, excluded minutes, net downtime, availability %, service credit %, extension days (Section 3A); totals per provider / contract / province; breached sites; export CSV and Excel.
9. **Admin** — users & invites, providers, contracts, sites (CSV import), SLA levels, service credit bands, settings, email log.

---

## 7. Tech stack and conventions

- **Next.js** (App Router, TypeScript) + **Tailwind CSS**
- **Supabase**: Postgres, Auth, Row-Level Security, Storage (attachments), pg_cron (scheduler)
- **Email**: SMTP (DICT Gmail account initially) behind a small email module so the provider can be swapped later
- **Hosting (later)**: Vercel for the web app; Supabase for database and scheduler
- Database changes only through SQL migrations kept in the repo
- Secrets only in `.env.local` (never committed); provide `.env.example`
- Development machine: Windows 11, PowerShell

---

## 8. Build phases and acceptance criteria

Build **one phase at a time**. Stop after each phase so Joshua can test it.

| Phase | Scope | Done when |
|---|---|---|
| 1 | Project setup; Supabase project; tables for providers, contracts, sites, tickets, ticket_events; seed test data (2 fake providers, 2 contracts, ~10 fake sites); ticket list, new ticket, ticket detail with status changes and event log | A ticket can be opened, moved through statuses, and closed; every change appears in the timeline |
| 2 | Auth + roles + RLS; profiles; invite flow; role-based buttons | A test provider user sees only their company's tickets and cannot approve |
| 3 | Closure requests with incident report, beneficiary confirmation and photos (Section 2A) + approval/rejection workflow; attachments; downtime calculation per Section 3; exclusion requests + approval (Section 3A); remove per-ticket SLA hours | The 32-hour example in Section 3 computes correctly; a closure request cannot be submitted without the required answers, 2 site photos and the signed beneficiary confirmation; an approved exclusion reduces downtime by exactly its minutes, a rejected one does not |
| 4 | Monthly per-site availability and service credits (Section 3A); service credit bands table; reports + CSV/Excel export; dashboard | Monthly downtime per provider/site matches manual computation, including a ticket that crosses months, an open ticket, and an exclusion; band boundaries (2,160 / 2,161 min etc.) pick the right credit |
| 5 | SLA levels, scheduler, breach flags, settings screen | A test ticket escalates L1→L2→L3 by itself (use short test thresholds) |
| 6 | Email module (`log` → `redirect` → `live`), templates, email_log | All emails in Section 4 appear in email_log with correct recipients; redirect mode delivers to test address only |
| 7 | Admin screens (users, providers, contracts, sites CSV import) | Joshua can load the real site masterlist from CSV |
| 8 | Deploy to Vercel; production Supabase; DICT Google login | Team logs in from the live URL |
| 9 (later) | Auto-open tickets from Ruijie Cloud / Polaris monitoring APIs | A site that goes offline in monitoring gets a ticket automatically |

---

## 9. Open items (to confirm)

- Whether preventive maintenance must be notified in advance (and how many days) to qualify as an exclusion
- What proof is required for each exclusion type (e.g. power utility advisory, PAGASA/NDRRMC bulletin)
- Whether DICT engineers may add an exclusion directly, without a provider request
- Whether the service credit bands differ per contract/program (currently one table for all)
- Final escalation thresholds, follow-up intervals, and recipients per level
- TOD Chief and provincial engineer email addresses
- Sending email account and, later, whether DICT IT can authorize sending from a @dict.gov.ph address
- Whether DICT engineers should be limited to their own province's tickets
- Office/IT approval and data privacy review before real provider accounts are created
