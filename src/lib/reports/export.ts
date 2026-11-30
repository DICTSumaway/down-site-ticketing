import ExcelJS from "exceljs";
import { monthKey, monthLabel } from "./monthly";
import type { GroupRow, MonthlyReport, SiteRow } from "./load";

/** Columns of the per-site export (CSV and Excel share them). */
const SITE_COLUMNS: { header: string; value: (r: SiteRow) => string | number; width: number }[] = [
  { header: "Site code", value: (r) => r.site_code, width: 16 },
  { header: "Site name", value: (r) => r.site_name, width: 34 },
  { header: "Municipality", value: (r) => r.municipality, width: 20 },
  { header: "Province", value: (r) => r.province, width: 14 },
  { header: "Provider", value: (r) => r.provider_name, width: 26 },
  { header: "Contract", value: (r) => r.contract_name, width: 28 },
  { header: "Program", value: (r) => r.program, width: 10 },
  { header: "Tickets", value: (r) => r.tickets, width: 9 },
  { header: "Downtime (min)", value: (r) => r.grossMinutes, width: 15 },
  { header: "Excluded (min)", value: (r) => r.excludedMinutes, width: 15 },
  { header: "Net downtime (min)", value: (r) => r.netMinutes, width: 18 },
  { header: "Net downtime (h)", value: (r) => Math.round((r.netMinutes / 60) * 100) / 100, width: 15 },
  { header: "Availability %", value: (r) => Math.round(r.availabilityPercent * 100) / 100, width: 14 },
  { header: "Band", value: (r) => r.band.availability_label, width: 13 },
  { header: "Service credit %", value: (r) => r.band.credit_percent, width: 15 },
  { header: "Extension days", value: (r) => r.band.extension_days, width: 14 },
];

const GROUP_COLUMNS: { header: string; value: (g: GroupRow) => string | number; width: number }[] = [
  { header: "Name", value: (g) => g.label, width: 34 },
  { header: "Sites", value: (g) => g.sites, width: 8 },
  { header: "Sites with downtime", value: (g) => g.sitesWithDowntime, width: 18 },
  { header: "Tickets", value: (g) => g.tickets, width: 9 },
  { header: "Net downtime (min)", value: (g) => g.netMinutes, width: 18 },
  { header: "Net downtime (h)", value: (g) => Math.round((g.netMinutes / 60) * 100) / 100, width: 15 },
  { header: "Sites with service credit", value: (g) => g.sitesWithCredit, width: 22 },
  { header: "SLA compliance % (sites without credit)", value: (g) => Math.round(g.compliancePercent * 100) / 100, width: 34 },
  { header: "Average availability %", value: (g) => Math.round(g.avgAvailabilityPercent * 100) / 100, width: 20 },
];

export function exportFileName(report: MonthlyReport, ext: "csv" | "xlsx"): string {
  return `downtime-report-${monthKey(report.month)}.${ext}`;
}

function csvCell(v: string | number): string {
  const s = String(v);
  // Quote when needed; prefix formula-like text so spreadsheets do not execute it.
  const safe = /^[=+\-@]/.test(s) && typeof v === "string" ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Per-site CSV (UTF-8 with BOM so Excel shows "–" and "ñ" correctly). */
export function toCsv(report: MonthlyReport): string {
  const lines = [SITE_COLUMNS.map((c) => csvCell(c.header)).join(",")];
  for (const r of report.rows) lines.push(SITE_COLUMNS.map((c) => csvCell(c.value(r))).join(","));
  return "﻿" + lines.join("\r\n") + "\r\n";
}

/** Excel workbook: Sites, By provider, By contract, By province, Breached sites, Bands. */
export async function toXlsx(report: MonthlyReport): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "DICT Region 3 - NOC Monitoring Ticketing";
  wb.created = new Date();
  const title = `Monthly downtime report: ${monthLabel(report.month)} (Asia/Manila)`;

  const addSheet = <T>(name: string, cols: { header: string; value: (x: T) => string | number; width: number }[], data: T[]) => {
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 3 }] });
    ws.getCell("A1").value = title;
    ws.getCell("A1").font = { bold: true, size: 13 };
    ws.columns = cols.map((c) => ({ width: c.width }));
    const header = ws.getRow(3);
    cols.forEach((c, i) => (header.getCell(i + 1).value = c.header));
    header.font = { bold: true, color: { argb: "FFFFFFFF" } };
    header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF003366" } };
    data.forEach((x, i) => {
      const row = ws.getRow(4 + i);
      cols.forEach((c, j) => (row.getCell(j + 1).value = c.value(x)));
    });
    return ws;
  };

  addSheet("Sites", SITE_COLUMNS, report.rows);
  addSheet("By provider", GROUP_COLUMNS, [...report.byProvider, report.totals]);
  addSheet("By contract", GROUP_COLUMNS, report.byContract);
  addSheet("By province", GROUP_COLUMNS, report.byProvince);
  addSheet("Breached sites", SITE_COLUMNS, report.rows.filter((r) => r.band.credit_percent > 0));
  addSheet(
    "Bands",
    [
      { header: "Downtime from (min)", value: (b: MonthlyReport["bands"][number]) => b.downtime_from_min, width: 20 },
      { header: "Downtime to (min)", value: (b) => b.downtime_to_min ?? "and above", width: 18 },
      { header: "Monthly availability", value: (b) => b.availability_label, width: 20 },
      { header: "Service credit %", value: (b) => b.credit_percent, width: 16 },
      { header: "Extension days", value: (b) => b.extension_days, width: 14 },
    ],
    report.bands,
  );

  return Buffer.from(await wb.xlsx.writeBuffer());
}
