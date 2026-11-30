/**
 * Admin → Sites delete (RLS): only the admin can delete a site, and never one that has tickets.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { signIn, siteId } from "./helpers";

let admin: SupabaseClient, eng: SupabaseClient;
let providerId = "";

beforeAll(async () => {
  [admin, eng] = await Promise.all([signIn("ADMIN"), signIn("ENGINEER")]);
  const { data } = await admin.from("sites").select("provider_id").eq("site_code", "TEST-R3-0001").single();
  providerId = data!.provider_id;
});

async function newSite(code: string) {
  const { data, error } = await admin
    .from("sites")
    .insert({ site_code: code, site_name: "[test] delete me", province: "Bataan", municipality: "Balanga City", provider_id: providerId })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as string;
}

describe("deleting sites", () => {
  it("an engineer cannot delete a site", async () => {
    const id = await newSite(`TEST-DEL-${Date.now()}-E`);
    const { data } = await eng.from("sites").delete().eq("id", id).select("id");
    expect(data ?? []).toEqual([]);
    const { count } = await admin.from("sites").select("id", { count: "exact", head: true }).eq("id", id);
    expect(count).toBe(1);
    await admin.from("sites").delete().eq("id", id);
  });

  it("the admin can delete a site without tickets", async () => {
    const id = await newSite(`TEST-DEL-${Date.now()}-A`);
    const { data, error } = await admin.from("sites").delete().eq("id", id).select("id");
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });

  it("a site with tickets cannot be deleted, even by the admin", async () => {
    const id = await siteId(admin, "TEST-R3-0004"); // has tickets from the email tests
    const { error } = await admin.from("sites").delete().eq("id", id);
    expect(error?.message ?? "").toMatch(/foreign key/i);
  });
});
