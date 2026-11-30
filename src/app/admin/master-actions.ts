"use server";

import { revalidatePath } from "next/cache";
import { applySiteImport, type ImportSummary } from "@/lib/admin/apply-import";
import { normalizeProgram, normalizeProvince, PROGRAMS, type SiteInput } from "@/lib/admin/site-import";
import { getSession } from "@/lib/auth";
import { createSupabaseServer } from "@/lib/supabase/server";
import { isUuid } from "@/lib/tickets/queries";

// All writes run AS THE SIGNED-IN USER; Row-Level Security lets only the dict_admin save.

export type SaveState = { error?: string; ok?: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function text(fd: FormData, k: string): string {
  const v = fd.get(k);
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
}

async function adminOnly(): Promise<string | null> {
  return (await getSession())?.user?.role === "dict_admin" ? null : "Only the DICT admin can change this.";
}

function friendly(msg: string): string {
  if (/duplicate key/i.test(msg) && /short_code/i.test(msg)) return "That short code is already used.";
  if (/duplicate key/i.test(msg) && /site_code/i.test(msg)) return "That site code is already used.";
  if (/duplicate key/i.test(msg)) return "That name is already used.";
  if (/providers_code_format/.test(msg)) return "Short code: capital letters, digits, - or _ (max 16).";
  return msg;
}

export async function saveProviderAction(_p: SaveState, fd: FormData): Promise<SaveState> {
  const denied = await adminOnly();
  if (denied) return { error: denied };
  const id = text(fd, "id");
  const row = {
    name: text(fd, "name"),
    short_code: text(fd, "short_code").toUpperCase(),
    noc_email: text(fd, "noc_email").toLowerCase() || null,
    account_manager_email: text(fd, "account_manager_email").toLowerCase() || null,
    management_email: text(fd, "management_email").toLowerCase() || null,
    phone: text(fd, "phone") || null,
    active: fd.get("active") === "on",
  };
  if (!row.name || !row.short_code) return { error: "Name and short code are required." };
  for (const e of [row.noc_email, row.account_manager_email, row.management_email]) {
    if (e && !EMAIL.test(e)) return { error: `Invalid email: ${e}` };
  }
  const supabase = await createSupabaseServer();
  const { error } = id && isUuid(id)
    ? await supabase.from("providers").update(row).eq("id", id)
    : await supabase.from("providers").insert(row);
  if (error) return { error: friendly(error.message) };
  revalidatePath("/admin/providers");
  return { ok: `Provider "${row.name}" saved.` };
}

export async function saveContractAction(_p: SaveState, fd: FormData): Promise<SaveState> {
  const denied = await adminOnly();
  if (denied) return { error: denied };
  const id = text(fd, "id");
  const program = text(fd, "program");
  const row = {
    name: text(fd, "name"),
    provider_id: text(fd, "provider_id"),
    program: (PROGRAMS as readonly string[]).includes(program) ? program : normalizeProgram(program),
    start_date: text(fd, "start_date") || null,
    end_date: text(fd, "end_date") || null,
    active: fd.get("active") === "on",
  };
  if (!row.name || !isUuid(row.provider_id)) return { error: "Name and provider are required." };
  if (row.start_date && row.end_date && row.end_date < row.start_date) return { error: "End date is before start date." };
  const supabase = await createSupabaseServer();
  const { error } = id && isUuid(id)
    ? await supabase.from("contracts").update(row).eq("id", id)
    : await supabase.from("contracts").insert(row);
  if (error) return { error: friendly(error.message) };
  revalidatePath("/admin/contracts");
  return { ok: `Contract "${row.name}" saved.` };
}

export async function saveSiteAction(_p: SaveState, fd: FormData): Promise<SaveState> {
  const denied = await adminOnly();
  if (denied) return { error: denied };
  const id = text(fd, "id");
  const contract = text(fd, "contract_id");
  const row = {
    site_code: text(fd, "site_code").toUpperCase(),
    site_name: text(fd, "site_name"),
    province: normalizeProvince(text(fd, "province")),
    municipality: text(fd, "municipality"),
    barangay: text(fd, "barangay") || null,
    site_type: text(fd, "site_type") || null,
    provider_id: text(fd, "provider_id"),
    contract_id: isUuid(contract) ? contract : null,
    active: fd.get("active") === "on",
  };
  if (!row.site_code || !row.site_name || !row.province || !row.municipality || !isUuid(row.provider_id)) {
    return { error: "Site code, name, province, municipality and provider are required." };
  }
  const supabase = await createSupabaseServer();
  const { error } = id && isUuid(id)
    ? await supabase.from("sites").update(row).eq("id", id)
    : await supabase.from("sites").insert(row);
  if (error) return { error: friendly(error.message) };
  revalidatePath("/admin/sites");
  return { ok: `Site ${row.site_code} saved.` };
}

/** Import a chunk of prepared CSV rows (the browser sends up to 500 at a time). */
export async function importSitesAction(
  rows: SiteInput[],
  opts: { createMissing: boolean; dryRun: boolean },
): Promise<ImportSummary | { fatal: string }> {
  const denied = await adminOnly();
  if (denied) return { fatal: denied };
  if (!Array.isArray(rows) || rows.length > 500) return { fatal: "Send at most 500 rows at a time." };
  try {
    const supabase = await createSupabaseServer();
    const res = await applySiteImport(supabase, rows, opts);
    if (!opts.dryRun) {
      revalidatePath("/admin/sites");
      revalidatePath("/tickets/new");
    }
    return res;
  } catch (e) {
    return { fatal: friendly((e as Error).message) };
  }
}

/** Admin → Sites: delete a site for good. Refused when the site has any ticket (deactivate it instead). */
export async function deleteSiteAction(_p: SaveState, fd: FormData): Promise<SaveState> {
  const denied = await adminOnly();
  if (denied) return { error: denied };
  const id = text(fd, "id");
  if (!isUuid(id)) return { error: "Unknown site." };
  const supabase = await createSupabaseServer();
  const { count } = await supabase.from("tickets").select("id", { count: "exact", head: true }).eq("site_id", id);
  if ((count ?? 0) > 0) {
    return { error: `This site has ${count} ticket(s), so it cannot be deleted. Untick "Active" instead to hide it.` };
  }
  const { data, error } = await supabase.from("sites").delete().eq("id", id).select("site_code");
  if (error) {
    return { error: /foreign key/i.test(error.message) ? "This site has tickets; untick Active instead." : error.message };
  }
  if (!data?.length) return { error: "Nothing deleted (site not found or not allowed)." };
  revalidatePath("/admin/sites");
  return { ok: `Site ${data[0].site_code} deleted.` };
}
