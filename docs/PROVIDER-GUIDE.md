# DICT Region 3 - NOC Monitoring Ticketing — Quick Guide for Service Providers

**Website:** https://down-site-ticketing.vercel.app

DICT Region III uses this system to log Free Wi-Fi sites that are down, follow them up with your
company, and verify restoration. You see **only your own company's tickets**.

---

## 1. Set your password (first time only)

1. Open the **personal link** DICT sent you. It works **once** and expires after **24 hours**.
2. Type a new password twice, then save.
3. From now on, sign in at **https://down-site-ticketing.vercel.app/login** with your email and that password.

Link expired, or forgot your password? Reply to DICT and ask for a **new password link**.

## 2. When a site goes down

You get an email: **"[R3-2026-xxxxx] Site down: ticket opened: <site name>"**. Click the link
in the email (or sign in and open **Tickets**).

On the ticket page:

| Step | Button / box | What it means |
|---|---|---|
| 1 | **Acknowledge** | "We have seen this ticket." Please do this as soon as possible. |
| 2 | **Start work** | Your team is working on the site. |
| 3 | **Add a comment** → **Post comment** | Post updates and findings (e.g. "Technician dispatched", "Fiber cut, repair ongoing"). Posting an update also acknowledges the ticket. |

If the ticket is not acknowledged within **2 hours**, a reminder is sent. If the site stays down,
the ticket is **escalated automatically**: L1 → NOC, L2 → Account Manager, L3 → Management.
Follow-up emails continue until the site is restored.

## 3. When the site is back online — Request closure

Click **Request closure (restored)** (it appears after **Start work**). This form **is your Incident Report**. Fill in:

- **Restored at** — when the site actually came back online (Manila time).
- **Problem found**, **Cause of outage**, **Action taken**.
- **Beneficiary** — the person at the site who confirmed the Wi-Fi works (name, position e.g. School
  Principal / Brgy. Captain, contact number).
- **Signed beneficiary confirmation** (file).
- **Site photos — at least 2** (e.g. working access point and a speed test). JPG / PNG / WEBP, max 10 MB each.
- Incident report file and other supporting files are optional.

Click **Submit for DICT verification**. The ticket becomes **Pending verification**.

- **Approved** → the ticket is closed. Downtime counts from "down since" to your **Restored at** time.
  DICT's checking time is **not** counted against you.
- **Rejected** (with a reason) → the site is treated as still down and the clock keeps running.
  Fix the issue, then request closure again.

## 4. Time that should not count (exclusions)

If part of the downtime was outside your control (allowed by the contract), open the ticket and use
**Request an exclusion**: choose the type, the **From** and **To** time (Manila), remarks, and attach
proof. DICT approves or rejects it; only approved exclusions are subtracted.

## 5. Tips

- All times are shown in **Philippine time (Asia/Manila)**.
- Email notifications are automatic — **do not reply** to them. Post updates on the ticket instead.
- Each login is personal; please do not share your password.

**Questions:** DICT Region III Free Wi-Fi team — freewifiro3.noc@dict.gov.ph
