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

## 3. Downtime and SLA clock rules (agreed)

1. **Clock start** = `down_since` — when the site actually went down (from monitoring). Defaults to ticket creation time; DICT can edit it (edit is logged).
2. **Provider submits closure** with `restored_at` (their claimed restoration time, cannot be in the future or before `down_since`).
3. **DICT approves** → downtime = `down_since` → `restored_at` of the **approved** closure request. DICT review time is never counted against the provider.
4. **DICT rejects** → that closure request is void. The clock is treated **as if it never stopped** (retroactive). Escalation level is recomputed from `down_since`.
5. If the provider closes again and DICT approves → downtime = `down_since` → the **latest approved** `restored_at`.
6. All closure attempts and rejections (with reasons) are kept permanently as evidence for penalty computation and disputes.

**Example:** Down Mon 08:00 → provider closes Mon 14:00 → DICT rejects Tue 10:00 (still down) → provider restores Tue 16:00 → DICT approves. **Downtime = 32 hrs.**

**SLA breach:** ticket is flagged `sla_breached` when downtime (or elapsed time, while still open) exceeds the contract's `restoration_sla_hours`.

---

## 4. Escalation matrix and automatic emails

All values below are **defaults, editable by `dict_admin`** in a settings screen (stored in the `sla_levels` table). Actual values to be confirmed against each contract.

| Level | Triggered when time since `down_since` ≥ | Email To | Email CC | Follow-up every |
|---|---|---|---|---|
| L1 | 0 h (ticket opened) | Provider NOC | Assigned DICT engineer | 4 h |
| L2 | 24 h | Provider account manager | + Provincial engineer | 8 h |
| L3 | 48 h | Provider management | + TOD Chief (configurable address) | 24 h |
| Breach | > contract `restoration_sla_hours` | (flag only, shown in reports) | — | — |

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

**Scheduler:** a job runs every 15 minutes (Supabase `pg_cron` calling a function/edge function) to recompute levels, flag breaches, and send due follow-ups. It must be idempotent (never double-send the same follow-up).

---

## 5. Data model (Supabase Postgres)

Store all timestamps in UTC (`timestamptz`); display in **Asia/Manila**.

- **providers** — id, name, short_code, noc_email, account_manager_email, management_email, phone, active
- **contracts** — id, provider_id, name, program (PIALEOS / PICS / SINAG / SUCs / PROVINET / other), restoration_sla_hours, start_date, end_date, active
- **sites** — id, site_code (unique), site_name, province, municipality, barangay, site_type (school, LGU, market, RHU, etc.), contract_id, provider_id, active
- **profiles** — id (= auth user id), full_name, email, role, provider_id (required when role = provider), province (optional), active
- **tickets** — id, ticket_no (format `R3-YYYY-NNNNN`), site_id, provider_id, contract_id, status, issue_category (no internet / equipment / power / other), description, down_since, opened_at, opened_by, assigned_engineer_id, acknowledged_at, current_level, last_followup_at, sla_breached, downtime_minutes (set on approval), restored_at (from approved request), closed_at, closed_by, cancelled_reason
- **closure_requests** — id, ticket_id, submitted_by, submitted_at, restored_at, cause_of_outage, action_taken, status (pending / approved / rejected), reviewed_by, reviewed_at, rejection_reason
- **ticket_events** (append-only audit log) — id, ticket_id, actor_id (null = system), event_type (created, edited, acknowledged, status_changed, comment, attachment_added, closure_requested, closure_approved, closure_rejected, escalated, followup_sent, verification_overdue, cancelled), from_status, to_status, remarks, metadata (jsonb), created_at. No updates or deletes allowed.
- **attachments** — id, ticket_id, closure_request_id (optional), uploaded_by, file_path (Supabase Storage), file_name, mime_type, created_at
- **sla_levels** — level, trigger_hours, to_recipients, cc_recipients, followup_interval_hours
- **settings** — key/value (TOD Chief email, provincial engineer emails per province, ack reminder hours, verification deadline hours, EMAIL_MODE, test address)
- **email_log** — id, ticket_id, event, to, cc, subject, body, mode, status (logged / sent / failed), error, created_at

---

## 6. Screens

1. **Login**
2. **Dashboard** — counts by status, open by province/provider, tickets near/over SLA (colour-coded: green / amber / red), pending DICT verification.
3. **Ticket list** — filters: status, province, provider, contract/program, level, breached, date range; search by ticket no / site code / name. Shows elapsed downtime live.
4. **New ticket** (DICT) — pick site (searchable by code/name); provider and contract fill in from the site; down_since; category; description; assigned engineer.
5. **Ticket detail** — header (status, level, elapsed time, SLA due), timeline of all events, comments, attachments, action buttons by role (Acknowledge, Update, Request Closure, Approve, Reject, Cancel).
6. **Closure request form** (provider) — restored_at, cause of outage, action taken, photos/attachments.
7. **Reports** — downtime per site / provider / contract / province per month; SLA compliance %; breached tickets; export CSV and Excel.
8. **Admin** — users & invites, providers, contracts, sites (CSV import), SLA levels, settings, email log.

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
| 3 | Closure requests + approval/rejection workflow; attachments; downtime calculation per Section 3 | The 32-hour example in Section 3 computes correctly |
| 4 | Reports + CSV/Excel export; dashboard | Monthly downtime per provider/site matches manual computation |
| 5 | SLA levels, scheduler, breach flags, settings screen | A test ticket escalates L1→L2→L3 by itself (use short test thresholds) |
| 6 | Email module (`log` → `redirect` → `live`), templates, email_log | All emails in Section 4 appear in email_log with correct recipients; redirect mode delivers to test address only |
| 7 | Admin screens (users, providers, contracts, sites CSV import) | Joshua can load the real site masterlist from CSV |
| 8 | Deploy to Vercel; production Supabase; DICT Google login | Team logs in from the live URL |
| 9 (later) | Auto-open tickets from Ruijie Cloud / Polaris monitoring APIs | A site that goes offline in monitoring gets a ticket automatically |

---

## 9. Open items (to confirm)

- Actual restoration SLA hours per contract/program
- Final escalation thresholds, follow-up intervals, and recipients per level
- TOD Chief and provincial engineer email addresses
- Sending email account and, later, whether DICT IT can authorize sending from a @dict.gov.ph address
- Whether DICT engineers should be limited to their own province's tickets
- Office/IT approval and data privacy review before real provider accounts are created
