import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { toCsv, toXlsx } from "./export";
import type { MonthlyReport, SiteRow } from "./load";
import { DEFAULT_BANDS, bandFor } from "./monthly";

const row: SiteRow = {
  site_id: "s1",
  tickets: 1,
  grossMinutes: 2281,
  excludedMinutes: 120,
  netMinutes: 2161,
  availabilityPercent: 95.15,
  band: bandFor(2161),
  site_code: "X-1",
  site_name: 'School "A", Annex',
  province: "Bulacan",
  municipality: "Malolos",
  provider_id: "p1",
  provider_name: "=Evil Corp",
  provider_code: "EVL",
  contract_name: "C1",
  program: "PICS",
};
const g = {
  key: "p1",
  label: "Provider",
  sites: 1,
  sitesWithDowntime: 1,
  tickets: 1,
  netMinutes: 2161,
  sitesWithCredit: 1,
  compliancePercent: 0,
  avgAvailabilityPercent: 95.15,
};
const report: MonthlyReport = {
  month: { year: 2026, month: 10 },
  bands: DEFAULT_BANDS,
  rows: [row],
  byProvider: [g],
  byContract: [g],
  byProvince: [g],
  totals: g,
};

describe("exports", () => {
  it("CSV quotes commas/quotes and defuses spreadsheet formulas", () => {
    const csv = toCsv(report);
    expect(csv.startsWith("﻿Site code,")).toBe(true);
    expect(csv).toContain('"School ""A"", Annex"');
    expect(csv).toContain(",'=Evil Corp,");
    expect(csv).toContain(",2281,120,2161,");
  });

  it("Excel workbook has the six sheets and the site figures", async () => {
    const buf = await toXlsx(report);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      "Sites",
      "By provider",
      "By contract",
      "By province",
      "Breached sites",
      "Bands",
    ]);
    const sites = wb.getWorksheet("Sites")!;
    expect(sites.getRow(4).getCell(1).value).toBe("X-1");
    expect(sites.getRow(4).getCell(11).value).toBe(2161);
    expect(sites.getRow(4).getCell(15).value).toBe(20);
  });
});
