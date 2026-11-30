"use client";

import Papa from "papaparse";
import { useMemo, useState } from "react";
import type { ImportSummary } from "@/lib/admin/apply-import";
import {
  guessMapping,
  IMPORT_FIELDS,
  missingRequired,
  prepareRows,
  type Mapping,
  type Prepared,
  type RowError,
} from "@/lib/admin/site-import";
import { importSitesAction } from "../../master-actions";

const TEMPLATE =
  "Site code,Site name,Province,Municipality,Barangay,Site type,Provider,Contract,Program,Active\r\n" +
  "R3-AUR-0001,Baler Central School,Aurora,Baler,Poblacion,Public School,Example Provider Inc.,PICS GIDA LEOSAT,PICS,yes\r\n";

type Totals = { inserted: number; updated: number; createdProviders: string[]; createdContracts: string[]; errors: RowError[] };
const emptyTotals = (): Totals => ({ inserted: 0, updated: 0, createdProviders: [], createdContracts: [], errors: [] });

function addTotals(a: Totals, b: ImportSummary): Totals {
  return {
    inserted: a.inserted + b.inserted,
    updated: a.updated + b.updated,
    createdProviders: [...new Set([...a.createdProviders, ...b.createdProviders])],
    createdContracts: [...new Set([...a.createdContracts, ...b.createdContracts])],
    errors: [...a.errors, ...b.errors],
  };
}

function ErrorList({ errors }: { errors: RowError[] }) {
  if (errors.length === 0) return null;
  return (
    <div className="max-h-60 overflow-y-auto rounded-md border border-bad/30 bg-bad/5 p-3 text-sm">
      <b className="text-bad">{errors.length} row(s) will be skipped:</b>
      <ul className="m-0 mt-1 pl-5">
        {errors.slice(0, 200).map((e, i) => (
          <li key={i}>
            Line {e.line}: {e.message}
          </li>
        ))}
        {errors.length > 200 && <li>…and {errors.length - 200} more</li>}
      </ul>
    </div>
  );
}

export function ImportWizard() {
  const [fileName, setFileName] = useState<string | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [records, setRecords] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<Mapping>({});
  const [createMissing, setCreateMissing] = useState(true);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [check, setCheck] = useState<Totals | null>(null);
  const [result, setResult] = useState<Totals | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const missing = useMemo(() => missingRequired(mapping), [mapping]);

  function reset() {
    setPrepared(null);
    setCheck(null);
    setResult(null);
    setError(null);
  }

  function onFile(f: File | undefined) {
    if (!f) return;
    reset();
    setFileName(f.name);
    Papa.parse<Record<string, string>>(f, {
      header: true,
      skipEmptyLines: false,
      transformHeader: (h) => h.trim(),
      complete: (res) => {
        const hs = (res.meta.fields ?? []).filter((h) => h !== "");
        setHeaders(hs);
        setRecords(res.data);
        setMapping(guessMapping(hs));
        if (hs.length === 0) setError("No header row found. The first row must contain the column names.");
      },
      error: (err) => setError(err.message),
    });
  }

  async function run(dryRun: boolean) {
    setError(null);
    const p = prepared ?? prepareRows(records, mapping);
    setPrepared(p);
    if (p.rows.length === 0) {
      setError("No valid rows to import.");
      return;
    }
    let totals = emptyTotals();
    for (let i = 0; i < p.rows.length; i += 500) {
      setBusy(`${dryRun ? "Checking" : "Importing"}… ${Math.min(i + 500, p.rows.length)} / ${p.rows.length}`);
      const res = await importSitesAction(p.rows.slice(i, i + 500), { createMissing, dryRun });
      if ("fatal" in res) {
        setError(res.fatal);
        setBusy(null);
        if (!dryRun) setResult(totals);
        return;
      }
      totals = addTotals(totals, res);
    }
    setBusy(null);
    if (dryRun) setCheck(totals);
    else setResult(totals);
  }

  return (
    <div className="space-y-5">
      <section className="card space-y-3">
        <h2 className="card-title">1 · Choose the CSV file</h2>
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => onFile(e.target.files?.[0])}
            className="text-sm file:mr-3 file:cursor-pointer file:rounded-full file:border-0 file:bg-navy file:px-5 file:py-2 file:font-semibold file:text-white hover:file:bg-navy2"
          />
          <a
            className="link text-sm"
            href={`data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`}
            download="site-import-template.csv"
          >
            Download a template
          </a>
        </div>
        {fileName && (
          <p className="m-0 text-sm text-muted">
            {fileName}: {records.length.toLocaleString()} data row(s), {headers.length} column(s).
          </p>
        )}
      </section>

      {headers.length > 0 && (
        <section className="card space-y-3">
          <h2 className="card-title">2 · Match the columns</h2>
          <div className="card-sub">I guessed from the column names; correct anything that is wrong. Starred fields are required.</div>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {IMPORT_FIELDS.map((f) => (
              <label key={f.key} className="flex flex-col gap-1">
                <span className="field-label">
                  {f.label}
                  {f.required && <span className="text-bad"> *</span>}
                </span>
                <select
                  value={mapping[f.key] ?? ""}
                  onChange={(e) => {
                    reset();
                    setMapping({ ...mapping, [f.key]: e.target.value || undefined });
                  }}
                  className={`input ${f.required && !mapping[f.key] ? "border-bad" : ""}`}
                >
                  <option value="">— not in this file —</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  {IMPORT_FIELDS.filter((f) => mapping[f.key]).map((f) => (
                    <th key={f.key}>{f.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {records.slice(0, 5).map((r, i) => (
                  <tr key={i}>
                    {IMPORT_FIELDS.filter((f) => mapping[f.key]).map((f) => (
                      <td key={f.key} className="text-xs">
                        {r[mapping[f.key]!]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="m-0 text-xs text-muted">First 5 rows shown as they will be read.</p>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={createMissing} onChange={(e) => { reset(); setCreateMissing(e.target.checked); }} />
            Create providers and contracts that do not exist yet (otherwise those rows are skipped)
          </label>
          {missing.length > 0 ? (
            <p className="alert-error m-0">Choose a column for: {missing.join(", ")}.</p>
          ) : (
            <button type="button" disabled={busy !== null} onClick={() => run(true)} className="btn btn-primary">
              {busy && !check ? busy : "Check the file (nothing is saved)"}
            </button>
          )}
        </section>
      )}

      {prepared && check && !result && (
        <section className="card space-y-3">
          <h2 className="card-title">3 · Review and import</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ["New sites", check.inserted, "var(--color-ok)"],
              ["Sites to update", check.updated, "var(--color-info)"],
              ["Rows merged (same code)", prepared.merged, "var(--color-violet)"],
              ["Rows skipped", prepared.errors.length + check.errors.length, "var(--color-bad)"],
            ].map(([l, v, a]) => (
              <div key={l as string} className="tile" style={{ "--accent": a } as React.CSSProperties}>
                <div className="tile-label">{l}</div>
                <div className="tile-value">{(v as number).toLocaleString()}</div>
              </div>
            ))}
          </div>
          {check.createdProviders.length > 0 && (
            <p className="m-0 text-sm">
              <b>New providers to create ({check.createdProviders.length}):</b> {check.createdProviders.join("; ")}
            </p>
          )}
          {check.createdContracts.length > 0 && (
            <p className="m-0 text-sm">
              <b>New contracts to create ({check.createdContracts.length}):</b> {check.createdContracts.join("; ")}
            </p>
          )}
          {prepared.warnings.map((w) => (
            <p key={w} className="m-0 text-sm text-warn">
              ▲ {w}
            </p>
          ))}
          <ErrorList errors={[...prepared.errors, ...check.errors].sort((a, b) => a.line - b.line)} />
          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
            <button type="button" disabled={busy !== null} onClick={() => run(false)} className="btn btn-ok">
              {busy ?? `Import ${(check.inserted + check.updated).toLocaleString()} site(s)`}
            </button>
            <span className="text-xs text-muted">Provider emails can be filled in later under Admin → Providers.</span>
          </div>
        </section>
      )}

      {result && (
        <section className="card space-y-2">
          <h2 className="card-title">✓ Import finished</h2>
          <p className="m-0">
            <b>{result.inserted.toLocaleString()}</b> new site(s), <b>{result.updated.toLocaleString()}</b> updated
            {result.createdProviders.length > 0 && `, ${result.createdProviders.length} new provider(s)`}
            {result.createdContracts.length > 0 && `, ${result.createdContracts.length} new contract(s)`}.
          </p>
          <ErrorList errors={[...(prepared?.errors ?? []), ...result.errors]} />
          <a href="/admin/sites" className="btn btn-primary">
            Go to Sites
          </a>
        </section>
      )}

      {error && (
        <p role="alert" className="alert-error">
          {error}
        </p>
      )}
    </div>
  );
}
