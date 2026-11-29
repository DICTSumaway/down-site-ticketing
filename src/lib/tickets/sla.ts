import { minutesBetween } from "@/lib/time";

export type SlaColor = "green" | "amber" | "red" | "none";

/**
 * Phase 1 preview of the SLA indicator: time since down_since vs. the contract's
 * restoration_sla_hours. Amber at 75% of the SLA, red when exceeded.
 * (The official downtime rule from SPEC.md Section 3 arrives in Phase 3.)
 */
export function slaColor(downSince: string, end: string, slaHours: number | null | undefined): SlaColor {
  if (!slaHours) return "none";
  const used = minutesBetween(downSince, end) / (slaHours * 60);
  if (used >= 1) return "red";
  if (used >= 0.75) return "amber";
  return "green";
}

export function slaDueAt(downSince: string, slaHours: number | null | undefined): string | null {
  if (!slaHours) return null;
  return new Date(new Date(downSince).getTime() + slaHours * 3600_000).toISOString();
}

export const SLA_DOT: Record<SlaColor, string> = {
  green: "bg-green-500",
  amber: "bg-amber-500",
  red: "bg-red-600",
  none: "bg-slate-300",
};
