/**
 * Word (.docx) file: for every site, a Monthly Service Report page and a Monthly Downtime Report page,
 * laid out like the DICT Region III template. No database here: the input is ready-made data.
 */
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  ImageRun,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
  type FileChild,
} from "docx";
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
  logoPng: Uint8Array | null;
  /** Formats an ISO time in Manila time. */
  formatTime: (iso: string) => string;
};

const FONT = "Arial";
const pct = (n: number) => `${n.toFixed(2)}%`;
const border = { style: BorderStyle.SINGLE, size: 4, color: "000000" };
const borders = { top: border, bottom: border, left: border, right: border };
const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const noBorders = { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none };

function text(s: string, opts: { bold?: boolean; size?: number; italics?: boolean } = {}) {
  return new TextRun({ text: s, font: FONT, size: opts.size ?? 20, bold: opts.bold, italics: opts.italics });
}

function para(s: string | TextRun[], opts: { bold?: boolean; align?: (typeof AlignmentType)[keyof typeof AlignmentType]; after?: number; size?: number } = {}) {
  return new Paragraph({
    alignment: opts.align,
    spacing: { after: opts.after ?? 80 },
    children: typeof s === "string" ? [text(s, { bold: opts.bold, size: opts.size })] : s,
  });
}

function cell(s: string, opts: { bold?: boolean; width?: number; align?: (typeof AlignmentType)[keyof typeof AlignmentType]; span?: number; rowSpan?: number; shade?: boolean } = {}) {
  return new TableCell({
    borders,
    columnSpan: opts.span,
    rowSpan: opts.rowSpan,
    verticalAlign: VerticalAlign.CENTER,
    width: opts.width ? { size: opts.width, type: WidthType.PERCENTAGE } : undefined,
    shading: opts.shade ? { fill: "E7EEF7" } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: s.split("\n").map((line) => para(line, { bold: opts.bold, align: opts.align, after: 0 })),
  });
}

/** PROJECT / SERVICE PROVIDER / SITE LOCATION / PERIOD block (no borders, like the template). */
function infoBlock(site: ServiceDocSite, periodTitle: string, period: string) {
  const row = (k: string, v: string) =>
    new TableRow({
      children: [
        new TableCell({ borders: noBorders, width: { size: 28, type: WidthType.PERCENTAGE }, children: [para(k, { bold: true, after: 40 })] }),
        new TableCell({ borders: noBorders, width: { size: 72, type: WidthType.PERCENTAGE }, children: [para(v, { after: 40 })] }),
      ],
    });
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: noBorders,
    rows: [
      row("PROJECT:", site.project),
      row("SERVICE PROVIDER:", site.provider),
      row("SITE LOCATION:", site.location),
      row(`${periodTitle}:`, period),
    ],
  });
}

function blankBox(label: string, lines: number): FileChild[] {
  return [
    para(label, { bold: true, after: 60 }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [new TableRow({ children: [new TableCell({ borders, children: Array.from({ length: lines }, () => para("", { after: 0 })) })] })],
    }),
  ];
}

function servicePage(site: ServiceDocSite, input: ServiceDocInput): FileChild[] {
  return [
    para("MONTHLY SERVICE REPORT", { bold: true, align: AlignmentType.CENTER, size: 28, after: 240 }),
    infoBlock(site, "PERIOD", input.periodLabel),
    para("", { after: 120 }),
    para("1. Service Report on Network Monitoring by DICT Region III and Verified by Network Provider:", { bold: true, after: 120 }),
    new Paragraph({ bullet: { level: 0 }, spacing: { after: 40 }, children: [text("ACCEPTANCE DATE: ", { bold: true }), text("____________________")] }),
    new Paragraph({ bullet: { level: 0 }, spacing: { after: 160 }, children: [text("NETWORK AVAILABILITY: ", { bold: true }), text(pct(site.availabilityPercent))] }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          tableHeader: true,
          children: [
            cell("NO.", { bold: true, width: 8, align: AlignmentType.CENTER, shade: true }),
            cell("HOTSPOT NAME", { bold: true, width: 46, align: AlignmentType.CENTER, shade: true }),
            cell("HOTSPOT ID", { bold: true, width: 24, align: AlignmentType.CENTER, shade: true }),
            cell("PERCENT AVAILABILITY", { bold: true, width: 22, align: AlignmentType.CENTER, shade: true }),
          ],
        }),
        new TableRow({
          children: [
            cell("1", { align: AlignmentType.CENTER }),
            cell(site.siteName),
            cell(site.siteCode, { align: AlignmentType.CENTER }),
            cell(pct(site.availabilityPercent), { align: AlignmentType.CENTER }),
          ],
        }),
        new TableRow({
          children: [
            cell("AVERAGE", { bold: true, span: 3, align: AlignmentType.RIGHT }),
            cell(pct(site.availabilityPercent), { bold: true, align: AlignmentType.CENTER }),
          ],
        }),
      ],
    }),
    para("", { after: 200 }),
    ...blankBox("Network Logs:", 14),
  ];
}

function downtimePage(site: ServiceDocSite, input: ServiceDocInput): FileChild[] {
  const header = [
    new TableRow({
      tableHeader: true,
      children: [
        cell("SITE NAME", { bold: true, width: 26, rowSpan: 2, align: AlignmentType.CENTER, shade: true }),
        cell("LOGS ON OUTAGES", { bold: true, span: 2, align: AlignmentType.CENTER, shade: true }),
        cell("MINUTES DOWN", { bold: true, width: 12, rowSpan: 2, align: AlignmentType.CENTER, shade: true }),
        cell("REMARKS", { bold: true, width: 26, rowSpan: 2, align: AlignmentType.CENTER, shade: true }),
      ],
    }),
    new TableRow({
      tableHeader: true,
      children: [
        cell("Reported", { bold: true, width: 18, align: AlignmentType.CENTER, shade: true }),
        cell("Resolved", { bold: true, width: 18, align: AlignmentType.CENTER, shade: true }),
      ],
    }),
  ];
  const body =
    site.logs.length === 0
      ? [new TableRow({ children: [cell(site.siteName), cell("—", { align: AlignmentType.CENTER }), cell("—", { align: AlignmentType.CENTER }), cell("0", { align: AlignmentType.CENTER }), cell("No Downtime")] })]
      : site.logs.map(
          (l) =>
            new TableRow({
              children: [
                cell(site.siteName),
                cell(input.formatTime(l.reported), { align: AlignmentType.CENTER }),
                cell(l.resolved ? input.formatTime(l.resolved) : "Still down", { align: AlignmentType.CENTER }),
                cell(l.minutes.toLocaleString(), { align: AlignmentType.CENTER }),
                cell(l.remarks),
              ],
            }),
        );
  const total = (k: string, v: string) =>
    new TableRow({ children: [cell(k, { bold: true, span: 3, align: AlignmentType.RIGHT }), cell(v, { bold: true, align: AlignmentType.CENTER }), cell("")] });

  return [
    para("MONTHLY DOWNTIME REPORT", { bold: true, align: AlignmentType.CENTER, size: 28, after: 240 }),
    infoBlock(site, "DATE", input.periodLabel),
    para("", { after: 120 }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        ...header,
        ...body,
        total("Total Site Downtime (minutes):", site.netMinutes.toLocaleString()),
        total("Network Availability:", pct(site.availabilityPercent)),
        total("Total Service Extension (days):", String(site.extensionDays)),
      ],
    }),
    para("", { after: 160 }),
    para("Remark/Justification on exemption on rebates:", { bold: true, after: 60 }),
    ...(site.exemptions.length === 0
      ? [para("None.", { after: 160 })]
      : site.exemptions.map((e) => new Paragraph({ bullet: { level: 0 }, spacing: { after: 40 }, children: [text(e)] }))),
    para("", { after: 120 }),
    ...blankBox("Network Logs:", 6),
    para("", { after: 240 }),
    para("Prepared by:", { after: 480 }),
    para("________________________________", { after: 0 }),
    para(input.preparedBy, { bold: true, after: 0 }),
    para("Provincial Engineer", { after: 0 }),
    para("DICT REGION - III", { after: 0 }),
  ];
}

export async function buildServiceReportDocx(input: ServiceDocInput): Promise<Buffer> {
  const header = new Header({
    children: input.logoPng
      ? [new Paragraph({ alignment: AlignmentType.LEFT, children: [new ImageRun({ type: "png", data: input.logoPng, transformation: { width: 43, height: 60 } })] })]
      : [],
  });
  const footer = new Footer({
    children: [
      para([text("DICT Region 3, 3/F Marison Square Building, Cagayan Valley Road, Sta. Rita, Guiguinto, Bulacan", { size: 16 })], { after: 0 }),
      para([text("https://www.dict.gov.ph · +63 (044) 792-3743 · region3@dict.gov.ph", { size: 16 })], { after: 0 }),
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        children: [
          text("Monthly downtime and service report | Page ", { size: 16 }),
          new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 16 }),
          text(" of ", { size: 16 }),
          new TextRun({ children: [PageNumber.TOTAL_PAGES], font: FONT, size: 16 }),
        ],
      }),
    ],
  });

  const children: FileChild[] = [];
  input.sites.forEach((site, i) => {
    if (i > 0) children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(...servicePage(site, input));
    children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(...downtimePage(site, input));
  });
  if (input.sites.length === 0) children.push(para("No sites match this selection."));

  const doc = new Document({
    creator: "DICT Region 3 - NOC Monitoring Ticketing",
    title: `Monthly Service and Downtime Report - ${input.periodLabel}`,
    sections: [
      {
        properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1300, bottom: 1200, left: 1100, right: 1100, header: 400, footer: 400 } } },
        headers: { default: header },
        footers: { default: footer },
        children,
      },
    ],
  });
  return Packer.toBuffer(doc);
}
