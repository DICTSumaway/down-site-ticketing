import { describe, expect, it } from "vitest";
import { STATUSES, availableActions, canTransition, isActive, reasonRequired, type TicketStatus } from "./rules";

// Every allowed move in SPEC.md Section 2. Anything not in this list must be refused.
const ALLOWED: [TicketStatus, TicketStatus][] = [
  ["OPEN", "ACKNOWLEDGED"],
  ["ACKNOWLEDGED", "IN_PROGRESS"],
  ["IN_PROGRESS", "PENDING_VERIFICATION"],
  ["PENDING_VERIFICATION", "CLOSED"],
  ["PENDING_VERIFICATION", "IN_PROGRESS"], // rejected
  ["OPEN", "CANCELLED"],
  ["ACKNOWLEDGED", "CANCELLED"],
  ["IN_PROGRESS", "CANCELLED"],
  ["PENDING_VERIFICATION", "CANCELLED"],
];

describe("ticket lifecycle", () => {
  it("allows exactly the moves in the spec, and nothing else", () => {
    for (const from of STATUSES) {
      for (const to of STATUSES) {
        const expected = ALLOWED.some(([f, t]) => f === from && t === to);
        expect(canTransition(from, to), `${from} -> ${to}`).toBe(expected);
      }
    }
  });

  it("can walk a ticket from OPEN to CLOSED, including one rejection", () => {
    const path: TicketStatus[] = [
      "OPEN",
      "ACKNOWLEDGED",
      "IN_PROGRESS",
      "PENDING_VERIFICATION",
      "IN_PROGRESS",
      "PENDING_VERIFICATION",
      "CLOSED",
    ];
    for (let i = 1; i < path.length; i++) {
      expect(canTransition(path[i - 1], path[i]), `${path[i - 1]} -> ${path[i]}`).toBe(true);
    }
  });

  it("does not allow skipping straight to CLOSED", () => {
    expect(canTransition("OPEN", "CLOSED")).toBe(false);
    expect(canTransition("IN_PROGRESS", "CLOSED")).toBe(false);
  });

  it("treats CLOSED and CANCELLED as final", () => {
    expect(availableActions("CLOSED")).toEqual([]);
    expect(availableActions("CANCELLED")).toEqual([]);
    expect(isActive("CLOSED")).toBe(false);
    expect(isActive("CANCELLED")).toBe(false);
    expect(isActive("PENDING_VERIFICATION")).toBe(true);
  });

  it("requires a reason for reject and cancel only", () => {
    expect(reasonRequired("PENDING_VERIFICATION", "IN_PROGRESS")).toBe(true);
    for (const from of ["OPEN", "ACKNOWLEDGED", "IN_PROGRESS", "PENDING_VERIFICATION"] as const) {
      expect(reasonRequired(from, "CANCELLED")).toBe(true);
    }
    expect(reasonRequired("OPEN", "ACKNOWLEDGED")).toBe(false);
    expect(reasonRequired("PENDING_VERIFICATION", "CLOSED")).toBe(false);
  });
});
