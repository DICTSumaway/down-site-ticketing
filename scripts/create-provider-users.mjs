// Creates a provider login for every L1 / L2 / L3 email in Admin → Providers, and writes a
// one-time "set your password" link for each one to provider-accounts.private.csv
// (that file is git-ignored; it never goes to GitHub). No email is sent.
//
// Run it yourself, so the links only appear on your computer:
//
//   npm run providers:accounts
//
// Uses SUPABASE_URL, SUPABASE_SECRET_KEY and NEXT_PUBLIC_SITE_URL from .env.prod.local.
// Safe to run again: existing accounts are kept, and every run makes FRESH links
// (a new link makes that person's older link stop working).
// Only one person's link:  npm run providers:accounts -- someone@company.com
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";

const PROD_SITE = "https://down-site-ticketing.vercel.app";
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
let site = process.env.NEXT_PUBLIC_SITE_URL || PROD_SITE;
if (site.includes("localhost")) site = PROD_SITE; // links must open the live app
const only = (process.argv[2] ?? "").toLowerCase();

if (!url || !key) {
  console.error("Missing SUPABASE_URL or SUPABASE_SECRET_KEY in .env.prod.local");
  process.exit(1);
}
console.log(`Database: ${url}`);
console.log(`Links open: ${site}\n`);

const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const LEVELS = [
  ["noc_email", "L1 NOC"],
  ["account_manager_email", "L2 Account Manager"],
  ["management_email", "L3 Management"],
];

const { data: providers, error: pErr } = await admin
  .from("providers")
  .select("id, name, short_code, noc_email, account_manager_email, management_email")
  .eq("active", true)
  .order("name");
if (pErr) throw pErr;

// One row per distinct email (the same address on two levels gets one login).
const wanted = new Map();
for (const p of providers) {
  for (const [col, label] of LEVELS) {
    const email = (p[col] ?? "").trim().toLowerCase();
    if (!email) continue;
    if (only && email !== only) continue;
    const prev = wanted.get(email);
    if (prev && prev.provider.id !== p.id) {
      console.log(`SKIP ${email}: listed under two companies (${prev.provider.short_code}, ${p.short_code}). Fix it in Admin → Providers.`);
      wanted.delete(email);
      continue;
    }
    if (prev) prev.levels.push(label);
    else wanted.set(email, { provider: p, levels: [label] });
  }
}

const rows = [["Provider", "Level", "Email (login)", "Set-password link", "Result"]];
for (const [email, { provider, levels }] of wanted) {
  const level = levels.join(" + ");
  let result;
  const { data: existing } = await admin.from("profiles").select("id, role, provider_id").eq("email", email).maybeSingle();
  if (existing) {
    if (existing.role !== "provider" || existing.provider_id !== provider.id) {
      console.log(`SKIP ${email}: already an account with another role/company. Check Admin → Users.`);
      continue;
    }
    result = "already existed, new link";
  } else {
    const fullName = `${provider.name} (${level})`;
    const { data, error } = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });
    if (error || !data.user) {
      console.log(`FAIL ${email}: ${error?.message ?? "could not create the account"}`);
      continue;
    }
    const { error: profErr } = await admin.from("profiles").insert({
      id: data.user.id,
      full_name: fullName,
      email,
      role: "provider",
      provider_id: provider.id,
    });
    if (profErr) {
      await admin.auth.admin.deleteUser(data.user.id);
      console.log(`FAIL ${email}: ${profErr.message}`);
      continue;
    }
    result = "created";
  }

  const { data: link, error: lErr } = await admin.auth.admin.generateLink({ type: "recovery", email });
  if (lErr || !link?.properties?.hashed_token) {
    console.log(`FAIL ${email}: account OK but the link failed (${lErr?.message}). Use Admin → Users → New password link.`);
    continue;
  }
  const u = new URL("/auth/confirm", site);
  u.searchParams.set("token_hash", link.properties.hashed_token);
  u.searchParams.set("type", "recovery");
  rows.push([provider.name, level, email, u.toString(), result]);
  console.log(`OK   ${provider.short_code.padEnd(10)} ${level.padEnd(20)} ${email}  (${result})`);
}

const csv = rows.map((r) => r.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(",")).join("\r\n");
writeFileSync("provider-accounts.private.csv", "﻿" + csv); // BOM so Excel shows it right
console.log(`\n${rows.length - 1} link(s) written to provider-accounts.private.csv (open it in Excel).`);
console.log("Each link works ONCE, and only for as long as Supabase allows (see docs/PROVIDER-GUIDE.md).");
