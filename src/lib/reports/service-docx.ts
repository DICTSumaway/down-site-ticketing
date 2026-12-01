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
  /** Photos for the Network Logs boxes: box1 = Service Report page, box2 = Downtime Report page. */
  photos?: { box1: Photo[]; box2: Photo[] };
};

export type Photo = { data: Uint8Array; type: "jpeg" | "png" };

/** Pixel size of a JPEG or PNG, read from its header. */
export function imageSize(p: Photo): { w: number; h: number } {
  const d = p.data;
  if (p.type === "png") {
    const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
    return { w: dv.getUint32(16), h: dv.getUint32(20) };
  }
  let i = 2;
  while (i + 9 < d.length) {
    if (d[i] !== 0xff) { i++; continue; }
    const marker = d[i + 1];
    const len = (d[i + 2] << 8) | d[i + 3];
    // SOF0..SOF15 except DHT (C4), JPG (C8), DAC (CC)
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { h: (d[i + 5] << 8) | d[i + 6], w: (d[i + 7] << 8) | d[i + 8] };
    }
    i += 2 + len;
  }
  throw new Error("Unreadable image");
}

const EMU_PER_INCH = 914_400;

/** Inline pictures, side by side, scaled to fit the box. */
function photosXml(photos: { rid: string; photo: Photo; name: string }[], idStart: number, maxH: number): string {
  if (photos.length === 0) return "";
  const maxW = photos.length === 1 ? 6.5 : 3.15; // inches; the box is ~7 in wide
  const h = photos.length === 1 ? maxH : Math.min(maxH, 2.6);
  const runs = photos.map(({ rid, photo, name }, k) => {
    const { w: pw, h: ph } = imageSize(photo);
    const scale = Math.min(maxW / pw, h / ph);
    const cx = Math.round(pw * scale * EMU_PER_INCH);
    const cy = Math.round(ph * scale * EMU_PER_INCH);
    const id = idStart + k;
    return (
      `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>` +
      `<wp:docPr id="${id}" name="Network log ${id}"/>` +
      `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
      `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>` +
      `</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>` +
      (k < photos.length - 1 ? `<w:r><w:t xml:space="preserve">  </w:t></w:r>` : "")
    );
  });
  return `<w:p><w:pPr><w:spacing w:before="80" w:after="80"/><w:jc w:val="center"/></w:pPr>${runs.join("")}</w:p>`;
}

/** Adds the photo files to the .docx and returns the picture XML for each box. */
function addPhotos(zip: PizZip, photos: ServiceDocInput["photos"]): { box1: string; box2: string; count: number } {
  if (!photos || (photos.box1.length === 0 && photos.box2.length === 0)) return { box1: "", box2: "", count: 0 };
  const relsPath = "word/_rels/document.xml.rels";
  let rels = zip.file(relsPath)!.asText();
  let types = zip.file("[Content_Types].xml")!.asText();
  for (const [ext, mime] of [["jpeg", "image/jpeg"], ["png", "image/png"]]) {
    if (!types.includes(`Extension="${ext}"`)) types = types.replace("<Default ", `<Default Extension="${ext}" ContentType="${mime}"/><Default `);
  }
  zip.file("[Content_Types].xml", types);
  let n = 0;
  const place = (list: Photo[]) =>
    list.map((photo) => {
      n += 1;
      const name = `network-log-${n}.${photo.type}`;
      const rid = `rIdNetLog${n}`;
      zip.file(`word/media/${name}`, photo.data);
      rels = rels.replace("</Relationships>", `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${name}"/></Relationships>`);
      return { rid, photo, name };
    });
  const b1 = place(photos.box1);
  const b2 = place(photos.box2);
  zip.file(relsPath, rels);
  return { box1: photosXml(b1, 9001, 4), box2: photosXml(b2, 9101, 3), count: n };
}

export const TEMPLATE_PATH = path.join(process.cwd(), "src/lib/reports/templates/service-downtime-report.docx");

const pct = (n: number) => `${n.toFixed(2)}%`;

/** Ends one site's report: a new section, so the next site starts on a new page with the first-page header. */
function sectionBreak(templateXml: string): string {
  const sect = templateXml.slice(templateXml.lastIndexOf("<w:sectPr"), templateXml.lastIndexOf("</w:sectPr>") + "</w:sectPr>".length);
  return `<w:p><w:pPr>${sect}</w:pPr></w:p>`;
}

/** photoXml: picture XML per Network Logs box; used only for a one-site report. */
export function templateData(input: ServiceDocInput, breakXml: string, photoXml: { box1: string; box2: string } = { box1: "", box2: "" }) {
  const one = input.sites.length === 1;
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
      photos1: one ? photoXml.box1 : "",
      blank1: !(one && photoXml.box1),
      blank2: !(one && photoXml.box2),
      photos2: one ? photoXml.box2 : "",
    })),
  };
}

export async function buildServiceReportDocx(input: ServiceDocInput, template: Buffer = fs.readFileSync(TEMPLATE_PATH)): Promise<Buffer> {
  const zip = new PizZip(template);
  const breakXml = sectionBreak(zip.file("word/document.xml")!.asText());
  const photoXml = input.sites.length === 1 ? addPhotos(zip, input.photos) : { box1: "", box2: "" };
  const doc = new Docxtemplater(zip, { paragraphLoop: true, linebreaks: true, nullGetter: () => "" });
  doc.render(templateData(input, breakXml, photoXml));
  return doc.getZip().generate({ type: "nodebuffer", compression: "DEFLATE" }) as Buffer;
}
