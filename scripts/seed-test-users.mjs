// Creates TEST accounts (example.com addresses, never real people) for development and the
// automated isolation test, with random passwords. Safe to run again: it resets the passwords.
// The passwords are written to .env.test.local (ignored by git), never printed.
//
//   npm run test-users:seed
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error("Missing SUPABASE_URL or SUPABASE_SECRET_KEY in .env.local");
  process.exit(1);
}
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const { data: providers, error: pErr } = await admin.from("providers").select("id, short_code");
if (pErr) throw pErr;
const providerId = (code) => providers.find((p) => p.short_code === code)?.id;

const USERS = [
  { env: "ADMIN", email: "admin.test@example.com", full_name: "TEST Admin", role: "dict_admin" },
  { env: "ENGINEER", email: "engineer.test@example.com", full_name: "TEST Engineer", role: "dict_engineer" },
  { env: "VIEWER", email: "viewer.test@example.com", full_name: "TEST Viewer", role: "viewer" },
  { env: "PROVIDER_ALPHA", email: "provider.alpha@example.com", full_name: "TEST Alpha NOC", role: "provider", provider: "ATT" },
  { env: "PROVIDER_BRAVO", email: "provider.bravo@example.com", full_name: "TEST Bravo NOC", role: "provider", provider: "BNT" },
];

const lines = ["# TEST accounts made by scripts/seed-test-users.mjs. Ignored by git. Re-run the script to reset."];

for (const u of USERS) {
  const password = randomBytes(18).toString("base64url");
  const { data: existing } = await admin.from("profiles").select("id").eq("email", u.email).maybeSingle();
  let id = existing?.id;

  if (id) {
    const { error } = await admin.auth.admin.updateUserById(id, { password, ban_duration: "none" });
    if (error) throw error;
  } else {
    const { data, error } = await admin.auth.admin.createUser({ email: u.email, password, email_confirm: true });
    if (error) throw error;
    id = data.user.id;
  }

  const { error: upErr } = await admin.from("profiles").upsert({
    id,
    full_name: u.full_name,
    email: u.email,
    role: u.role,
    provider_id: u.provider ? providerId(u.provider) : null,
    active: true,
  });
  if (upErr) throw upErr;

  lines.push(`TEST_${u.env}_EMAIL=${u.email}`, `TEST_${u.env}_PASSWORD=${password}`);
  console.log(`ok  ${u.role.padEnd(13)} ${u.email}`);
}

writeFileSync(".env.test.local", lines.join("\n") + "\n");
console.log("\nPasswords saved to .env.test.local (not in git).");
