"use client";

import { useMemo, useState } from "react";
import { MAX_PHOTOS_PER_BOX } from "@/lib/reports/service-report";

type SiteOption = { code: string; name: string; contract: string };

/** Shrinks a photo in the browser (longest side 1600 px, JPEG) so uploads stay small. */
async function shrink(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(`Could not read ${file.name}`))), "image/jpeg", 0.82),
  );
}

function PhotoPicker({ label, files, onChange }: { label: string; files: File[]; onChange: (f: File[]) => void }) {
  return (
    <label className="field min-w-[260px] flex-1">
      <span className="field-label">{label}</span>
      <input
        type="file"
        accept="image/jpeg,image/png"
        multiple
        className="input"
        onChange={(e) => onChange(Array.from(e.target.files ?? []).slice(0, MAX_PHOTOS_PER_BOX))}
      />
      <span className="text-xs text-muted">
        {files.length ? `${files.length} photo${files.length > 1 ? "s" : ""} selected` : `Optional · up to ${MAX_PHOTOS_PER_BOX} photos`}
      </span>
    </label>
  );
}

export default function ServiceReportForm({
  contracts,
  sites,
  defaultContract,
  defaultFrom,
  defaultTo,
}: {
  contracts: string[];
  sites: SiteOption[];
  defaultContract: string;
  defaultFrom: string;
  defaultTo: string;
}) {
  const [contract, setContract] = useState(defaultContract);
  const [site, setSite] = useState("");
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(defaultTo);
  const [photos1, setPhotos1] = useState<File[]>([]);
  const [photos2, setPhotos2] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const contractSites = useMemo(() => sites.filter((s) => s.contract === contract), [sites, contract]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!contract) return setError("Choose a contract.");
    if (to < from) return setError("The 'To' date is before the 'From' date.");
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("contract", contract);
      if (site) fd.set("site", site);
      fd.set("from", from);
      fd.set("to", to);
      if (site) {
        for (const f of photos1) fd.append("photos1", await shrink(f), f.name.replace(/\.\w+$/, ".jpg"));
        for (const f of photos2) fd.append("photos2", await shrink(f), f.name.replace(/\.\w+$/, ".jpg"));
      }
      const res = await fetch("/reports/service-report", { method: "POST", body: fd });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error(j?.error ?? `Download failed (${res.status}).`);
      }
      const name = res.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] ?? "Service-Downtime-Report.docx";
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Download failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="field">
          <span className="field-label">Contract</span>
          <select
            value={contract}
            onChange={(e) => {
              setContract(e.target.value);
              setSite("");
            }}
            className="input"
            required
          >
            <option value="" disabled>
              Choose a contract
            </option>
            {contracts.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Site</span>
          <select value={site} onChange={(e) => setSite(e.target.value)} className="input max-w-[340px]" disabled={!contract}>
            <option value="">All sites in this contract ({contractSites.length})</option>
            {contractSites.map((s) => (
              <option key={s.code} value={s.code}>
                {s.code} · {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">From</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input" required />
        </label>
        <label className="field">
          <span className="field-label">To</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="input" required />
        </label>
        <button className="btn btn-primary" disabled={busy}>
          {busy ? "Preparing…" : "⬇ Download Word"}
        </button>
      </div>

      {site ? (
        <div className="flex flex-wrap gap-3 rounded-lg border border-line p-3">
          <PhotoPicker label="Network Logs photos · Service Report page" files={photos1} onChange={setPhotos1} />
          <PhotoPicker label="Network Logs photos · Downtime Report page" files={photos2} onChange={setPhotos2} />
        </div>
      ) : (
        <p className="m-0 text-xs text-muted">Pick one site to add Network Logs photos to its report.</p>
      )}

      {error && <p className="m-0 text-sm font-semibold text-bad">{error}</p>}
    </form>
  );
}
