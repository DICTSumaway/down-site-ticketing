/**
 * Word (.docx) Monthly Service + Downtime Report, filled into DICT's own template
 * (templates/service-downtime-report.docx, made by scripts/make-service-report-template.mjs).
 * The template's pages repeat for every site, with a section break between sites.
 */
import fs from "node:fs";
import path from "node:path";
import Docxtemplater from "docxtemplater";
import PizZip from "pizzip";
import type { OutageLog } from "./service-report";

export type ServiceDocSite = {
  project: string;
  provider: string;
  siteName: string;
  siteCode: string;
  location: string;
  netMinutes: number;
  availabilityPercent: number;
  extensionDays: number;
  logs: OutageLog[];
  exemptions: string[];
};

export type ServiceDocInput = {
  periodLabel: string;
  preparedBy: string;
  sites: ServiceDocSite[];
  /** Formats an ISO time in Manila time. */
  formatTime: (iso: string) => string;
};

export const TEMPLATE_PATH = path.join(process.cwd(), "src/lib/reports/templates/service-downtime-report.docx");

const pct = (n: number) => `${n.toFixed(2)}%`;

/** Ends one site's report: a new section, so the next site starts on a new page with the first-page header. */
function sectionBreak(templateXml: string): string {
  const sect = templateXml.slice(templateXml.lastIndexOf("<w:sectPr"), templateXml.lastIndexOf("</w:sectPr>") + "</w:sectPr>".length);
  return `<w:p><w:pPr>${sect}</w:pPr></w:p>`;
}

export function templateData(input: ServiceDocInput, breakXml: string) {
  return {
    sites: input.sites.map((s, i) => ({
      project: s.project,
      provider: s.provider,
      location: s.location,
      period: input.periodLabel,
      acceptance: "",
      siteName: s.siteName,
      siteCode: s.siteCode,
      availability: pct(s.availabilityPercent),
      totalMinutes: s.netMinutes.toLocaleString("en-PH"),
      extension: String(s.extensionDays),
      logs:
        s.logs.length === 0
          ? [{ siteName: s.siteName, reported: "", resolved: "", minutes: "", remarks: "No Downtime" }]
          : s.logs.map((l) => ({
              siteName: s.siteName,
              reported: input.formatTime(l.reported),
              resolved: l.resolved ? input.formatTime(l.resolved) : "Still down",
              minutes: l.minutes.toLocaleString("en-PH"),
              remarks: l.remarks,
            })),
      exemptions: s.exemptions.length ? s.exemptions.map((e) => `• ${e}`).join("\n") : "None.",
      preparedBy: input.preparedBy,
      sectionBreak: i < input.sites.length - 1 ? breakXml : "",
    })),
  };
}

export async function buildServiceReportDocx(input: ServiceDocInput, template: Buffer = fs.readFileSync(TEMPLATE_PATH)): Promise<Buffer> {
  const zip = new PizZip(template);
  const breakXml = sectionBreak(zip.file("word/document.xml")!.asText());
  const doc = new Docxtemplater(zip, { paragraphLoop: true, linebreaks: true, nullGetter: () => "" });
  doc.render(templateData(input, breakXml));
  return doc.getZip().generate({ type: "nodebuffer", compression: "DEFLATE" }) as Buffer;
}
