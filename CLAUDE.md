# Instructions for Claude Code

Read `SPEC.md` before doing anything. It is the source of truth for this project.

## About the owner
Joshua is an electronics engineer (DICT Region III), new to coding and learning through this project. He is strong on requirements and testing, not on code.
- Explain what you did and how to test it in plain language after each step.
- When you need him to do something (sign in, click a link, paste a key), give exact, numbered steps.
- Prefer simple, well-known solutions over clever ones.

## How to work
- Build **one phase from SPEC.md Section 8 at a time**. At the end of each phase, stop, summarize what was built, and give a short test checklist matching that phase's "Done when". Do not start the next phase until Joshua says so.
- Commit to git after every working step with a clear message.
- Database changes only via SQL migration files in the repo.
- Never commit secrets. Keep them in `.env.local`; keep `.env.example` updated.
- Email: default `EMAIL_MODE=log`. Never send real email unless Joshua explicitly switches to `live`.
- Store timestamps in UTC; display in Asia/Manila.
- Provider data isolation must be enforced with Supabase Row-Level Security.
- The downtime rule in SPEC.md Section 3 is a business rule — write automated tests for it, including the 32-hour example.

## Environment
- Windows 11, PowerShell. Node.js v24, npm 12, Git 2.56.
- Supabase and Vercel accounts exist. Vercel deployment is Phase 8 only.
