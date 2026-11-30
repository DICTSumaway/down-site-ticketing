import { describe, expect, it } from "vitest";
import { onlineSummary, pct } from "./online";

const sites = [
  { id: "a", province: "Bataan", contract: "PIALEOS - PP" },
  { id: "b", province: "Bataan", contract: "PIALEOS - PP" },
  { id: "c", province: "Bataan", contract: "PROWIN" },
  { id: "d", province: "Aurora", contract: "PROWIN" },
];

describe("dashboard online / offline", () => {
  it("a site with an unfinished ticket is offline; the rest are online", () => {
    const s = onlineSummary(sites, ["b"]);
    expect(s.total).toEqual({ label: "All sites", sites: 4, online: 3, offline: 1, onlinePct: 75 });
  });

  it("two tickets on the same site count the site once", () => {
    expect(onlineSummary(sites, ["b", "b"]).total.offline).toBe(1);
  });

  it("per province and per contract, worst online % first", () => {
    const s = onlineSummary(sites, ["b", "c"]);
    expect(s.byProvince.map((r) => [r.label, r.online, r.offline])).toEqual([
      ["Bataan", 1, 2],
      ["Aurora", 1, 0],
    ]);
    expect(s.byContract.map((r) => [r.label, r.onlinePct])).toEqual([
      ["PIALEOS - PP", 50],
      ["PROWIN", 50],
    ]);
  });

  it("no sites = 100% (nothing is down)", () => {
    expect(pct(0, 0)).toBe(100);
    expect(onlineSummary([], []).total.onlinePct).toBe(100);
  });
});
