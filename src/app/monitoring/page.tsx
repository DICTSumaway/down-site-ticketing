import Link from "next/link";
import { requireRole } from "@/lib/auth";
import {
  CLIENT_DATA,
  COORDINATORS,
  DAILY_CHECKLIST,
  DAILY_SHEET,
  DECLARATION,
  FLOW,
  MONTHLY_CHECKLIST,
  NMS,
  NOC_FILE,
  NOC_REPORT_TEMPLATE,
  SLA_TRACKER_SAMPLE,
  type Link as L,
} from "@/lib/monitoring/data";
import { Checklist, Flow, ToolsAndContracts } from "./MonitoringParts";

export const instant = false;

function Ext({ l }: { l: L }) {
  return (
    <a href={l.url} target="_blank" rel="noreferrer" className="link">
      {l.label} ↗
    </a>
  );
}

/** NOC monitoring: the daily/monthly routine, the cloud tools and the contracts we monitor (DICT staff only). */
export default async function MonitoringPage() {
  await requireRole(["dict_admin", "dict_engineer", "viewer"]);

  return (
    <div className="space-y-5">
      <div className="page-top">
        <span className="badge">NOC · DICT Region 3</span>
        <h1>Monitoring</h1>
        <p>From the cloud tools to NMSv2: check every site, record it, gather the data and declare it.</p>
      </div>

      <div className="rounded-[12px] border border-[#f1d868] bg-[#fff8d6] px-4 py-3 text-[13.5px] text-[#6b5400]">
        <b>Passwords:</b> links and logins for every tool are in the <Ext l={NOC_FILE} />. Never paste a password in a chat, report or
        screenshot.
      </div>

      <section className="card">
        <h2 className="card-title">Quick links</h2>
        <div className="card-sub">The sheets used every day and every month.</div>
        <div className="grid gap-x-6 gap-y-2 text-[14px] sm:grid-cols-2">
          <div>
            <b className="text-muted text-[12px] uppercase">Daily</b>
            <ul className="mt-1 mb-0 space-y-1 pl-4">
              <li>
                <Ext l={DAILY_SHEET} />
              </li>
              <li>
                <Ext l={COORDINATORS} />
              </li>
              <li>
                <Link href="/tickets" className="link">
                  Tickets in this system
                </Link>{" "}
                ·{" "}
                <Link href="/tickets/new" className="link">
                  open a new ticket
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <b className="text-muted text-[12px] uppercase">Monthly / always</b>
            <ul className="mt-1 mb-0 space-y-1 pl-4">
              <li>
                <Ext l={CLIENT_DATA} />
              </li>
              <li>
                <Ext l={DECLARATION} />
              </li>
              <li>
                <Ext l={NMS} />
              </li>
              <li>
                <Ext l={NOC_REPORT_TEMPLATE} />
              </li>
              <li>
                <Ext l={SLA_TRACKER_SAMPLE} />
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section className="card">
        <h2 className="card-title">Monitoring flow</h2>
        <div className="card-sub">Steps 1–3 every day, step 4 every month. No declaration, no NMSv2. Tap a step.</div>
        <Flow steps={FLOW} />
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Checklist id="daily" kind="day" title="Today's checklist" items={DAILY_CHECKLIST} />
        <Checklist id="monthly" kind="month" title="This month's checklist" items={MONTHLY_CHECKLIST} />
      </div>

      <section className="card">
        <h2 className="card-title">Cloud tools and the sites we monitor</h2>
        <div className="card-sub">Tap a tool&apos;s count to see only its contracts. These are the only contracts the NOC monitors.</div>
        <ToolsAndContracts />
      </section>
    </div>
  );
}
