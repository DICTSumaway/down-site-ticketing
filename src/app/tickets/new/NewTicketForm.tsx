"use client";

import { useActionState, useMemo, useState } from "react";
import { createTicketAction, type ActionState } from "../actions";
import { ISSUE_CATEGORIES, ISSUE_CATEGORY_LABELS } from "@/lib/tickets/rules";
import type { Engineer, Site } from "@/lib/tickets/types";

type SiteOption = Site & { open_ticket_no: string | null };

function Required() {
  return <span className="text-bad"> *</span>;
}

export function NewTicketForm({
  sites,
  engineers,
  defaultEngineerId,
  defaultDownSince,
}: {
  sites: SiteOption[];
  engineers: Engineer[];
  defaultEngineerId: string;
  defaultDownSince: string;
}) {
  const [engineerId, setEngineerId] = useState(
    engineers.some((e) => e.id === defaultEngineerId) ? defaultEngineerId : "",
  );
  const [state, formAction, pending] = useActionState<ActionState, FormData>(createTicketAction, {});
  const [search, setSearch] = useState("");
  const [siteId, setSiteId] = useState("");
  // Controlled fields so typed values survive if the server returns an error.
  const [downSince, setDownSince] = useState(defaultDownSince);
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sites;
    return sites.filter((s) =>
      [s.site_code, s.site_name, s.municipality, s.province].some((v) => v.toLowerCase().includes(q)),
    );
  }, [sites, search]);

  const selected = sites.find((s) => s.id === siteId) ?? null;

  return (
    <form action={formAction} className="card space-y-5">
      <input type="hidden" name="site_id" value={siteId} />

      <div>
        <h2 className="card-title">1 · Site</h2>
        <div className="card-sub">Search by site code, name, municipality or province, then click the site.</div>
        <label htmlFor="site-search" className="field-label">
          Site
          <Required />
        </label>
        <input
          id="site-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="e.g. TEST-R3-0003 or Malolos"
          className="input mt-1"
          autoComplete="off"
        />
        <div className="mt-2 max-h-60 overflow-y-auto rounded-[10px] border border-line">
          {matches.length === 0 && <p className="p-3 text-sm text-muted">No sites found.</p>}
          {matches.map((s) => {
            const busy = s.open_ticket_no !== null;
            const isSel = s.id === siteId;
            return (
              <button
                key={s.id}
                type="button"
                disabled={busy}
                onClick={() => setSiteId(s.id)}
                aria-pressed={isSel}
                className={`block w-full border-b border-line border-l-4 px-3 py-2 text-left text-sm last:border-b-0 ${
                  isSel ? "border-l-navy bg-soft" : "border-l-transparent hover:bg-[#f8fafc]"
                } disabled:cursor-not-allowed disabled:opacity-50`}
              >
                <span className="font-mono text-xs text-muted">{s.site_code}</span>{" "}
                <span className="font-display font-semibold">{s.site_name}</span>
                <span className="text-muted">
                  {" "}
                  · {s.municipality}, {s.province}
                </span>
                {busy && <span className="pill p-bad ml-2">already has {s.open_ticket_no}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {selected && (
        <div className="grid gap-3 rounded-lg border-l-4 border-gold bg-soft p-3 text-sm sm:grid-cols-2">
          <div>
            <div className="field-label">Provider (from site)</div>
            <div className="font-display font-semibold">{selected.provider?.name ?? "—"}</div>
          </div>
          <div>
            <div className="field-label">Contract (from site)</div>
            <div className="font-display font-semibold">
              {selected.contract ? `${selected.contract.name} · ${selected.contract.program}` : "—"}
            </div>
          </div>
        </div>
      )}

      <div>
        <h2 className="card-title">2 · Outage details</h2>
        <div className="card-sub">Times are in Manila time.</div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="field-label">
              Down since
              <Required />
            </span>
            <input
              type="datetime-local"
              name="down_since"
              value={downSince}
              onChange={(e) => setDownSince(e.target.value)}
              required
              className="input"
            />
            <span className="text-xs text-muted">When the site actually went down (from monitoring).</span>
          </label>
          <label className="flex flex-col gap-1">
            <span className="field-label">
              Issue category
              <Required />
            </span>
            <select
              name="issue_category"
              required
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="input"
            >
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
          <textarea
            name="description"
            rows={4}
            maxLength={4000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="input"
          />
        </label>
        <label className="mt-4 flex flex-col gap-1 sm:max-w-sm">
          <span className="field-label">Assigned engineer</span>
          <select
            name="assigned_engineer_id"
            value={engineerId}
            onChange={(e) => setEngineerId(e.target.value)}
            className="input"
          >
            <option value="">— None yet —</option>
            {engineers.map((e) => (
              <option key={e.id} value={e.id}>
                {e.full_name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {state.error && (
        <p role="alert" className="alert-error">
          {state.error}
        </p>
      )}

      <div className="flex items-center gap-3 border-t border-line pt-4">
        <button type="submit" disabled={pending || !siteId} className="btn btn-primary">
          {pending ? "Creating…" : "Open ticket"}
        </button>
        {!siteId && <span className="text-sm text-muted">Pick a site first.</span>}
      </div>
    </form>
  );
}
