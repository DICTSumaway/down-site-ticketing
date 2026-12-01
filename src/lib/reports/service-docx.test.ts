import PizZip from "pizzip";
import { describe, expect, it } from "vitest";
import { buildServiceReportDocx } from "./service-docx";

const site = (name: string, logs = 0) => ({
  project: "PROWIN (other)", provider: "MDS", siteName: name, siteCode: `${name}-CODE`, location: `${name}, Tarlac`,
  netMinutes: logs ? 947 : 0, availabilityPercent: logs ? 97.81 : 100, extensionDays: 0,
  logs: Array.from({ length: logs }, (_, i) => ({
    ticket_no: `R3-2026-0000${i}`, reported: "2026-11-03T00:00:00Z", resolved: i ? null : "2026-11-03T15:47:00Z",
    minutes: 947, excludedMinutes: 0, remarks: `Ticket R3-2026-0000${i} · No internet`,
  })),
  exemptions: logs ? ["R3-2026-00000 – Power interruption: Brownout (120 min)"] : [],
});

async function documentXml(sites: ReturnType<typeof site>[]) {
  const buf = await buildServiceReportDocx({ periodLabel: "November 1 – 30, 2026", preparedBy: "Juan Dela Cruz", sites, formatTime: (s) => s.slice(0, 10) });
  return new PizZip(buf).file("word/document.xml")!.asText();
}

describe("buildServiceReportDocx (DICT template)", () => {
  it("fills every placeholder", async () => {
    const xml = await documentXml([site("Alpha School", 2)]);
    expect(xml).not.toMatch(/\{[#/@]?[a-zA-Z]+\}/); // no tag left
    for (const s of ["Alpha School", "Alpha School-CODE", "PROWIN (other)", "MDS", "November 1 – 30, 2026", "97.81%", "947", "Still down", "Brownout", "Juan Dela Cruz"]) {
      expect(xml).toContain(s);
    }
  });

  it("repeats the pages per site with a section break between sites only", async () => {
    const xml = await documentXml([site("Alpha School"), site("Beta School"), site("Gamma School")]);
    expect(xml.match(/MONTHLY SERVICE REPORT/g)).toHaveLength(3);
    expect(xml.match(/MONTHLY DOWNTIME REPORT/g)).toHaveLength(3);
    expect(xml.match(/<w:sectPr/g)).toHaveLength(3); // 2 breaks + the document's own
    expect(xml).toContain("No Downtime");
    expect(xml).toContain("None.");
  });
});
