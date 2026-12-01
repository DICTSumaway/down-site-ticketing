// One-time tool: turns DICT's "MONTHLY SERVICE AND DOWNTIME REPORT ONLY.docx" into the app's
// fill-in template (src/lib/reports/templates/service-downtime-report.docx) by adding {placeholders}.
// Usage: node scripts/make-service-report-template.mjs docs/templates/monthly-service-downtime-report-ORIGINAL.docx
// The paragraph numbers below match that original file (Dec 2026). Re-check them if the template changes.
import fs from "node:fs";
import PizZip from "pizzip";

const src = process.argv[2];
if (!src) throw new Error("Give the path of the original template .docx");
const OUT = "src/lib/reports/templates/service-downtime-report.docx";

const zip = new PizZip(fs.readFileSync(src));
let xml = zip.file("word/document.xml").asText();
const bodyAt = xml.indexOf("<w:body>");

// Paragraphs (top-level search is enough: this template has no nested tables).
const paras = [];
for (const m of xml.slice(bodyAt).matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
  paras.push({ start: bodyAt + m.index, end: bodyAt + m.index + m[0].length, xml: m[0] });
}
const textOf = (p) => (p.xml.match(/<w:t[^>]*>[^<]*<\/w:t>/g) ?? []).map((s) => s.replace(/<[^>]+>/g, "")).join("");
const expect = (i, t) => {
  if (textOf(paras[i]).trim() !== t) throw new Error(`Paragraph ${i} is "${textOf(paras[i])}", expected "${t}": template changed?`);
};
// sanity checks on the anchors used below
[[3, "MONTHLY SERVICE REPORT"], [6, "PROJECT :"], [12, "PERIOD"], [17, "ACCEPTANCE DATE:"], [18, "NETWORK AVAILABILITY: 100%"],
 [25, "Site Name (Location Name)"], [28, "2"], [32, "3"], [36, "AVERAGE"], [54, "MONTHLY DOWNTIME REPORT"], [63, "DATE"],
 [76, "Site Name - AP1 Location"], [81, "Site Name - AP2 Location"], [86, "Site Name - AP3 Location"], [91, "Total Site Downtime:"],
 [92, "947"], [95, "98.90%"], [98, "0"], [107, "Remark/Justification on exemption on rebates:"], [139, "Prepared by:"],
 [147, "Provincial Engineer"]].forEach(([i, t]) => expect(i, t));

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
/** rPr for new text in a paragraph: the first run's if it names a font, else the paragraph mark's (template font). */
function runProps(p, { bold } = {}) {
  const first = p.xml.match(/<w:r[ >](?:(?!<\/w:r>)[\s\S])*?(<w:rPr>(?:(?!<\/w:r>)[\s\S])*?<\/w:rPr>)/)?.[1] ?? "";
  const mark = p.xml.match(/<w:pPr>[\s\S]*?(<w:rPr>[\s\S]*?<\/w:rPr>)[\s\S]*?<\/w:pPr>/)?.[1] ?? "";
  let rpr = first.includes("<w:rFonts") ? first : mark.includes("<w:rFonts") ? mark : first || mark;
  rpr = rpr.replace(/<w:b(Cs)? w:val="[^"]*"\/>|<w:b(Cs)?\/>/g, "");
  // Word wants <w:b> right after rStyle/rFonts inside rPr (schema order).
  if (bold) {
    const b = '<w:b w:val="1"/><w:bCs w:val="1"/>';
    if (!rpr) rpr = `<w:rPr>${b}</w:rPr>`;
    else if (/<w:rFonts[^>]*\/>/.test(rpr)) rpr = rpr.replace(/(<w:rFonts[^>]*\/>)/, `$1${b}`);
    else rpr = rpr.replace(/(<w:rPr>(?:<w:rStyle[^>]*\/>)?)/, `$1${b}`);
  }
  return rpr;
}
const run = (rpr, text) => `<w:r>${rpr}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;

const edits = []; // {start, end, text}
/** Replace the whole text of paragraph i (keeps its first run's look). */
function setText(i, text, opts) {
  const p = paras[i];
  const rpr = runProps(p, opts);
  const noRuns = p.xml.replace(/<w:r[ >][\s\S]*?<\/w:r>/g, "");
  const out = noRuns.replace(/<\/w:p>$/, run(rpr, text) + "</w:p>");
  edits.push({ start: p.start, end: p.end, text: out });
}
function appendText(i, text) {
  const p = paras[i];
  edits.push({ start: p.start, end: p.end, text: p.xml.replace(/<\/w:p>$/, run(runProps(p), text) + "</w:p>") });
}
function replaceIn(i, from, to) {
  const p = paras[i];
  if (!p.xml.includes(from)) throw new Error(`"${from}" not in paragraph ${i}`);
  edits.push({ start: p.start, end: p.end, text: p.xml.replace(from, to) });
}
function rowOf(i) {
  const s = Math.max(xml.lastIndexOf("<w:tr ", paras[i].start), xml.lastIndexOf("<w:tr>", paras[i].start));
  const e = xml.indexOf("</w:tr>", paras[i].start) + "</w:tr>".length;
  return { s, e };
}
function removeRowOf(i, replacement = "") {
  const { s, e } = rowOf(i);
  edits.push({ start: s, end: e, text: replacement });
}
/** Number of grid columns of the table that holds paragraph i. */
function gridCols(i) {
  const t = xml.lastIndexOf("<w:tblGrid>", paras[i].start);
  return (xml.slice(t, xml.indexOf("</w:tblGrid>", t)).match(/<w:gridCol /g) ?? []).length;
}

// Repeat everything per site.
setText(0, "{#sites}");
// Page 1: Monthly Service Report
setText(7, "{project}");
setText(9, "{provider}");
setText(11, "{location}");
setText(13, "{period}");
appendText(17, "{acceptance}");
replaceIn(18, ">NETWORK AVAILABILITY: 100%<", ">NETWORK AVAILABILITY: {availability}<");
setText(25, "{siteName}");
setText(26, "{siteCode}");
setText(27, "{availability}");
removeRowOf(28);
removeRowOf(32);
setText(37, "{availability}", { bold: true });
// Page 2: Monthly Downtime Report
setText(58, "{project}");
setText(60, "{provider}");
setText(62, "{location}");
setText(64, "{period}");
setText(76, "{#logs}{siteName}");
setText(77, "{reported}");
setText(78, "{resolved}");
setText(79, "{minutes}");
setText(80, "{remarks}{/logs}");
removeRowOf(81);
removeRowOf(86);
setText(92, "{totalMinutes}");
setText(95, "{availability}");
setText(98, "{extension}");
// Network Logs boxes: uploaded photos go in the first line of each box (raw XML, removed when no photo).
for (const i of [40, 133]) {
  if (textOf(paras[i]).trim() !== "" || xml.lastIndexOf("<w:tc>", paras[i].start) !== xml.lastIndexOf("<w:tc>", paras[i + 1].start)) {
    throw new Error(`paragraph ${i} is not the empty first line of a Network Logs box`);
  }
}
edits.push({ start: paras[40].start, end: paras[40].end, text: "<w:p><w:r><w:t>{@photos1}</w:t></w:r></w:p>" });
edits.push({ start: paras[133].start, end: paras[133].end, text: "<w:p><w:r><w:t>{@photos2}</w:t></w:r></w:p>" });
// The box's other empty lines only when there is no photo (so photos do not push the box onto a new page).
const tagP = (t) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
for (const [first, last, tag] of [[41, 51, "blank1"], [134, 137, "blank2"]]) {
  if (xml.lastIndexOf("<w:tc>", paras[last].start) !== xml.lastIndexOf("<w:tc>", paras[first].start)) throw new Error(`${first}-${last} not in one cell`);
  edits.push({ start: paras[first].start, end: paras[first].start, text: tagP(`{#${tag}}`) });
  edits.push({ start: paras[last].end, end: paras[last].end, text: tagP(`{/${tag}}`) });
}
// Remarks box: the empty rows under the heading become one full-width cell holding the exemptions.
{
  const rpr = runProps(paras[107]).replace(/<w:b(Cs)? w:val="[^"]*"\/>/g, "");
  const side = (n, sz) => `<w:${n} w:color="000000" w:space="0" w:sz="${sz}" w:val="single"/>`;
  const borders = `<w:tcBorders><w:top w:color="000000" w:space="0" w:sz="0" w:val="nil"/>${side("left", 7)}${side("bottom", 8)}${side("right", 7)}</w:tcBorders>`;
  const cell = `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/><w:gridSpan w:val="${gridCols(107)}"/>${borders}</w:tcPr>` +
    `<w:p><w:pPr><w:spacing w:before="60" w:after="60"/><w:ind w:left="100"/></w:pPr>${run(rpr, "{exemptions}")}</w:p></w:tc>`;
  removeRowOf(111, `<w:tr><w:trPr><w:trHeight w:val="1700"/></w:trPr>${cell}</w:tr>`);
  const r111 = rowOf(111);
  for (const i of [116, 121, 126]) if (rowOf(i).s !== r111.s) removeRowOf(i);
}
// Prepared by: the name at the bottom of the "Prepared by:" box, centred, above "Provincial Engineer".
{
  const p = paras[142];
  if (xml.lastIndexOf("<w:tc>", p.start) !== xml.lastIndexOf("<w:tc>", paras[139].start)) throw new Error("paragraph 142 is not in the Prepared by box");
  setText(142, "{preparedBy}", { bold: true });
  const e = edits.at(-1);
  // jc goes late in pPr (schema order): just before the paragraph-mark rPr, or at the end.
  const jc = '<w:jc w:val="center"/>';
  e.text = e.text.replace(/<w:jc [^>]*\/>/, "");
  e.text = /<w:pPr>[\s\S]*?<w:rPr>/.test(e.text)
    ? e.text.replace(/(<w:pPr>[\s\S]*?)(<w:rPr>)/, `$1${jc}$2`)
    : e.text.replace("</w:pPr>", jc + "</w:pPr>");
}
// "I." was an automatic list number, which would count on (II., III.) for the next sites: type it instead.
{
  const p = paras[15];
  const rpr = runProps(p, { bold: true });
  const x = p.xml.replace(/<w:numPr>[\s\S]*?<\/w:numPr>/, "").replace(/(<\/w:pPr>)/, `$1${run(rpr, "I.")}<w:r>${rpr}<w:tab/></w:r>`);
  edits.push({ start: p.start, end: p.end, text: x });
}

// apply, last first
edits.sort((a, b) => b.start - a.start);
for (let k = 1; k < edits.length; k++) if (edits[k].end > edits[k - 1].start) throw new Error("overlapping edits");
for (const e of edits) xml = xml.slice(0, e.start) + e.text + xml.slice(e.end);

// End of the loop: a section break between sites ({@sectionBreak} is raw XML, empty after the last site).
const sect = xml.lastIndexOf("<w:sectPr");
xml = xml.slice(0, sect) + "<w:p><w:r><w:t>{@sectionBreak}</w:t></w:r></w:p><w:p><w:r><w:t>{/sites}</w:t></w:r></w:p>" + xml.slice(sect);
zip.file("word/document.xml", xml);

// Footers: "Page N of 4" (typed) → "Page N of <pages of this site's report>".
for (const f of ["word/footer1.xml", "word/footer2.xml"]) {
  let fx = zip.file(f).asText();
  const at = fx.indexOf("> of 4</w:t>");
  if (at < 0) throw new Error(`"of 4" not found in ${f}`);
  const rs = Math.max(fx.lastIndexOf("<w:r ", at), fx.lastIndexOf("<w:r>", at));
  const re = fx.indexOf("</w:r>", at) + "</w:r>".length;
  const runXml = fx.slice(rs, re);
  const rpr = runXml.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? "";
  const fld = (k) => `<w:r>${rpr}<w:fldChar w:fldCharType="${k}"/></w:r>`;
  fx = fx.slice(0, rs) + `<w:r>${rpr}<w:t xml:space="preserve"> of </w:t></w:r>` + fld("begin") + `<w:r>${rpr}<w:instrText xml:space="preserve"> SECTIONPAGES </w:instrText></w:r>` + fld("separate") + `<w:r>${rpr}<w:t>3</w:t></w:r>` + fld("end") + fx.slice(re);
  zip.file(f, fx);
}

fs.mkdirSync("src/lib/reports/templates", { recursive: true });
fs.writeFileSync(OUT, zip.generate({ type: "nodebuffer", compression: "DEFLATE" }));
console.log("wrote", OUT);
