import type { IssueCategory, TicketStatus } from "./rules";

export type Provider = { id: string; name: string; short_code: string };
export type Contract = { id: string; name: string; program: string };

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
  /** restored_at of the APPROVED closure request (null until approved) */
  restored_at: string | null;
  /** down_since → approved restored_at, set on approval (before exclusions) */
  downtime_minutes: number | null;
  closed_at: string | null;
  cancelled_reason: string | null;
  provider_id: string;
  site: Site;
  provider: Provider;
  contract: Contract | null;
  /** null if none assigned, or if the viewer may not see DICT profiles (provider users). */
  assigned: Engineer | null;
};

export type Engineer = { id: string; full_name: string };

export type TicketEvent = {
  id: number;
  event_type: string;
  from_status: TicketStatus | null;
  to_status: TicketStatus | null;
  remarks: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
};

export type ReviewStatus = "pending" | "approved" | "rejected";

export type AttachmentKind = "site_photo" | "beneficiary_confirmation" | "incident_report" | "exclusion_proof" | "other" | "outage_photo";

export type Attachment = {
  id: string;
  closure_request_id: string | null;
  exclusion_id: string | null;
  kind: AttachmentKind;
  file_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number | null;
  created_at: string;
  /** Temporary (1 hour) link to view/download the file; null if it could not be made. */
  url: string | null;
};

export type ClosureRequest = {
  id: string;
  ticket_id: string;
  submitted_at: string;
  restored_at: string;
  problem_found: string;
  cause_of_outage: string;
  action_taken: string;
  beneficiary_name: string;
  beneficiary_position: string;
  beneficiary_contact_no: string;
  beneficiary_confirmed_at: string;
  status: ReviewStatus;
  reviewed_at: string | null;
  rejection_reason: string | null;
  submitter: { full_name: string } | null;
  reviewer: { full_name: string } | null;
};

export type ExclusionType = "power_interruption" | "preventive_maintenance" | "force_majeure";

export type Exclusion = {
  id: string;
  ticket_id: string;
  exclusion_type: ExclusionType;
  excluded_from: string;
  excluded_to: string;
  remarks: string;
  status: ReviewStatus;
  submitted_at: string;
  reviewed_at: string | null;
  rejection_reason: string | null;
  submitter: { full_name: string } | null;
  reviewer: { full_name: string } | null;
};

export const EXCLUSION_TYPE_LABELS: Record<ExclusionType, string> = {
  power_interruption: "Power interruption",
  preventive_maintenance: "Preventive maintenance",
  force_majeure: "Force majeure",
};

export const ATTACHMENT_KIND_LABELS: Record<AttachmentKind, string> = {
  site_photo: "Site photo",
  beneficiary_confirmation: "Signed beneficiary confirmation",
  incident_report: "Incident report (PDF)",
  outage_photo: "Outage photo",
  exclusion_proof: "Proof",
  other: "Other",
};
