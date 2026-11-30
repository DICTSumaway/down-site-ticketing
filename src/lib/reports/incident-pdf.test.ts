import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildIncidentReportPdf } from "./incident-pdf";

// 1x1 PNG
const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);

const base = {
  ticketNo: "R3-2026-00123",
  project: "PICS PP Phase 2 (PICS)",
  serviceProvider: "Converge ICT Solutions, Inc.",
  siteLocation: "R3-AUR-001 · Baler Central School, Poblacion, Baler, Aurora",
  date: "Nov 30, 2026",
  rows: {
    dateTime: "Nov 30, 2026 08:00 (Manila) → ongoing",
    nature: "No internet – AP offline in NMS",
    action: "Ticket opened and endorsed to the provider.",
    status: "Open – site down.",
  },
  signatories: [{ label: "Prepared by:", name: "Juan Dela Cruz", lines: ["Provincial Engineer", "DICT REGION - III"] }],
};

describe("Incident Management Report PDF", () => {
  it("builds a valid one-page PDF without photos, even with characters the PDF font lacks (→ – ·)", async () => {
    const bytes = await buildIncidentReportPdf({ ...base, photos: [] });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe("Incident Management Report R3-2026-00123");
  });

  it("adds pages for many photos and long text", async () => {
    const photos = Array.from({ length: 6 }, (_, i) => ({ bytes: PNG, type: "png" as const, caption: `Photo ${i + 1}` }));
    const long = "Lorem ipsum dolor sit amet ".repeat(80);
    const bytes = await buildIncidentReportPdf({
      ...base,
      rows: { ...base.rows, action: long },
      photos,
      logoPng: PNG,
      signatories: [
        { label: "Prepared by:", name: "NOC Staff", lines: ["Network Provider", "Converge"] },
        { label: "Confirmed by:", name: "Maria Santos", lines: ["School Principal", "Beneficiary"] },
      ],
    });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThan(1);
  });

  it("does not crash on an unreadable photo", async () => {
    const bytes = await buildIncidentReportPdf({
      ...base,
      photos: [{ bytes: new Uint8Array([1, 2, 3]), type: "jpg", caption: "broken" }],
    });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
});
