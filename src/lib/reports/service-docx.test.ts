import PizZip from "pizzip";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildServiceReportDocx, imageSize } from "./service-docx";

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

describe("Network Logs photos", () => {
  const png = new Uint8Array(readFileSync("public/logos/dict-r3.png"));

  it("reads image sizes from PNG and JPEG headers", () => {
    expect(imageSize({ data: png, type: "png" })).toEqual({ w: 103, h: 144 });
    // minimal JPEG: SOI, then SOF0 with height 100, width 200
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x64, 0x00, 0xc8, 0x03]);
    expect(imageSize({ data: jpg, type: "jpeg" })).toEqual({ w: 200, h: 100 });
  });

  it("puts photos in both boxes of a one-site report", async () => {
    const buf = await buildServiceReportDocx({
      periodLabel: "Nov 2026", preparedBy: "X", sites: [site("Alpha School")], formatTime: (s) => s,
      photos: { box1: [{ data: png, type: "png" }, { data: png, type: "png" }], box2: [{ data: png, type: "png" }] },
    });
    const zip = new PizZip(buf);
    const xml = zip.file("word/document.xml")!.asText();
    expect(xml.match(/r:embed="rIdNetLog\d"/g)).toHaveLength(3);
    expect(zip.file("word/media/network-log-3.png")).toBeTruthy();
    expect(zip.file("word/_rels/document.xml.rels")!.asText()).toContain('Id="rIdNetLog3"');
  });

  it("ignores photos when the report has several sites", async () => {
    const buf = await buildServiceReportDocx({
      periodLabel: "Nov 2026", preparedBy: "X", sites: [site("A"), site("B")], formatTime: (s) => s,
      photos: { box1: [{ data: png, type: "png" }], box2: [] },
    });
    expect(new PizZip(buf).file("word/document.xml")!.asText()).not.toContain("rIdNetLog");
  });
});
