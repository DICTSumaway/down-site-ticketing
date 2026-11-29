import { describe, expect, it } from "vitest";
import {
  ROLES,
  STATUSES,
  actionsForRole,
  availableActions,
  canComment,
  canManageUsers,
  canOpenTickets,
  canTransition,
  isActive,
  reasonRequired,
  type Role,
  type TicketStatus,
} from "./rules";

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

describe("role permissions (same rules the database enforces)", () => {
  const keys = (status: TicketStatus, role: Role) => actionsForRole(status, role).map((a) => a.key);

  it("DICT admin and engineer get every allowed button", () => {
    for (const role of ["dict_admin", "dict_engineer"] as const) {
      expect(keys("PENDING_VERIFICATION", role)).toEqual(["approve", "reject", "cancel"]);
      expect(keys("OPEN", role)).toEqual(["acknowledge", "cancel"]);
    }
  });

  it("provider can acknowledge, start work and request closure, but never approve, reject or cancel", () => {
    expect(keys("OPEN", "provider")).toEqual(["acknowledge"]);
    expect(keys("ACKNOWLEDGED", "provider")).toEqual(["start_work"]);
    expect(keys("IN_PROGRESS", "provider")).toEqual(["request_closure"]);
    expect(keys("PENDING_VERIFICATION", "provider")).toEqual([]);
    for (const s of STATUSES) {
      expect(keys(s, "provider")).not.toContain("approve");
      expect(keys(s, "provider")).not.toContain("reject");
      expect(keys(s, "provider")).not.toContain("cancel");
    }
  });

  it("viewer is read-only", () => {
    for (const s of STATUSES) expect(keys(s, "viewer")).toEqual([]);
    expect(canComment("viewer")).toBe(false);
  });

  it("only DICT admin/engineer open tickets; only admin manages users", () => {
    expect(ROLES.filter(canOpenTickets)).toEqual(["dict_admin", "dict_engineer"]);
    expect(ROLES.filter(canManageUsers)).toEqual(["dict_admin"]);
    expect(ROLES.filter(canComment)).toEqual(["dict_admin", "dict_engineer", "provider"]);
  });
});
