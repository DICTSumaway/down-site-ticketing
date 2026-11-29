// Creates (or finds) a DICT admin account and prints a one-time "set your password" link.
// Run it yourself in a terminal, so the link only appears on your screen:
//
//   npm run admin:bootstrap -- you@dict.gov.ph "Your Full Name"
//
// Uses SUPABASE_SECRET_KEY from .env.local. No email is sent.
import { createClient } from "@supabase/supabase-js";

const [email, ...nameParts] = process.argv.slice(2);
const fullName = nameParts.join(" ").trim();
if (!email || !email.includes("@") || !fullName) {
  console.error('Usage: npm run admin:bootstrap -- you@dict.gov.ph "Your Full Name"');
  process.exit(1);
}

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
if (!url || !key) {
  console.error("Missing SUPABASE_URL or SUPABASE_SECRET_KEY in .env.local");
  process.exit(1);
}
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const normalized = email.toLowerCase();

// 1. Find or create the login account.
let userId;
const { data: existing } = await admin.from("profiles").select("id, role").eq("email", normalized).maybeSingle();
if (existing) {
  userId = existing.id;
  if (existing.role !== "dict_admin") {
    console.error(`${normalized} already exists with role ${existing.role}. Change it in Admin → Users instead.`);
    process.exit(1);
  }
  console.log(`Account already exists for ${normalized}.`);
} else {
  const { data, error } = await admin.auth.admin.createUser({
    email: normalized,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (error) {
    console.error("Could not create the account:", error.message);
    process.exit(1);
  }
  userId = data.user.id;
  const { error: pErr } = await admin
    .from("profiles")
    .insert({ id: userId, full_name: fullName, email: normalized, role: "dict_admin" });
  if (pErr) {
    await admin.auth.admin.deleteUser(userId);
    console.error("Could not create the profile:", pErr.message);
    process.exit(1);
  }
  console.log(`Created DICT admin account for ${fullName} <${normalized}>.`);
}

// 2. One-time link to set the password.
const { data: link, error: linkErr } = await admin.auth.admin.generateLink({ type: "recovery", email: normalized });
if (linkErr) {
  console.error("Could not make the link:", linkErr.message);
  process.exit(1);
}
const u = new URL("/auth/confirm", site);
u.searchParams.set("token_hash", link.properties.hashed_token);
u.searchParams.set("type", "recovery");
console.log("\nOpen this link in your browser to set your password (works once, about 1 hour):\n");
console.log(u.toString());
console.log("");
