/**
 * INCIDENT MANAGEMENT REPORT (DICT Region III template, Google Doc "Incident Report_Template").
 * Same layout for the DICT ticket-opening report and the provider's closure report; only the table
 * content and the signatory blocks differ. Pure function: data in, PDF bytes out (tested).
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

export type ReportPhoto = { bytes: Uint8Array; type: "jpg" | "png"; caption: string };
export type Signatory = { label: string; name: string; lines: string[] };

export type IncidentReportInput = {
  ticketNo: string;
  project: string;
  serviceProvider: string;
  siteLocation: string;
  date: string;
  rows: { dateTime: string; nature: string; action: string; status: string };
  photos: ReportPhoto[];
  signatories: Signatory[];
  logoPng?: Uint8Array | null;
};

const A4 = { w: 595.28, h: 841.89 };
const M = 50; // page margin
const NAVY = rgb(0, 0.2, 0.4);
const INK = rgb(0.06, 0.12, 0.21);
const GRID = rgb(0.55, 0.6, 0.66);

/** Standard PDF fonts only know Western characters; replace the rest so nothing crashes. */
function clean(font: PDFFont, s: string): string {
  const mapped = s
    .replace(/[→⇒]/g, "->")
    .replace(/[–—]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\t/g, " ");
  let out = "";
  for (const ch of mapped) {
    try {
      font.encodeText(ch);
      out += ch;
    } catch {
      out += "?";
    }
  }
  return out;
}

function wrap(font: PDFFont, text: string, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const para of clean(font, text).split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      const tryLine = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(tryLine, size) <= width) {
        line = tryLine;
      } else {
        if (line) lines.push(line);
        // very long single word: hard-split
        let w = word;
        while (font.widthOfTextAtSize(w, size) > width && w.length > 1) {
          let cut = w.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(w.slice(0, cut), size) > width) cut--;
          lines.push(w.slice(0, cut));
          w = w.slice(cut);
        }
        line = w;
      }
    }
    lines.push(line);
  }
  return lines;
}

export async function buildIncidentReportPdf(input: IncidentReportInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Incident Management Report ${input.ticketNo}`);
  doc.setAuthor("DICT Region III - Free Public Internet Access Program");
  doc.setCreator("DICT Region 3 - NOC Monitoring Ticketing");
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  let page: PDFPage = doc.addPage([A4.w, A4.h]);
  let y = A4.h - M;
  const contentW = A4.w - 2 * M;

  const newPage = () => {
    page = doc.addPage([A4.w, A4.h]);
    y = A4.h - M;
  };
  const ensure = (h: number) => {
    if (y - h < M + 20) newPage();
  };
  const text = (s: string, x: number, yy: number, size: number, font: PDFFont, color = INK) =>
    page.drawText(clean(font, s), { x, y: yy, size, font, color });
  const centered = (s: string, size: number, font: PDFFont, color = INK) => {
    const t = clean(font, s);
    page.drawText(t, { x: (A4.w - font.widthOfTextAtSize(t, size)) / 2, y, size, font, color });
  };

  // ---- Letterhead ----
  if (input.logoPng) {
    try {
      const logo = await doc.embedPng(input.logoPng);
      const h = 52;
      const w = (logo.width / logo.height) * h;
      page.drawImage(logo, { x: M, y: y - h + 6, width: w, height: h });
    } catch {
      /* logo is optional */
    }
  }
  centered("Republic of the Philippines", 9, regular);
  y -= 12;
  centered("DEPARTMENT OF INFORMATION AND COMMUNICATIONS TECHNOLOGY", 10.5, bold, NAVY);
  y -= 13;
  centered("Regional Office III - Free Public Internet Access Program", 9, regular);
  y -= 22;
  page.drawLine({ start: { x: M, y }, end: { x: A4.w - M, y }, thickness: 1, color: NAVY });
  y -= 28;

  // ---- Title ----
  centered("INCIDENT MANAGEMENT REPORT", 15, bold, NAVY);
  y -= 15;
  centered(`Ticket ${input.ticketNo}`, 9.5, regular, GRID);
  y -= 20;

  // ---- Info table (PROJECT / SERVICE PROVIDER / SITE LOCATION / DATE) ----
  const infoRows: [string, string][] = [
    ["PROJECT:", input.project],
    ["SERVICE PROVIDER:", input.serviceProvider],
    ["SITE LOCATION:", input.siteLocation],
    ["DATE:", input.date],
  ];
  const labelW = 130;
  for (const [label, value] of infoRows) {
    const lines = wrap(regular, value || "-", 10, contentW - labelW - 12);
    const h = Math.max(1, lines.length) * 13 + 10;
    ensure(h);
    page.drawRectangle({ x: M, y: y - h, width: contentW, height: h, borderColor: GRID, borderWidth: 0.7 });
    page.drawLine({ start: { x: M + labelW, y }, end: { x: M + labelW, y: y - h }, thickness: 0.7, color: GRID });
    text(label, M + 6, y - 16, 10, bold);
    lines.forEach((l, i) => text(l, M + labelW + 6, y - 16 - i * 13, 10, regular));
    y -= h;
  }
  y -= 22;

  // ---- Section 1 ----
  ensure(40);
  for (const l of wrap(bold, "1.  Service Report as Network Monitoring by DICT Region III and Verified by Network Provider:", 10.5, contentW)) {
    text(l, M, y, 10.5, bold);
    y -= 14;
  }
  y -= 8;

  const cols = [40, 150, contentW - 190];
  const xs = [M, M + cols[0], M + cols[0] + cols[1]];
  const drawRow = (cells: string[], header = false) => {
    const fonts = header ? [bold, bold, bold] : [bold, regular, regular];
    const wrapped = cells.map((c, i) => wrap(fonts[i], c || "-", 9.5, cols[i] - 10));
    const h = Math.max(...wrapped.map((w) => w.length)) * 12.5 + 10;
    ensure(h);
    if (header) page.drawRectangle({ x: M, y: y - h, width: contentW, height: h, color: rgb(0.93, 0.95, 0.97) });
    page.drawRectangle({ x: M, y: y - h, width: contentW, height: h, borderColor: GRID, borderWidth: 0.7 });
    for (let i = 1; i < 3; i++) page.drawLine({ start: { x: xs[i], y }, end: { x: xs[i], y: y - h }, thickness: 0.7, color: GRID });
    wrapped.forEach((lines, i) =>
      lines.forEach((l, j) => {
        const w = fonts[i].widthOfTextAtSize(l, 9.5);
        const x = header || i === 0 ? xs[i] + (cols[i] - w) / 2 : xs[i] + 5;
        text(l, x, y - 15 - j * 12.5, 9.5, fonts[i]);
      }),
    );
    y -= h;
  };
  drawRow(["NO.", "Description", "Accomplishment/Remark"], true);
  drawRow(["1.", "Date and time of incident", input.rows.dateTime]);
  drawRow(["2.", "Nature of incident", input.rows.nature]);
  drawRow(["3.", "Action taken to resolve", input.rows.action]);
  drawRow(["4.", "Status after resolution", input.rows.status]);
  drawRow(["5.", "Photo", input.photos.length ? `${input.photos.length} photo(s) attached below.` : "No photo attached."]);
  y -= 30;

  // ---- Signatory blocks ----
  const blockW = (contentW - 30) / 2;
  ensure(90);
  input.signatories.slice(0, 2).forEach((s, i) => {
    const x = M + i * (blockW + 30);
    let yy = y;
    text(s.label, x, yy, 10, regular);
    yy -= 36;
    page.drawLine({ start: { x, y: yy + 12 }, end: { x: x + blockW - 20, y: yy + 12 }, thickness: 0.6, color: INK });
    text(s.name || " ", x, yy, 10.5, bold);
    s.lines.forEach((l, j) => text(l, x, yy - 13 * (j + 1), 9.5, regular));
  });
  y -= 36 + 13 * Math.max(...input.signatories.map((s) => s.lines.length), 1) + 26;

  // ---- Photos (2 per row) ----
  if (input.photos.length) {
    ensure(40);
    text("Photos", M, y, 11, bold, NAVY);
    y -= 16;
    const cellW = (contentW - 16) / 2;
    const maxH = 210;
    for (let i = 0; i < input.photos.length; i += 2) {
      const pair = input.photos.slice(i, i + 2);
      const imgs = await Promise.all(
        pair.map(async (p) => {
          try {
            return p.type === "png" ? await doc.embedPng(p.bytes) : await doc.embedJpg(p.bytes);
          } catch {
            return null;
          }
        }),
      );
      const sizes = imgs.map((im) => {
        if (!im) return { w: cellW, h: 40 };
        const s = Math.min(cellW / im.width, maxH / im.height);
        return { w: im.width * s, h: im.height * s };
      });
      const rowH = Math.max(...sizes.map((s) => s.h)) + 22;
      ensure(rowH);
      pair.forEach((p, j) => {
        const x = M + j * (cellW + 16);
        const im = imgs[j];
        const { w, h } = sizes[j];
        if (im) page.drawImage(im, { x: x + (cellW - w) / 2, y: y - h, width: w, height: h });
        else text("(photo could not be read)", x, y - 20, 9, regular, GRID);
        wrap(regular, p.caption, 8.5, cellW).slice(0, 1).forEach((l) => text(l, x, y - h - 12, 8.5, regular, GRID));
      });
      y -= rowH;
    }
  }

  // ---- Footer on every page ----
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const f = clean(regular, `Generated by the DICT Region 3 - NOC Monitoring Ticketing System - ${input.ticketNo} - page ${i + 1} of ${pages.length}`);
    p.drawText(f, { x: M, y: 28, size: 7.5, font: regular, color: GRID });
  });

  return doc.save();
}
