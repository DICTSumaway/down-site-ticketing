/**
 * Saves prepared site rows: finds or (optionally) creates providers and contracts, then
 * inserts/updates sites by site code. Runs AS THE SIGNED-IN USER: Row-Level Security only lets
 * the DICT admin write. Takes a Supabase client so the screen and the live test share it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { makeShortCode, type RowError, type SiteInput } from "./site-import";

export type ImportOptions = { createMissing: boolean; dryRun?: boolean };
export type ImportSummary = {
  inserted: number;
  updated: number;
  createdProviders: string[];
  createdContracts: string[];
  errors: RowError[];
};

type Prov = { id: string; name: string; short_code: string };
type Contract = { id: string; name: string; provider_id: string };

const key = (s: string) => s.trim().toLowerCase();

export async function applySiteImport(
  supabase: SupabaseClient,
  rows: SiteInput[],
  opts: ImportOptions,
): Promise<ImportSummary> {
  const summary: ImportSummary = { inserted: 0, updated: 0, createdProviders: [], createdContracts: [], errors: [] };
  if (rows.length === 0) return summary;

  const [{ data: provs, error: pErr }, { data: cons, error: cErr }] = await Promise.all([
    supabase.from("providers").select("id, name, short_code"),
    supabase.from("contracts").select("id, name, provider_id"),
  ]);
  if (pErr) throw new Error(pErr.message);
  if (cErr) throw new Error(cErr.message);

  const provByKey = new Map<string, Prov>();
  for (const p of (provs ?? []) as Prov[]) {
    provByKey.set(key(p.name), p);
    provByKey.set(key(p.short_code), p);
  }
  const takenCodes = new Set(((provs ?? []) as Prov[]).map((p) => p.short_code));
  const conByName = new Map(((cons ?? []) as Contract[]).map((c) => [key(c.name), c]));

  // 1. Providers
  const neededProviders = [...new Set(rows.map((r) => r.provider))];
  for (const name of neededProviders) {
    if (provByKey.has(key(name))) continue;
    if (!opts.createMissing) continue;
    const short_code = makeShortCode(name, takenCodes);
    takenCodes.add(short_code);
    if (opts.dryRun) {
      const fake = { id: `new:${short_code}`, name, short_code };
      provByKey.set(key(name), fake);
    } else {
      const { data, error } = await supabase.from("providers").insert({ name, short_code }).select("id, name, short_code").single();
      if (error) throw new Error(`Could not create provider "${name}": ${error.message}`);
      provByKey.set(key(name), data as Prov);
    }
    summary.createdProviders.push(`${name} (${short_code})`);
  }

  // 2. Contracts (each belongs to one provider)
  const neededContracts = new Map<string, SiteInput>();
  for (const r of rows) if (r.contract && !neededContracts.has(key(r.contract))) neededContracts.set(key(r.contract), r);
  for (const [k, r] of neededContracts) {
    if (conByName.has(k)) continue;
    const prov = provByKey.get(key(r.provider));
    if (!prov || !opts.createMissing) continue;
    if (opts.dryRun) {
      conByName.set(k, { id: `new:${k}`, name: r.contract!, provider_id: prov.id });
    } else {
      const { data, error } = await supabase
        .from("contracts")
        .insert({ name: r.contract, provider_id: prov.id, program: r.program })
        .select("id, name, provider_id")
        .single();
      if (error) throw new Error(`Could not create contract "${r.contract}": ${error.message}`);
      conByName.set(k, data as Contract);
    }
    summary.createdContracts.push(`${r.contract} (${prov.short_code}, ${r.program})`);
  }

  // 3. Sites
  const good: Record<string, unknown>[] = [];
  for (const r of rows) {
    const prov = provByKey.get(key(r.provider));
    if (!prov) {
      summary.errors.push({ line: r.line, message: `Unknown provider "${r.provider}" (tick "create missing" to add it).` });
      continue;
    }
    let contract_id: string | null = null;
    if (r.contract) {
      const c = conByName.get(key(r.contract));
      if (!c) {
        summary.errors.push({ line: r.line, message: `Unknown contract "${r.contract}".` });
        continue;
      }
      if (c.provider_id !== prov.id) {
        summary.errors.push({ line: r.line, message: `Contract "${r.contract}" belongs to a different provider than "${r.provider}".` });
        continue;
      }
      contract_id = c.id;
    }
    good.push({
      site_code: r.site_code,
      site_name: r.site_name,
      province: r.province,
      municipality: r.municipality,
      barangay: r.barangay,
      site_type: r.site_type,
      provider_id: prov.id,
      contract_id,
      active: r.active,
    });
  }

  // Which codes already exist (to report inserted vs updated)?
  const codes = good.map((g) => g.site_code as string);
  const existing = new Set<string>();
  for (let i = 0; i < codes.length; i += 300) {
    const { data, error } = await supabase.from("sites").select("site_code").in("site_code", codes.slice(i, i + 300));
    if (error) throw new Error(error.message);
    for (const s of data ?? []) existing.add(s.site_code);
  }
  summary.updated = codes.filter((c) => existing.has(c)).length;
  summary.inserted = codes.length - summary.updated;
  if (opts.dryRun || good.length === 0) return summary;

  for (let i = 0; i < good.length; i += 500) {
    const { error } = await supabase.from("sites").upsert(good.slice(i, i + 500), { onConflict: "site_code" });
    if (error) throw new Error(`Saving sites failed (rows ${i + 1}–${Math.min(i + 500, good.length)}): ${error.message}`);
  }
  return summary;
}
