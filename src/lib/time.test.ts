import { describe, expect, it } from "vitest";
import { formatDuration, formatManila, manilaInputToUtcIso, minutesBetween, toManilaInputValue } from "./time";

describe("Manila time conversion", () => {
  it("treats typed times as Manila (UTC+8) and stores UTC", () => {
    expect(manilaInputToUtcIso("2026-11-30T08:00")).toBe("2026-11-30T00:00:00.000Z");
    expect(manilaInputToUtcIso("2026-12-01T03:30")).toBe("2026-11-30T19:30:00.000Z");
  });

  it("rejects empty or malformed input", () => {
    expect(manilaInputToUtcIso("")).toBeNull();
    expect(manilaInputToUtcIso("30/11/2026 08:00")).toBeNull();
    expect(manilaInputToUtcIso("2026-13-40T99:99")).toBeNull();
  });

  it("round-trips UTC -> Manila input value", () => {
    expect(toManilaInputValue("2026-11-30T00:00:00Z")).toBe("2026-11-30T08:00");
  });

  it("displays UTC instants in Manila time", () => {
    expect(formatManila("2026-11-30T00:00:00Z")).toContain("08:00");
    expect(formatManila(null)).toBe("—");
  });
});

describe("durations", () => {
  it("counts whole minutes and never goes negative", () => {
    expect(minutesBetween("2026-11-30T00:00:00Z", "2026-11-30T01:30:59Z")).toBe(90);
    expect(minutesBetween("2026-11-30T01:00:00Z", "2026-11-30T00:00:00Z")).toBe(0);
  });

  it("formats durations", () => {
    expect(formatDuration(7)).toBe("7m");
    expect(formatDuration(95)).toBe("1h 35m");
    expect(formatDuration(32 * 60)).toBe("1d 8h 00m");
  });
});
