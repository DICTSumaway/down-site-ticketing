/**
 * Ticket lifecycle rules (SPEC.md Section 2).
 *
 * The database function change_ticket_status() is the real gatekeeper; it refuses any
 * change not listed here. This file mirrors those rules so the screen only shows
 * buttons that will work. Tests: rules.test.ts.
 */

export const STATUSES = [
  "OPEN",
  "ACKNOWLEDGED",
  "IN_PROGRESS",
  "PENDING_VERIFICATION",
  "CLOSED",
  "CANCELLED",
] as const;
export type TicketStatus = (typeof STATUSES)[number];

export const STATUS_LABELS: Record<TicketStatus, string> = {
  OPEN: "Open",
  ACKNOWLEDGED: "Acknowledged",
  IN_PROGRESS: "In progress",
  PENDING_VERIFICATION: "Pending verification",
  CLOSED: "Closed",
  CANCELLED: "Cancelled",
};

export const ISSUE_CATEGORIES = ["no_internet", "equipment", "power", "other"] as const;
export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];

export const ISSUE_CATEGORY_LABELS: Record<IssueCategory, string> = {
  no_internet: "No internet",
  equipment: "Equipment",
  power: "Power",
  other: "Other",
};

export type TicketAction = {
  key: "acknowledge" | "start_work" | "request_closure" | "approve" | "reject" | "cancel";
  label: string;
  to: TicketStatus;
  reasonRequired: boolean;
};

const ACTIONS: Record<TicketAction["key"], TicketAction> = {
  acknowledge: { key: "acknowledge", label: "Acknowledge", to: "ACKNOWLEDGED", reasonRequired: false },
  start_work: { key: "start_work", label: "Start work", to: "IN_PROGRESS", reasonRequired: false },
  request_closure: {
    key: "request_closure",
    label: "Request closure (restored)",
    to: "PENDING_VERIFICATION",
    reasonRequired: false,
  },
  approve: { key: "approve", label: "Approve & close", to: "CLOSED", reasonRequired: false },
  reject: { key: "reject", label: "Reject closure", to: "IN_PROGRESS", reasonRequired: true },
  cancel: { key: "cancel", label: "Cancel ticket", to: "CANCELLED", reasonRequired: true },
};

const ACTIONS_BY_STATUS: Record<TicketStatus, TicketAction["key"][]> = {
  OPEN: ["acknowledge", "cancel"],
  ACKNOWLEDGED: ["start_work", "cancel"],
  IN_PROGRESS: ["request_closure", "cancel"],
  PENDING_VERIFICATION: ["approve", "reject", "cancel"],
  CLOSED: [],
  CANCELLED: [],
};

/** Buttons that are valid for a ticket in this status. */
export function availableActions(status: TicketStatus): TicketAction[] {
  return ACTIONS_BY_STATUS[status].map((k) => ACTIONS[k]);
}

/** True if the lifecycle allows moving from one status to another. */
export function canTransition(from: TicketStatus, to: TicketStatus): boolean {
  return availableActions(from).some((a) => a.to === to);
}

/** True if this move needs a written reason (reject or cancel). */
export function reasonRequired(from: TicketStatus, to: TicketStatus): boolean {
  return availableActions(from).some((a) => a.to === to && a.reasonRequired);
}

// ---------------------------------------------------------------------------
// Roles (SPEC.md Section 1). The database functions enforce the same rules.
// ---------------------------------------------------------------------------
export const ROLES = ["dict_admin", "dict_engineer", "provider", "viewer"] as const;
export type Role = (typeof ROLES)[number];

/**
 * Simple status buttons (change_ticket_status). Since Phase 3 the closure steps have their own forms:
 * request_closure → closure request form (provider); approve / reject → review of that request (DICT).
 */
const STATUS_BUTTONS: TicketAction["key"][] = ["acknowledge", "start_work", "cancel"];

/** Status buttons a provider may use (on their own company's tickets only). */
const PROVIDER_ACTIONS: TicketAction["key"][] = ["acknowledge", "start_work"];

/** Simple status buttons this role may use on a ticket in this status. */
export function actionsForRole(status: TicketStatus, role: Role): TicketAction[] {
  const all = availableActions(status).filter((a) => STATUS_BUTTONS.includes(a.key));
  if (role === "dict_admin" || role === "dict_engineer") return all;
  if (role === "provider") return all.filter((a) => PROVIDER_ACTIONS.includes(a.key));
  return []; // viewer: read-only
}

export function canOpenTickets(role: Role): boolean {
  return role === "dict_admin" || role === "dict_engineer";
}

export function canComment(role: Role): boolean {
  return role !== "viewer";
}

/** SPEC 1 / 2A: only the provider submits closure requests and exclusion requests. */
export function canSubmitClosure(role: Role, status: TicketStatus): boolean {
  return role === "provider" && status === "IN_PROGRESS";
}

export function canRequestExclusion(role: Role, status: TicketStatus): boolean {
  return role === "provider" && isActive(status);
}

/** DICT admin/engineer approve or reject closure requests and exclusions. */
export function canReview(role: Role): boolean {
  return role === "dict_admin" || role === "dict_engineer";
}

export function canManageUsers(role: Role): boolean {
  return role === "dict_admin";
}

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

export function isActive(status: TicketStatus): boolean {
  return status !== "CLOSED" && status !== "CANCELLED";
}

export function isStatus(value: unknown): value is TicketStatus {
  return typeof value === "string" && (STATUSES as readonly string[]).includes(value);
}
