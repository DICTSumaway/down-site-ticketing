"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { FileField } from "@/components/FileField";
import { ISSUE_CATEGORIES, ISSUE_CATEGORY_LABELS, type IssueCategory } from "@/lib/tickets/rules";
import type { Engineer, Site } from "@/lib/tickets/types";
import { uploadAll } from "@/lib/tickets/upload-client";
import { finishTicketAction, openTicketAction } from "../actions";

type SiteOption = Site & { open_ticket_no: string | null };

const MAX_PHOTOS = 4;
const LIST_LIMIT = 150;

function Required() {
  return <span className="text-bad"> *</span>;
}

/** "2026-11-30T08:05" (Manila input) → "Nov 30, 2026 08:05" for the preview. */
function fmtInput(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v);
  if (!m) return v || "—";
  const month = new Date(Date.UTC(2000, Number(m[2]) - 1, 1)).toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  return `${month} ${m[3]}, ${m[1]} ${m[4]}:${m[5]} (Manila time)`;
}

export function NewTicketForm({
  sites,
  engineers,
  defaultEngineerId,
  defaultDownSince,
  preparedBy,
}: {
  sites: SiteOption[];
  engineers: Engineer[];
  defaultEngineerId: string;
  defaultDownSince: string;
  preparedBy: string;
}) {
  const router = useRouter();
  const [step, setStep] = useState<"edit" | "review">("edit");
  const [search, setSearch] = useState("");
  const [province, setProvince] = useState("");
  const [providerId, setProviderId] = useState("");
  const [siteId, setSiteId] = useState("");
  const [engineerId, setEngineerId] = useState(engineers.some((e) => e.id === defaultEngineerId) ? defaultEngineerId : "");
  const [downSince, setDownSince] = useState(defaultDownSince);
  const [category, setCategory] = useState<IssueCategory | "">("");
  const [description, setDescription] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const provinces = useMemo(() => [...new Set(sites.map((s) => s.province))].sort(), [sites]);
  const providers = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of sites) if (s.provider) m.set(s.provider.id, s.provider.name);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [sites]);

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sites.filter(
      (s) =>
        (!province || s.province === province) &&
        (!providerId || s.provider?.id === providerId) &&
        (!q || [s.site_code, s.site_name, s.municipality, s.province].some((v) => v.toLowerCase().includes(q))),
    );
  }, [sites, search, province, providerId]);

  const selected = sites.find((s) => s.id === siteId) ?? null;
  const engineerName = engineers.find((e) => e.id === engineerId)?.full_name ?? "";
  const photoUrls = useMemo(() => photos.map((f) => URL.createObjectURL(f)), [photos]);
  useEffect(() => () => photoUrls.forEach((u) => URL.revokeObjectURL(u)), [photoUrls]);

  function toReview(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!selected) return setError("Please pick a site.");
    if (!category) return setError("Please pick an issue category.");
    if (!downSince) return setError('Enter "Down since".');
    if (photos.length > MAX_PHOTOS) return setError(`At most ${MAX_PHOTOS} photos.`);
    setStep("review");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function confirm() {
    if (!selected || !category) return;
    setError(null);
    try {
      setBusy("Opening the ticket…");
      const fd = new FormData();
      fd.set("site_id", selected.id);
      fd.set("issue_category", category);
      fd.set("description", description);
      fd.set("down_since", downSince);
      fd.set("assigned_engineer_id", engineerId);
      const opened = await openTicketAction(fd);
      if (opened.error || !opened.id) {
        setError(opened.error ?? "Could not open the ticket.");
        setBusy(null);
        return;
      }
      const id = opened.id;
      let warn = "";
      try {
        setBusy("Uploading photos…");
        const files = photos.length ? await uploadAll(id, [{ kind: "outage_photo", files: photos }]) : [];
        setBusy("Creating the incident report PDF…");
        const done = await finishTicketAction(id, files);
        if (done.error) warn = done.error;
      } catch (e) {
        warn = `The ticket is open, but: ${(e as Error).message}`;
      }
      // Next.js keeps this page alive in the background: start clean for the next ticket.
      setStep("edit");
      setSiteId("");
      setSearch("");
      setCategory("");
      setDescription("");
      setPhotos([]);
      setBusy(null);
      router.push(`/tickets/${id}?opened=1${warn ? `&warn=${encodeURIComponent(warn.slice(0, 300))}` : ""}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  // ---------------------------------------------------------------- review step
  if (step === "review" && selected && category) {
    const place = [selected.barangay, selected.municipality, selected.province].filter(Boolean).join(", ");
    const rows: [string, string, string][] = [
      ["1.", "Date and time of incident", `${fmtInput(downSince)}; site still down`],
      ["2.", "Nature of incident", `${ISSUE_CATEGORY_LABELS[category]}${description ? `: ${description}` : ""}`],
      ["3.", "Action taken to resolve", `Ticket opened and endorsed to ${selected.provider?.name ?? "the provider"} for restoration.`],
      ["4.", "Status after resolution", "Open - site down, awaiting restoration by the service provider."],
      ["5.", "Photo", photos.length ? `${photos.length} photo(s) attached below.` : "No photo attached."],
    ];
    return (
      <div className="space-y-4">
        <div className="card">
          <h2 className="card-title">3 · Review the incident report</h2>
          <div className="card-sub">
            This is the Incident Management Report that will be saved as a PDF on the ticket and attached to the
            &quot;ticket opened&quot; email to the provider. Nothing is saved until you confirm.
          </div>

          <div className="mx-auto max-w-[720px] rounded-md border border-line bg-white p-8 text-[13px] text-ink shadow-sm">
            <div className="flex items-center gap-4 border-b-2 border-navy pb-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logos/dict-r3.png" alt="" className="h-12 w-auto" />
              <div className="flex-1 text-center leading-tight">
                <div className="text-[11px]">Republic of the Philippines</div>
                <div className="font-display text-[13px] font-bold text-navy">
                  DEPARTMENT OF INFORMATION AND COMMUNICATIONS TECHNOLOGY
                </div>
                <div className="text-[11px]">Regional Office III - Free Public Internet Access Program</div>
              </div>
            </div>
            <h3 className="mt-5 mb-0 text-center font-display text-[17px] font-bold text-navy">INCIDENT MANAGEMENT REPORT</h3>
            <p className="m-0 mb-4 text-center text-[11px] text-muted">Ticket number assigned on confirmation</p>
            <table className="mb-4 w-full border-collapse">
              <tbody>
                {[
                  ["PROJECT:", selected.contract ? `${selected.contract.name} (${selected.contract.program})` : "-"],
                  ["SERVICE PROVIDER:", selected.provider?.name ?? "-"],
                  ["SITE LOCATION:", `${selected.site_code} · ${selected.site_name}, ${place}`],
                  ["DATE:", new Date().toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric", timeZone: "Asia/Manila" })],
                ].map(([k, v]) => (
                  <tr key={k}>
                    <th className="w-40 border border-[#8c99a8] px-2 py-1.5 text-left font-bold">{k}</th>
                    <td className="border border-[#8c99a8] px-2 py-1.5">{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="m-0 mb-2 font-bold">
              1. Service Report as Network Monitoring by DICT Region III and Verified by Network Provider:
            </p>
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-soft">
                  <th className="w-10 border border-[#8c99a8] px-2 py-1.5">NO.</th>
                  <th className="w-44 border border-[#8c99a8] px-2 py-1.5">Description</th>
                  <th className="border border-[#8c99a8] px-2 py-1.5">Accomplishment/Remark</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(([n, d, r]) => (
                  <tr key={n}>
                    <td className="border border-[#8c99a8] px-2 py-1.5 text-center font-bold">{n}</td>
                    <td className="border border-[#8c99a8] px-2 py-1.5">{d}</td>
                    <td className="border border-[#8c99a8] px-2 py-1.5 whitespace-pre-wrap">{r}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-8 w-64">
              <div>Prepared by:</div>
              <div className="mt-8 border-t border-ink pt-1 font-bold">{engineerName || preparedBy}</div>
              <div>Provincial Engineer</div>
              <div>DICT REGION - III</div>
            </div>
            {photos.length > 0 && (
              <div className="mt-6">
                <div className="mb-2 font-bold text-navy">Photos</div>
                <div className="grid grid-cols-2 gap-3">
                  {photoUrls.map((u, i) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={u} src={u} alt={photos[i].name} className="max-h-56 w-full rounded object-contain" />
                  ))}
                </div>
              </div>
            )}
          </div>
          {engineerName && <p className="mt-3 mb-0 text-xs text-muted">Assigned engineer: {engineerName}</p>}
        </div>

        {error && (
          <p role="alert" className="alert-error">
            {error}
          </p>
        )}
        <div className="card flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-outline" disabled={busy !== null} onClick={() => setStep("edit")}>
            ← Edit
          </button>
          <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={confirm}>
            {busy ?? "Confirm & open ticket"}
          </button>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- edit step
  return (
    <form onSubmit={toReview} className="card space-y-6">
      <div>
        <h2 className="card-title">1 · Site</h2>
        {selected ? (
          <div className="mt-3 flex flex-wrap items-start justify-between gap-3 rounded-[10px] border border-line bg-soft p-3">
            <div className="text-sm">
              <div>
                <span className="font-mono text-xs text-muted">{selected.site_code}</span>{" "}
                <b className="font-display">{selected.site_name}</b>
              </div>
              <div className="text-muted">
                {[selected.barangay, selected.municipality, selected.province].filter(Boolean).join(", ")}
              </div>
              <div className="mt-1">
                {selected.provider?.name ?? "—"} · {selected.contract ? `${selected.contract.name} (${selected.contract.program})` : "no contract"}
              </div>
            </div>
            <button type="button" className="btn btn-outline !py-1.5 text-sm" onClick={() => setSiteId("")}>
              Change site
            </button>
          </div>
        ) : (
          <>
            <div className="card-sub">Filter, search, then click the site.</div>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="flex flex-col gap-1">
                <span className="field-label">Province</span>
                <select value={province} onChange={(e) => setProvince(e.target.value)} className="input">
                  <option value="">All provinces</option>
                  {provinces.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="field-label">Provider</span>
                <select value={providerId} onChange={(e) => setProviderId(e.target.value)} className="input">
                  <option value="">All providers</option>
                  {providers.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="field-label">
                  Search
                  <Required />
                </span>
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Code, name or municipality"
                  className="input"
                  autoComplete="off"
                />
              </label>
            </div>
            <div className="mt-2 max-h-72 overflow-y-auto rounded-[10px] border border-line">
              {matches.length === 0 && <p className="m-0 p-3 text-sm text-muted">No sites found.</p>}
              {matches.slice(0, LIST_LIMIT).map((s) => {
                const busySite = s.open_ticket_no !== null;
                return (
                  <button
                    key={s.id}
                    type="button"
                    disabled={busySite}
                    onClick={() => setSiteId(s.id)}
                    className="block w-full border-b border-line px-3 py-2 text-left text-sm last:border-b-0 hover:bg-[#f8fafc] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span className="font-mono text-xs text-muted">{s.site_code}</span>{" "}
                    <span className="font-display font-semibold">{s.site_name}</span>
                    <span className="text-muted">
                      {" "}
                      · {s.municipality}, {s.province} · {s.provider?.short_code ?? ""}
                    </span>
                    {busySite && <span className="pill p-bad ml-2">already has {s.open_ticket_no}</span>}
                  </button>
                );
              })}
            </div>
            <p className="m-0 mt-1 text-xs text-muted">
              {matches.length.toLocaleString()} site(s)
              {matches.length > LIST_LIMIT && `, first ${LIST_LIMIT} shown: narrow it down with the filters or search`}.
            </p>
          </>
        )}
      </div>

      <div>
        <h2 className="card-title">2 · Outage details</h2>
        <div className="card-sub">Times are in Manila time.</div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="field-label">
              Down since
              <Required />
            </span>
            <input type="datetime-local" value={downSince} onChange={(e) => setDownSince(e.target.value)} required className="input" />
            <span className="text-xs text-muted">When the site actually went down (from monitoring).</span>
          </label>
          <label className="flex flex-col gap-1">
            <span className="field-label">
              Issue category
              <Required />
            </span>
            <select value={category} onChange={(e) => setCategory(e.target.value as IssueCategory)} required className="input">
              <option value="" disabled>
                Choose…
              </option>
              {ISSUE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {ISSUE_CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="mt-4 flex flex-col gap-1">
          <span className="field-label">Description</span>
          <textarea rows={3} maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)} className="input" />
        </label>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="field-label">Assigned engineer</span>
            <select value={engineerId} onChange={(e) => setEngineerId(e.target.value)} className="input">
              <option value="">— None yet —</option>
              {engineers.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.full_name}
                </option>
              ))}
            </select>
          </label>
          <FileField
            label={`Photos (optional, up to ${MAX_PHOTOS})`}
            hint="E.g. NMS / monitoring screenshot, site photo. JPG, PNG or WEBP, max 10 MB."
            kind="outage_photo"
            files={photos}
            onChange={(f) => setPhotos(f.slice(0, MAX_PHOTOS))}
            onError={setError}
            accept="image/jpeg,image/png,image/webp"
          />
        </div>
      </div>

      {error && (
        <p role="alert" className="alert-error">
          {error}
        </p>
      )}

      <div className="flex items-center gap-3 border-t border-line pt-4">
        <button type="submit" disabled={!selected} className="btn btn-primary">
          Review incident report →
        </button>
        {!selected && <span className="text-sm text-muted">Pick a site first.</span>}
      </div>
    </form>
  );
}
