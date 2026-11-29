"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FileField } from "@/components/FileField";
import { uploadAll } from "@/lib/tickets/upload-client";
import { EXCLUSION_TYPE_LABELS, type ExclusionType } from "@/lib/tickets/types";
import { requestExclusionAction } from "../actions";

/** Provider: ask DICT to exclude a period (power interruption, preventive maintenance, force majeure). */
export function ExclusionForm({
  ticketId,
  downSinceInput,
  nowInput,
}: {
  ticketId: string;
  downSinceInput: string;
  nowInput: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<ExclusionType | "">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [remarks, setRemarks] = useState("");
  const [proof, setProof] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  if (!open) {
    return (
      <button type="button" className="btn btn-outline" onClick={() => setOpen(true)}>
        + Request an exclusion
      </button>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!type) return setError("Choose the exclusion type.");
    if (!from || !to || to <= from) return setError("The end must be after the start.");
    if (!remarks.trim()) return setError("Remarks are required.");
    if (proof.length === 0) return setError("Attach at least one proof file.");
    try {
      setBusy("Uploading…");
      const files = await uploadAll(ticketId, [{ kind: "exclusion_proof", files: proof }]);
      setBusy("Submitting…");
      const res = await requestExclusionAction({
        ticketId,
        exclusionType: type,
        excludedFrom: from,
        excludedTo: to,
        remarks,
        files,
      });
      if (res.error) {
        setError(res.error);
        setBusy(null);
        return;
      }
      setOpen(false);
      setBusy(null);
      setType("");
      setFrom("");
      setTo("");
      setRemarks("");
      setProof([]);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(null);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 rounded-[10px] border border-l-4 border-line border-l-gold bg-soft p-4">
      <p className="m-0 font-display font-semibold">Request an exclusion</p>
      <p className="m-0 text-xs text-muted">
        Time that should not count against the provider. DICT must approve it. The period must be within this outage.
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1">
          <span className="field-label">Type *</span>
          <select value={type} onChange={(e) => setType(e.target.value as ExclusionType)} className="input" required>
            <option value="" disabled>
              Choose…
            </option>
            {(Object.keys(EXCLUSION_TYPE_LABELS) as ExclusionType[]).map((t) => (
              <option key={t} value={t}>
                {EXCLUSION_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="field-label">From (Manila) *</span>
          <input type="datetime-local" value={from} min={downSinceInput} max={nowInput} onChange={(e) => setFrom(e.target.value)} className="input" required />
        </label>
        <label className="flex flex-col gap-1">
          <span className="field-label">To (Manila) *</span>
          <input type="datetime-local" value={to} min={from || downSinceInput} max={nowInput} onChange={(e) => setTo(e.target.value)} className="input" required />
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className="field-label">Remarks *</span>
        <textarea rows={2} maxLength={2000} value={remarks} onChange={(e) => setRemarks(e.target.value)} className="input" required />
      </label>
      <FileField
        label="Proof"
        hint="e.g. power utility advisory, PAGASA/NDRRMC bulletin, maintenance notice (JPG, PNG, WEBP or PDF)."
        kind="exclusion_proof"
        files={proof}
        onChange={setProof}
        onError={setError}
        accept="image/jpeg,image/png,image/webp,application/pdf"
        required
      />
      {error && (
        <p role="alert" className="alert-error m-0">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={busy !== null} className="btn btn-primary">
          {busy ?? "Submit exclusion request"}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
