"use client";

import { useActionState, useMemo, useState } from "react";
import { createTicketAction, type ActionState } from "../actions";
import { ISSUE_CATEGORIES, ISSUE_CATEGORY_LABELS } from "@/lib/tickets/rules";
import type { Site } from "@/lib/tickets/types";

type SiteOption = Site & { open_ticket_no: string | null };

const input = "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm";

export function NewTicketForm({ sites, defaultDownSince }: { sites: SiteOption[]; defaultDownSince: string }) {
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
    <form action={formAction} className="space-y-5 rounded-lg border border-slate-200 bg-white p-5">
      <input type="hidden" name="site_id" value={siteId} />

      <fieldset className="space-y-2">
        <label htmlFor="site-search" className="block text-sm font-medium">
          Site <span className="text-red-600">*</span>
        </label>
        <input
          id="site-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Type site code, name, municipality or province…"
          className={input}
          autoComplete="off"
        />
        <div className="max-h-56 overflow-y-auto rounded-md border border-slate-200">
          {matches.length === 0 && <p className="p-3 text-sm text-slate-500">No sites found.</p>}
          {matches.map((s) => {
            const busy = s.open_ticket_no !== null;
            const isSel = s.id === siteId;
            return (
              <button
                key={s.id}
                type="button"
                disabled={busy}
                onClick={() => setSiteId(s.id)}
                className={`block w-full border-b border-slate-100 px-3 py-2 text-left text-sm last:border-0 ${
                  isSel ? "bg-blue-50 ring-1 ring-inset ring-blue-400" : "hover:bg-slate-50"
                } disabled:cursor-not-allowed disabled:opacity-50`}
              >
                <span className="font-mono text-xs text-slate-500">{s.site_code}</span>{" "}
                <span className="font-medium">{s.site_name}</span>
                <span className="text-slate-500">
                  {" "}
                  · {s.municipality}, {s.province}
                </span>
                {busy && <span className="ml-2 text-xs text-red-700">(already has {s.open_ticket_no})</span>}
              </button>
            );
          })}
        </div>
      </fieldset>

      {selected && (
        <div className="grid grid-cols-2 gap-3 rounded-md bg-slate-50 p-3 text-sm">
          <div>
            <div className="text-xs text-slate-500">Provider (from site)</div>
            <div className="font-medium">{selected.provider?.name ?? "—"}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Contract (from site)</div>
            <div className="font-medium">
              {selected.contract ? `${selected.contract.name} · SLA ${selected.contract.restoration_sla_hours}h` : "—"}
            </div>
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-medium">
          <span>
            Down since (Manila time) <span className="text-red-600">*</span>
          </span>
          <input
            type="datetime-local"
            name="down_since"
            value={downSince}
            onChange={(e) => setDownSince(e.target.value)}
            required
            className={input}
          />
          <span className="block text-xs font-normal text-slate-500">When the site actually went down.</span>
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span>
            Issue category <span className="text-red-600">*</span>
          </span>
          <select
            name="issue_category"
            required
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className={input}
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

      <label className="block space-y-1 text-sm font-medium">
        <span>Description</span>
        <textarea
          name="description"
          rows={4}
          maxLength={4000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className={input}
        />
      </label>

      <p className="text-xs text-slate-500">Assigned engineer: available after login is added (Phase 2).</p>

      {state.error && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending || !siteId}
        className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
      >
        {pending ? "Creating…" : "Open ticket"}
      </button>
    </form>
  );
}
