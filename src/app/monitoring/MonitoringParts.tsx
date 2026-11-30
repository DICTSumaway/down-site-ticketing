"use client";

import { useState, useSyncExternalStore } from "react";
import { CONTRACTS, TOOLS, totals, type FlowStep } from "@/lib/monitoring/data";

const WHEN_PILL: Record<FlowStep["when"], string> = {
  Daily: "p-info",
  Monthly: "p-warn",
  Always: "p-mut",
  Goal: "p-ok",
};

/** The 6-step monitoring flow: tap a step to read it. */
export function Flow({ steps }: { steps: FlowStep[] }) {
  const [open, setOpen] = useState(1);
  const s = steps.find((x) => x.n === open)!;
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {steps.map((x) => (
          <button
            key={x.n}
            type="button"
            onClick={() => setOpen(x.n)}
            className={`tile text-left ${x.n === open ? "is-on" : ""}`}
          >
            <span className="flex items-center justify-between gap-2">
              <b className="flex h-7 w-7 items-center justify-center rounded-full bg-navy text-[13px] text-white">{x.n}</b>
              <span className={`pill ${WHEN_PILL[x.when]}`}>{x.when}</span>
            </span>
            <b className="mt-2 block text-[14px] leading-tight text-navy">{x.title}</b>
          </button>
        ))}
      </div>
      <div className="rounded-[12px] border border-line bg-soft p-4">
        <b className="font-display text-[16px] text-navy">
          {s.n}. {s.title}
        </b>
        <p className="mt-1 mb-2 text-[14px]">{s.text}</p>
        <p className="m-0 text-[13px]">
          <b>Output:</b> {s.output}
        </p>
        {(s.links.length > 0 || s.inApp) && (
          <div className="mt-3 flex flex-wrap gap-2">
            {s.links.map((l) => (
              <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="btn btn-outline !px-3 !py-1 text-xs">
                {l.label} ↗
              </a>
            ))}
            {s.inApp && (
              <a href={s.inApp.href} className="btn btn-primary !px-3 !py-1 text-xs">
                {s.inApp.label}
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Cloud tools (tap to filter the contracts table) + the contracts we monitor. */
export function ToolsAndContracts() {
  const [tool, setTool] = useState<string | null>(null);
  const rows = tool ? CONTRACTS.filter((c) => c.tool === tool) : CONTRACTS;
  const t = totals(rows);
  return (
    <div className="space-y-4">
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {TOOLS.map((x) => {
          const mine = x.match ? totals(CONTRACTS.filter((c) => c.tool === x.match)) : null;
          const on = tool !== null && tool === x.match;
          return (
            <div key={x.name} className={`tile flex flex-col gap-1.5 ${on ? "is-on" : ""}`}>
              <b className="text-[14px] text-navy">{x.name}</b>
              <a href={x.url} target="_blank" rel="noreferrer" className="link text-[13px] break-all">
                {x.host} ↗
              </a>
              {mine ? (
                <button
                  type="button"
                  onClick={() => setTool(on ? null : x.match)}
                  className="mt-auto text-left text-[12.5px] text-muted hover:text-navy"
                  title="Show only this tool's contracts"
                >
                  {mine.contracts} contract{mine.contracts === 1 ? "" : "s"} · {mine.sites} sites · {mine.aps.toLocaleString()} APs{" "}
                  <span className="text-navy">{on ? "· showing ✕" : "· show"}</span>
                </button>
              ) : (
                <span className="mt-auto text-[12.5px] text-muted">{x.note}</span>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <b className="text-[14px]">
          {tool ? `${tool}: ` : "All tools: "}
          {t.contracts} contracts · {t.sites.toLocaleString()} sites · {t.aps.toLocaleString()} APs
        </b>
        {tool && (
          <button type="button" onClick={() => setTool(null)} className="btn btn-ghost !px-3 !py-1 text-xs">
            Show all
          </button>
        )}
      </div>
      <div className="tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Contract</th>
              <th className="text-right">Sites</th>
              <th className="text-right">APs</th>
              <th>Tool</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.contract}>
                <td className="font-semibold">{r.contract}</td>
                <td className="text-right tabular-nums">{r.sites}</td>
                <td className="text-right tabular-nums">{r.aps}</td>
                <td>{r.tool}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td className="font-bold">Total</td>
              <td className="text-right font-bold tabular-nums">{t.sites.toLocaleString()}</td>
              <td className="text-right font-bold tabular-nums">{t.aps.toLocaleString()}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

// ---- checklists: ticks are kept in this browser, per day (daily) or per month (monthly) ----

const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  window.addEventListener("storage", l);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", l);
  };
};
function useStored(key: string): string {
  return useSyncExternalStore(
    subscribe,
    () => {
      try {
        return window.localStorage.getItem(key) ?? "";
      } catch {
        return "";
      }
    },
    () => "",
  );
}
function store(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
  for (const l of listeners) l();
}

/** Today's date (or month) in Manila, e.g. 2026-11-30 / 2026-11. */
function manilaPeriod(kind: "day" | "month"): string {
  const d = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return kind === "day" ? d : d.slice(0, 7);
}

export function Checklist({
  id,
  kind,
  title,
  items,
}: {
  id: string;
  kind: "day" | "month";
  title: string;
  items: { title: string; text: string }[];
}) {
  const period = useSyncExternalStore(
    subscribe,
    () => manilaPeriod(kind),
    () => "",
  );
  const key = `noc-checklist:${id}:${period}`;
  const raw = useStored(key);
  const done = new Set(raw ? raw.split(",") : []);
  const toggle = (i: number) => {
    const next = new Set(done);
    if (next.has(String(i))) next.delete(String(i));
    else next.add(String(i));
    store(key, [...next].join(","));
  };
  const count = items.filter((_, i) => done.has(String(i))).length;

  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="card-title m-0">{title}</h2>
        <span className={`pill ${count === items.length ? "p-ok" : "p-mut"}`}>
          {count} / {items.length} done{period ? ` · ${period}` : ""}
        </span>
      </div>
      <ul className="m-0 list-none space-y-1.5 p-0">
        {items.map((it, i) => (
          <li key={i}>
            <label className="flex cursor-pointer items-start gap-2.5 rounded-[9px] px-2 py-1.5 hover:bg-soft">
              <input type="checkbox" className="mt-1" checked={done.has(String(i))} onChange={() => toggle(i)} />
              <span>
                <b className={`block text-[14px] ${done.has(String(i)) ? "text-muted line-through" : "text-navy"}`}>{it.title}</b>
                <span className="text-[13px] text-muted">{it.text}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <p className="m-0 text-[12px] text-muted">
        Ticks are saved in this browser only and start fresh every {kind === "day" ? "day" : "month"} (Manila time).
      </p>
    </section>
  );
}
