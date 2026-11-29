/** SLA escalation (SPEC Section 4): recipient keys and their labels. */
export const RECIPIENTS = [
  "provider_noc",
  "provider_account_manager",
  "provider_management",
  "assigned_engineer",
  "provincial_engineer",
  "tod_chief",
  "dict_admin",
] as const;
export type Recipient = (typeof RECIPIENTS)[number];

export const RECIPIENT_LABELS: Record<Recipient, string> = {
  provider_noc: "Provider NOC",
  provider_account_manager: "Provider account manager",
  provider_management: "Provider management",
  assigned_engineer: "Assigned DICT engineer",
  provincial_engineer: "Provincial engineer",
  tod_chief: "TOD Chief",
  dict_admin: "DICT admin",
};

export function isRecipient(v: unknown): v is Recipient {
  return typeof v === "string" && (RECIPIENTS as readonly string[]).includes(v);
}

export function recipientList(keys: unknown): string {
  if (!Array.isArray(keys) || keys.length === 0) return "—";
  return keys.map((k) => (isRecipient(k) ? RECIPIENT_LABELS[k] : String(k))).join(", ");
}

export type SlaLevel = {
  level: number;
  name: string;
  trigger_hours: number;
  followup_interval_hours: number;
  to_recipients: Recipient[];
  cc_recipients: Recipient[];
};
