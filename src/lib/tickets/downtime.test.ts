import { describe, expect, it } from "vitest";
import { allowanceColor, computeDowntime, coveredMinutes } from "./downtime";

// Manila is UTC+8, so "Mon 08:00 Manila" = Mon 00:00 UTC. Mon = 2026-11-23.
const MON_0800 = "2026-11-23T08:00:00+08:00";
const MON_1400 = "2026-11-23T14:00:00+08:00";
const TUE_1000 = "2026-11-24T10:00:00+08:00";
const TUE_1600 = "2026-11-24T16:00:00+08:00";
const WED_0900 = "2026-11-25T09:00:00+08:00";

describe("SPEC.md Section 3: downtime rule", () => {
  it("the 32-hour example: closed Mon 14:00, rejected, restored Tue 16:00 and approved = 32 hours", () => {
    // Down Mon 08:00 → provider closes Mon 14:00 → DICT rejects Tue 10:00 (still down)
    // → provider restores Tue 16:00 → DICT approves (say Wed 09:00).
    const d = computeDowntime({
      downSince: MON_0800,
      closures: [
        { restored_at: MON_1400, status: "rejected" },
        { restored_at: TUE_1600, status: "approved" },
      ],
      now: WED_0900,
    });
    expect(d.grossMinutes).toBe(32 * 60);
    expect(d.netMinutes).toBe(32 * 60);
    expect(d.final).toBe(true);
  });

  it("DICT review time is not counted: approval time does not matter", () => {
    const early = computeDowntime({ downSince: MON_0800, closures: [{ restored_at: TUE_1600, status: "approved" }], now: TUE_1600 });
    const late = computeDowntime({ downSince: MON_0800, closures: [{ restored_at: TUE_1600, status: "approved" }], now: "2026-12-31T00:00:00Z" });
    expect(early.grossMinutes).toBe(late.grossMinutes);
  });

  it("a rejected closure is void: the clock is treated as if it never stopped", () => {
    const d = computeDowntime({ downSince: MON_0800, closures: [{ restored_at: MON_1400, status: "rejected" }], now: TUE_1000 });
    expect(d.grossMinutes).toBe(26 * 60); // Mon 08:00 → Tue 10:00, not 6 h
    expect(d.final).toBe(false);
  });

  it("a pending closure does not stop the clock yet", () => {
    const d = computeDowntime({ downSince: MON_0800, closures: [{ restored_at: MON_1400, status: "pending" }], now: TUE_1000 });
    expect(d.grossMinutes).toBe(26 * 60);
    expect(d.final).toBe(false);
  });

  it("uses the latest approved restored_at if more than one was approved", () => {
    const d = computeDowntime({
      downSince: MON_0800,
      closures: [
        { restored_at: MON_1400, status: "approved" },
        { restored_at: TUE_1600, status: "approved" },
      ],
      now: WED_0900,
    });
    expect(d.grossMinutes).toBe(32 * 60);
  });

  it("counts whole minutes only", () => {
    const d = computeDowntime({ downSince: "2026-11-23T00:00:00Z", closures: [], now: "2026-11-23T00:01:59Z" });
    expect(d.grossMinutes).toBe(1);
  });
});

describe("SPEC.md Section 3A: exclusions", () => {
  const closures = [{ restored_at: TUE_1600, status: "approved" as const }];

  it("an approved exclusion reduces downtime by exactly its minutes", () => {
    const d = computeDowntime({
      downSince: MON_0800,
      closures,
      exclusions: [{ excluded_from: "2026-11-23T18:00:00+08:00", excluded_to: "2026-11-23T23:00:00+08:00", status: "approved" }],
      now: WED_0900,
    });
    expect(d.grossMinutes).toBe(1920);
    expect(d.excludedMinutes).toBe(300);
    expect(d.netMinutes).toBe(1620);
  });

  it("pending and rejected exclusions do not count", () => {
    const d = computeDowntime({
      downSince: MON_0800,
      closures,
      exclusions: [
        { excluded_from: "2026-11-23T18:00:00+08:00", excluded_to: "2026-11-23T23:00:00+08:00", status: "rejected" },
        { excluded_from: "2026-11-24T01:00:00+08:00", excluded_to: "2026-11-24T02:00:00+08:00", status: "pending" },
      ],
      now: WED_0900,
    });
    expect(d.excludedMinutes).toBe(0);
    expect(d.netMinutes).toBe(1920);
  });

  it("exclusions are clipped to the downtime window and overlaps count once", () => {
    const d = computeDowntime({
      downSince: MON_0800,
      closures,
      exclusions: [
        // starts 1 h before down_since → only 2 h count
        { excluded_from: "2026-11-23T07:00:00+08:00", excluded_to: "2026-11-23T10:00:00+08:00", status: "approved" },
        // overlaps the first by 1 h → adds only 1 more hour
        { excluded_from: "2026-11-23T09:00:00+08:00", excluded_to: "2026-11-23T11:00:00+08:00", status: "approved" },
        // ends 2 h after restoration → only 1 h counts
        { excluded_from: "2026-11-24T15:00:00+08:00", excluded_to: "2026-11-24T18:00:00+08:00", status: "approved" },
      ],
      now: WED_0900,
    });
    expect(d.excludedMinutes).toBe(4 * 60);
  });

  it("coveredMinutes merges touching intervals", () => {
    const h = 3_600_000;
    expect(coveredMinutes([[0, h], [h, 2 * h]], 0, 10 * h)).toBe(120);
  });
});

describe("Section 3A colour", () => {
  it("green below 75% of 2,160 min, amber up to 2,160, red above", () => {
    expect(allowanceColor(1619)).toBe("green");
    expect(allowanceColor(1620)).toBe("amber");
    expect(allowanceColor(2160)).toBe("amber");
    expect(allowanceColor(2161)).toBe("red");
  });
});
