/**
 * Downtime rule (SPEC.md Section 3 and 3A). Business rule: covered by downtime.test.ts.
 *
 *  - The clock starts at down_since.
 *  - It stops at restored_at of the APPROVED closure request (latest approved, if ever more than one).
 *  - Rejected closure requests are void: the clock is treated as if it never stopped.
 *  - A pending closure request does NOT stop the clock (it may still be rejected).
 *  - DICT review time is never counted against the provider: once approved, the end is the
 *    provider's restored_at, not the approval time.
 *  - Approved exclusions (power interruption, preventive maintenance, force majeure) are subtracted,
 *    clipped to the downtime window; overlapping exclusions count each minute once.
 *  - Everything is counted in whole minutes.
 */

export type ClosureLike = { restored_at: string; status: "pending" | "approved" | "rejected" };
export type ExclusionLike = { excluded_from: string; excluded_to: string; status: "pending" | "approved" | "rejected" };

export type Downtime = {
  /** Clock end used: approved restored_at, or "now" while not yet approved. */
  end: string;
  /** True once a closure request is approved (the figure is final). */
  final: boolean;
  grossMinutes: number;
  excludedMinutes: number;
  netMinutes: number;
};

const MIN = 60_000;

function ms(v: string | Date): number {
  return new Date(v).getTime();
}

/** End of the downtime clock: latest approved restored_at, else `now`. */
export function downtimeEnd(closures: ClosureLike[], now: string | Date): { end: number; final: boolean } {
  const approved = closures.filter((c) => c.status === "approved").map((c) => ms(c.restored_at));
  if (approved.length > 0) return { end: Math.max(...approved), final: true };
  return { end: ms(now), final: false };
}

/** Total minutes covered by a set of intervals, after clipping to [start, end] and merging overlaps. */
export function coveredMinutes(intervals: [number, number][], start: number, end: number): number {
  const clipped = intervals
    .map(([a, b]) => [Math.max(a, start), Math.min(b, end)] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);

  let total = 0;
  let curStart = -Infinity;
  let curEnd = -Infinity;
  for (const [a, b] of clipped) {
    if (a > curEnd) {
      if (curEnd > curStart) total += curEnd - curStart;
      curStart = a;
      curEnd = b;
    } else if (b > curEnd) {
      curEnd = b;
    }
  }
  if (curEnd > curStart) total += curEnd - curStart;
  return Math.floor(total / MIN);
}

export function computeDowntime(input: {
  downSince: string;
  closures: ClosureLike[];
  exclusions?: ExclusionLike[];
  now: string | Date;
}): Downtime {
  const start = ms(input.downSince);
  const { end, final } = downtimeEnd(input.closures, input.now);
  const grossMinutes = Math.max(0, Math.floor((end - start) / MIN));

  const approvedEx = (input.exclusions ?? [])
    .filter((e) => e.status === "approved")
    .map((e) => [ms(e.excluded_from), ms(e.excluded_to)] as [number, number]);
  const excludedMinutes = Math.min(grossMinutes, coveredMinutes(approvedEx, start, end));

  return {
    end: new Date(end).toISOString(),
    final,
    grossMinutes,
    excludedMinutes,
    netMinutes: grossMinutes - excludedMinutes,
  };
}

/** Section 3A: monthly allowance before any service credit (0% band). */
export const MONTHLY_ALLOWANCE_MINUTES = 2160;

/** Section 3A colour: green below 75% of 2,160 min; amber up to 2,160; red above. */
export function allowanceColor(minutes: number): "green" | "amber" | "red" {
  if (minutes > MONTHLY_ALLOWANCE_MINUTES) return "red";
  if (minutes >= 0.75 * MONTHLY_ALLOWANCE_MINUTES) return "amber";
  return "green";
}
