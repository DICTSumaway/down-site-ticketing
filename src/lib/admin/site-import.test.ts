import Papa from "papaparse";
import { describe, expect, it } from "vitest";
import { guessMapping, makeShortCode, missingRequired, normalizeProgram, normalizeProvince, parseActive, prepareRows } from "./site-import";

const CSV = `Site ID,Site Name,PROVINCE,Municipality/City,Brgy,Category,Service Provider,Contract,Program,Status
R3-AUR-001,Baler Central School,AURORA,Baler,Poblacion,Public School,We Are IT Philippines Inc,PICS GIDA LEOSAT,PICS,Active
R3-AUR-001,Baler Central School,Aurora,Baler,Poblacion,Public School,We Are IT Philippines Inc,PICS GIDA LEOSAT,PICS,Active
r3-bul-002,  Malolos   Municipal Hall ,bulacan,Malolos City,,LGU,Revlv Solutions Inc.,PIALEOS PS,,Expired
,Missing Code,Tarlac,Tarlac City,,,X Corp,,,
R3-ZAM-003,Iba Capitol,Zambales,Iba,,,,,,

R3-XXX-004,Somewhere,Metro Manila,Quezon City,,,Data Lake Inc.,PIALEOS RPS,,`;

function parse(csv: string) {
  const r = Papa.parse<Record<string, string>>(csv.trim(), { header: true, skipEmptyLines: false });
  return { headers: r.meta.fields ?? [], records: r.data };
}

describe("column guessing", () => {
  it("recognises common masterlist headers", () => {
    const { headers } = parse(CSV);
    expect(guessMapping(headers)).toEqual({
      site_code: "Site ID",
      site_name: "Site Name",
      province: "PROVINCE",
      municipality: "Municipality/City",
      barangay: "Brgy",
      site_type: "Category",
      provider: "Service Provider",
      contract: "Contract",
      program: "Program",
      active: "Status",
    });
    expect(missingRequired(guessMapping(headers))).toEqual([]);
  });

  it("reports required columns it could not find", () => {
    expect(missingRequired(guessMapping(["Name", "Province"]))).toEqual(["Site code", "Municipality / city", "Provider (name or code)"]);
  });
});

describe("preparing rows", () => {
  const { headers, records } = parse(CSV);
  const p = prepareRows(records, guessMapping(headers));

  it("keeps one row per site code (one row per AP is merged) and cleans text", () => {
    expect(p.rows.map((r) => r.site_code)).toEqual(["R3-AUR-001", "R3-BUL-002"]);
    expect(p.merged).toBe(1);
    const mal = p.rows[1];
    expect([mal.site_name, mal.province, mal.barangay, mal.active, mal.program]).toEqual([
      "Malolos Municipal Hall",
      "Bulacan",
      null,
      false,
      "PIALEOS",
    ]);
    expect(p.rows[0].province).toBe("Aurora");
  });

  it("lists rows with missing required values by CSV line number, skips blank lines", () => {
    expect(p.errors).toEqual([
      { line: 5, message: "Missing site code." },
      { line: 6, message: "Missing provider." },
      { line: 8, message: "\"Metro Manila\" is not a Region III province. Check that the Province column is the right one." },
    ]);
  });

  it("refuses provinces outside Region III (catches a wrong column choice)", () => {
    expect(p.warnings[0]).toContain("Metro Manila");
  });

  it("flags a repeated code with a different name or provider", () => {
    const q = prepareRows(
      [
        { c: "A1", n: "One", p: "P", m: "M", pr: "Tarlac" },
        { c: "A1", n: "Two", p: "P", m: "M", pr: "Tarlac" },
      ],
      { site_code: "c", site_name: "n", provider: "p", municipality: "m", province: "pr" },
    );
    expect(q.errors[0].message).toMatch(/repeats line 2/);
  });
});

describe("helpers", () => {
  it("program, province, active", () => {
    expect(normalizeProgram("PICS Public Places")).toBe("PICS");
    expect(normalizeProgram("Supply & Delivery")).toBe("other");
    expect(normalizeProgram("S&D SUCS")).toBe("SUCs");
    expect(normalizeProvince(" nueva  ecija ")).toBe("Nueva Ecija");
    expect(parseActive("")).toBe(true);
    expect(parseActive("Pulled Out")).toBe(false);
  });

  it("provider short codes are unique", () => {
    const taken = new Set(["WAIP"]);
    expect(makeShortCode("Revlv Solutions Inc.", taken)).toBe("REVL"); // one word left → first 4 letters
    expect(makeShortCode("We Are IT Philippines Inc", taken)).toBe("WAIP2");
    expect(makeShortCode("Converge ICT", new Set())).toBe("CI");
  });
});
