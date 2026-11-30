/**
 * Site masterlist CSV import: column mapping, cleaning and validation (no database here).
 * Covered by site-import.test.ts.
 */

export const IMPORT_FIELDS = [
  { key: "site_code", label: "Site code", required: true },
  { key: "site_name", label: "Site name", required: true },
  { key: "province", label: "Province", required: true },
  { key: "municipality", label: "Municipality / city", required: true },
  { key: "barangay", label: "Barangay", required: false },
  { key: "site_type", label: "Site type", required: false },
  { key: "provider", label: "Provider (name or code)", required: true },
  { key: "contract", label: "Contract", required: false },
  { key: "program", label: "Program", required: false },
  { key: "active", label: "Active (yes/no)", required: false },
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number]["key"];
export type Mapping = Partial<Record<ImportField, string>>; // field -> CSV header

/** Header spellings we recognise (compared lower-case, without punctuation). */
const ALIASES: Record<ImportField, string[]> = {
  site_code: ["site code", "sitecode", "site id", "siteid", "code", "location code", "location id", "ap code"],
  site_name: ["site name", "sitename", "name", "location", "location name", "site", "name of site"],
  province: ["province", "prov"],
  municipality: ["municipality", "city", "municipality city", "city municipality", "municipality/city", "mun", "lgu"],
  barangay: ["barangay", "brgy", "bgy"],
  site_type: ["site type", "type", "category", "site category", "type of site"],
  provider: ["provider", "isp", "service provider", "supplier", "cms provider", "telco"],
  contract: ["contract", "contract name", "project", "project name"],
  program: ["program", "programme", "program family"],
  active: ["active", "status", "is active"],
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function guessMapping(headers: string[]): Mapping {
  const map: Mapping = {};
  const used = new Set<string>();
  for (const f of IMPORT_FIELDS) {
    const wanted = ALIASES[f.key].map(norm);
    const hit = headers.find((h) => !used.has(h) && wanted.includes(norm(h)));
    if (hit) {
      map[f.key] = hit;
      used.add(hit);
    }
  }
  return map;
}

export const REGION3_PROVINCES = ["Aurora", "Bataan", "Bulacan", "Nueva Ecija", "Pampanga", "Tarlac", "Zambales"];

/** "NUEVA ECIJA" / "nueva  ecija" → "Nueva Ecija"; other values are kept as typed (trimmed). */
export function normalizeProvince(v: string): string {
  const t = v.replace(/\s+/g, " ").trim();
  return REGION3_PROVINCES.find((p) => p.toLowerCase() === t.toLowerCase()) ?? t;
}

export const PROGRAMS = ["PIALEOS", "PICS", "SINAG", "SUCs", "PROVINET", "other"] as const;
export type Program = (typeof PROGRAMS)[number];

/** Maps free text to the program list (SPEC 5); unknown → "other". */
export function normalizeProgram(v: string | undefined): Program {
  const t = (v ?? "").toUpperCase();
  if (t.includes("PIALEOS")) return "PIALEOS";
  if (t.includes("PICS")) return "PICS";
  if (t.includes("SINAG")) return "SINAG";
  if (t.includes("SUC")) return "SUCs";
  if (t.includes("PROVINET")) return "PROVINET";
  return "other";
}

export function parseActive(v: string | undefined): boolean {
  const t = (v ?? "").trim().toLowerCase();
  if (t === "") return true;
  return !["no", "n", "false", "0", "inactive", "expired", "pulled out", "replaced"].includes(t);
}

export type SiteInput = {
  line: number; // CSV line number (header = 1)
  site_code: string;
  site_name: string;
  province: string;
  municipality: string;
  barangay: string | null;
  site_type: string | null;
  provider: string;
  contract: string | null;
  program: Program;
  active: boolean;
};

export type RowError = { line: number; message: string };

export type Prepared = {
  rows: SiteInput[];
  errors: RowError[];
  /** Rows that repeated a site code already seen (e.g. one row per access point); the first is kept. */
  merged: number;
  warnings: string[];
};

export function missingRequired(mapping: Mapping): string[] {
  return IMPORT_FIELDS.filter((f) => f.required && !mapping[f.key]).map((f) => f.label);
}

export function prepareRows(records: Record<string, string>[], mapping: Mapping): Prepared {
  const rows: SiteInput[] = [];
  const errors: RowError[] = [];
  const seen = new Map<string, SiteInput>();
  let merged = 0;
  const unknownProvinces = new Set<string>();
  const get = (r: Record<string, string>, f: ImportField) => {
    const h = mapping[f];
    return h ? String(r[h] ?? "").replace(/\s+/g, " ").trim() : "";
  };

  records.forEach((r, i) => {
    const line = i + 2;
    if (Object.values(r).every((v) => String(v ?? "").trim() === "")) return; // blank line
    const site_code = get(r, "site_code").toUpperCase();
    const site_name = get(r, "site_name");
    const province = normalizeProvince(get(r, "province"));
    const municipality = get(r, "municipality");
    const provider = get(r, "provider");

    const missing = [
      !site_code && "site code",
      !site_name && "site name",
      !province && "province",
      !municipality && "municipality",
      !provider && "provider",
    ].filter(Boolean);
    if (missing.length) {
      errors.push({ line, message: `Missing ${missing.join(", ")}.` });
      return;
    }
    if (site_code.length > 60) {
      errors.push({ line, message: "Site code is longer than 60 characters." });
      return;
    }
    if (!REGION3_PROVINCES.includes(province)) {
      // Stops a wrong column choice (e.g. site type mapped as Province) from importing.
      unknownProvinces.add(province);
      errors.push({ line, message: `"${province}" is not a Region III province. Check that the Province column is the right one.` });
      return;
    }

    const row: SiteInput = {
      line,
      site_code,
      site_name,
      province,
      municipality,
      barangay: get(r, "barangay") || null,
      site_type: get(r, "site_type") || null,
      provider,
      contract: get(r, "contract") || null,
      program: normalizeProgram(get(r, "program") || get(r, "contract")),
      active: parseActive(get(r, "active")),
    };

    const prev = seen.get(site_code);
    if (prev) {
      merged += 1;
      if (prev.site_name.toLowerCase() !== row.site_name.toLowerCase() || prev.provider.toLowerCase() !== row.provider.toLowerCase()) {
        errors.push({
          line,
          message: `Site code ${site_code} repeats line ${prev.line} with a different name or provider.`,
        });
      }
      // an active row wins over an inactive duplicate (e.g. replaced AP rows)
      if (row.active && !prev.active) prev.active = true;
      return;
    }
    seen.set(site_code, row);
    rows.push(row);
  });

  const warnings: string[] = [];
  if (unknownProvinces.size) {
    warnings.push(`Not Region III provinces (those rows are not imported): ${[...unknownProvinces].join(", ")}.`);
  }
  return { rows, errors, merged, warnings };
}

/** Short code for a new provider from its name, e.g. "We Are IT Philippines Inc" → "WAIP". */
export function makeShortCode(name: string, taken: Set<string>): string {
  const stop = new Set(["INC", "CORP", "CORPORATION", "CO", "LTD", "THE", "OF", "AND", "SOLUTIONS", "PHILS"]);
  const words = name
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w && !stop.has(w));
  let base = words.map((w) => w[0]).join("").slice(0, 6) || "PRV";
  if (base.length < 2) base = (words[0] ?? "PRV").slice(0, 4);
  let code = base;
  for (let i = 2; taken.has(code); i++) code = `${base.slice(0, 5)}${i}`;
  return code;
}
