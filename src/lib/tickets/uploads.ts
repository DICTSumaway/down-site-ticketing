import type { AttachmentKind } from "./types";

/** Same limits as the Storage bucket (migration phase3): 10 MB; JPG, PNG, WEBP, PDF. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const ALLOWED_TYPES = [...IMAGE_TYPES, "application/pdf"];

export type UploadedFile = {
  path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  kind: AttachmentKind;
};

export type FileCheck = { name: string; type: string; size: number };

/** Returns an error message, or null if the file is acceptable for this kind. */
export function checkFile(f: FileCheck, kind: AttachmentKind): string | null {
  if (f.size > MAX_FILE_BYTES) return `${f.name} is larger than 10 MB.`;
  if (kind === "site_photo" || kind === "outage_photo") {
    if (!IMAGE_TYPES.includes(f.type)) return `${f.name}: site photos must be JPG, PNG or WEBP.`;
  } else if (!ALLOWED_TYPES.includes(f.type)) {
    return `${f.name}: only JPG, PNG, WEBP or PDF files are accepted.`;
  }
  return null;
}

/** SPEC 2A: what a closure request must have before it can be submitted. */
export function missingForClosure(answers: Record<string, string>, files: { kind: AttachmentKind }[]): string[] {
  const missing: string[] = [];
  const need: [string, string][] = [
    ["restored_at", "Restored at"],
    ["problem_found", "Problem found"],
    ["cause_of_outage", "Cause of outage"],
    ["action_taken", "Action taken"],
    ["beneficiary_name", "Beneficiary name"],
    ["beneficiary_position", "Beneficiary position"],
    ["beneficiary_contact_no", "Beneficiary contact number"],
    ["beneficiary_confirmed_at", "Beneficiary confirmation time"],
  ];
  for (const [key, label] of need) if (!answers[key]?.trim()) missing.push(label);
  if (files.filter((f) => f.kind === "site_photo").length < 2) missing.push("At least 2 site photos");
  if (!files.some((f) => f.kind === "beneficiary_confirmation")) missing.push("Signed beneficiary confirmation");
  return missing;
}

/** Storage path: tickets/<ticket_id>/<random>/<safe file name> (the database checks the ticket id). */
export function storagePath(ticketId: string, fileName: string): string {
  const safe = fileName.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-80) || "file";
  const rand = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now());
  return `tickets/${ticketId}/${rand}/${safe}`;
}
