/**
 * Phase 7 "Done when": the admin can load the site masterlist from CSV.
 * Uses the same parsing, checking and saving code as the Import screen, signed in as the TEST
 * admin. Re-running is safe: sites are matched by site code (second run = updates only).
 * The TEST-IMP sites are set inactive at the end so they do not clutter the New ticket list.
 */
import Papa from "papaparse";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applySiteImport } from "@/lib/admin/apply-import";
import { guessMapping, missingRequired, prepareRows } from "@/lib/admin/site-import";
import { signIn } from "./helpers";

const CSV = `Site ID,Name of Site,PROVINCE,City/Municipality,Brgy,Category,Service Provider,Contract,Program,Status
test-imp-0001,TEST IMP Bongabon Central School,NUEVA ECIJA,Bongabon,Poblacion,Public School,TEST Import Provider Inc.,TEST IMPORT Contract A,PICS Public Places,Active
TEST-IMP-0001,TEST IMP Bongabon Central School,Nueva Ecija,Bongabon,Poblacion,Public School,TEST Import Provider Inc.,TEST IMPORT Contract A,PICS,Active
TEST-IMP-0002,TEST IMP Orani Municipal Hall,bataan,Orani,,LGU,ATT,TEST PIALEOS Lot 1 - Alpha,,Active
TEST-IMP-0003,TEST IMP Capas RHU,Tarlac,Capas,,RHU,Alpha Telecom Test Inc.,,,Expired
TEST-IMP-0004,TEST IMP Wrong Contract,Zambales,Iba,,,Alpha Telecom Test Inc.,TEST PICS Batch 2 - Bravo,,
TEST-IMP-0005,,Aurora,Baler,,,ATT,,,`;

let admin: SupabaseClient, eng: SupabaseClient, alpha: SupabaseClient;

function load() {
  const parsed = Papa.parse<Record<string, string>>(CSV, { header: true, skipEmptyLines: false });
  const mapping = guessMapping(parsed.meta.fields ?? []);
  return { mapping, prepared: prepareRows(parsed.data, mapping) };
}

beforeAll(async () => {
  [admin, eng, alpha] = await Promise.all([signIn("ADMIN"), signIn("ENGINEER"), signIn("PROVIDER_ALPHA")]);
});

afterAll(async () => {
  await admin.from("sites").update({ active: false }).like("site_code", "TEST-IMP-%");
});

describe("CSV masterlist import (as the DICT admin)", () => {
  it("maps the columns and checks the rows before saving", () => {
    const { mapping, prepared } = load();
    expect(missingRequired(mapping)).toEqual([]);
    expect(prepared.rows.map((r) => r.site_code)).toEqual(["TEST-IMP-0001", "TEST-IMP-0002", "TEST-IMP-0003", "TEST-IMP-0004"]);
    expect(prepared.merged).toBe(1); // the repeated AP row of TEST-IMP-0001
    expect(prepared.errors).toEqual([{ line: 7, message: "Missing site name." }]);
  });

  it("a check (dry run) saves nothing and reports what would happen", async () => {
    const { prepared } = load();
    const before = await admin.from("sites").select("id", { count: "exact", head: true }).like("site_code", "TEST-IMP-%");
    const r = await applySiteImport(admin, prepared.rows, { createMissing: true, dryRun: true });
    expect(r.inserted + r.updated).toBe(3);
    expect(r.errors).toEqual([
      { line: 6, message: 'Contract "TEST PICS Batch 2 - Bravo" belongs to a different provider than "Alpha Telecom Test Inc.".' },
    ]);
    const after = await admin.from("sites").select("id", { count: "exact", head: true }).like("site_code", "TEST-IMP-%");
    expect(after.count).toBe(before.count);
  });

  it("imports: creates the missing provider/contract and saves 3 sites with cleaned values", async () => {
    const { prepared } = load();
    const r = await applySiteImport(admin, prepared.rows, { createMissing: true });
    expect(r.inserted + r.updated).toBe(3);
    expect(r.errors.length).toBe(1);

    const { data } = await admin
      .from("sites")
      .select("site_code, province, active, provider:providers ( name ), contract:contracts ( name, program )")
      .like("site_code", "TEST-IMP-%")
      .order("site_code");
    expect(data).toEqual([
      {
        site_code: "TEST-IMP-0001",
        province: "Nueva Ecija",
        active: true,
        provider: { name: "TEST Import Provider Inc." },
        contract: { name: "TEST IMPORT Contract A", program: "PICS" },
      },
      {
        site_code: "TEST-IMP-0002",
        province: "Bataan",
        active: true,
        provider: { name: "Alpha Telecom Test Inc." },
        contract: { name: "TEST PIALEOS Lot 1 - Alpha", program: "PIALEOS" },
      },
      { site_code: "TEST-IMP-0003", province: "Tarlac", active: false, provider: { name: "Alpha Telecom Test Inc." }, contract: null },
    ]);
  });

  it("importing the same file again updates instead of duplicating", async () => {
    const { prepared } = load();
    const r = await applySiteImport(admin, prepared.rows, { createMissing: true });
    expect([r.inserted, r.updated]).toEqual([0, 3]);
    expect(r.createdProviders).toEqual([]);
    expect(r.createdContracts).toEqual([]);
  });

  it("without 'create missing', rows with an unknown provider are skipped", async () => {
    const r = await applySiteImport(
      admin,
      [{ line: 2, site_code: "TEST-IMP-0009", site_name: "x", province: "Aurora", municipality: "Baler", barangay: null, site_type: null, provider: "Nobody Corp", contract: null, program: "other", active: true }],
      { createMissing: false, dryRun: true },
    );
    expect(r.errors[0].message).toMatch(/Unknown provider "Nobody Corp"/);
  });
});

describe("only the DICT admin can change master data (Row-Level Security)", () => {
  it("an engineer cannot import or edit sites", async () => {
    const { prepared } = load();
    await expect(applySiteImport(eng, prepared.rows.slice(1, 2), { createMissing: false })).rejects.toThrow(/row-level security|permission/i);
    const { data } = await eng.from("sites").update({ site_name: "hacked" }).eq("site_code", "TEST-IMP-0002").select("id");
    expect(data).toEqual([]);
  });

  it("a provider cannot add providers or edit its own sites", async () => {
    const add = await alpha.from("providers").insert({ name: "Sneaky", short_code: "SNK" });
    expect(add.error).not.toBeNull();
    const { data } = await alpha.from("sites").update({ site_name: "hacked" }).eq("site_code", "TEST-IMP-0002").select("id");
    expect(data).toEqual([]);
  });

  it("the database refuses a contract from a different provider", async () => {
    const { data: bravoContract } = await admin.from("contracts").select("id").eq("name", "TEST PICS Batch 2 - Bravo").single();
    const { error } = await admin.from("sites").update({ contract_id: bravoContract!.id }).eq("site_code", "TEST-IMP-0002");
    expect(error?.message).toMatch(/different provider/);
  });
});
