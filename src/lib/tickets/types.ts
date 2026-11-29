import type { IssueCategory, TicketStatus } from "./rules";

export type Provider = { id: string; name: string; short_code: string };
export type Contract = { id: string; name: string; program: string; restoration_sla_hours: number };

export type Site = {
  id: string;
  site_code: string;
  site_name: string;
  province: string;
  municipality: string;
  barangay: string | null;
  site_type: string | null;
  provider: Provider | null;
  contract: Contract | null;
};

export type Ticket = {
  id: string;
  ticket_no: string;
  status: TicketStatus;
  issue_category: IssueCategory;
  description: string | null;
  down_since: string;
  opened_at: string;
  acknowledged_at: string | null;
  current_level: number;
  sla_breached: boolean;
  closed_at: string | null;
  cancelled_reason: string | null;
  site: Site;
  provider: Provider;
  contract: Contract | null;
};

export type TicketEvent = {
  id: number;
  event_type: string;
  from_status: TicketStatus | null;
  to_status: TicketStatus | null;
  remarks: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
};
