"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FileField } from "@/components/FileField";
import { uploadAll } from "@/lib/tickets/upload-client";
import { missingForClosure } from "@/lib/tickets/uploads";
import { manilaInputToUtcIso } from "@/lib/time";
import { submitClosureAction } from "../../actions";

const IMAGES = "image/jpeg,image/png,image/webp";
const IMAGES_PDF = "image/jpeg,image/png,image/webp,application/pdf";

function Req() {
  return <span className="text-bad"> *</span>;
}

export function ClosureForm({
  ticketId,
  downSinceInput,
  nowInput,
}: {
  ticketId: string;
  downSinceInput: string;
  nowInput: string;
}) {
  const router = useRouter();
  const [a, setA] = useState({
    restored_at: nowInput,
    problem_found: "",
    cause_of_outage: "",
    action_taken: "",
    beneficiary_name: "",
    beneficiary_position: "",
    beneficiary_contact_no: "",
    beneficiary_confirmed_at: nowInput,
  });
  const [photos, setPhotos] = useState<File[]>([]);
  const [benefProof, setBenefProof] = useState<File[]>([]);
  const [report, setReport] = useState<File[]>([]);
  const [other, setOther] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const set = (k: keyof typeof a) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setA({ ...a, [k]: e.target.value });

  const pseudoFiles = [
    ...photos.map(() => ({ kind: "site_photo" as const })),
    ...benefProof.map(() => ({ kind: "beneficiary_confirmation" as const })),
  ];
  const missing = missingForClosure(a, pseudoFiles);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (missing.length) {
      setError(`Still missing: ${missing.join(", ")}.`);
      return;
    }
    const restored = manilaInputToUtcIso(a.restored_at);
    const down = manilaInputToUtcIso(downSinceInput);
    if (restored && down && restored < down) {
      setError("Restored at cannot be before the site went down.");
      return;
    }
    try {
      setBusy("Uploading files…");
      const files = await uploadAll(
        ticketId,
        [
          { kind: "site_photo", files: photos },
          { kind: "beneficiary_confirmation", files: benefProof },
          { kind: "incident_report", files: report },
          { kind: "other", files: other },
        ],
        (d, t) => setBusy(`Uploading files… ${d}/${t}`),
      );
      setBusy("Submitting…");
      const res = await submitClosureAction({
        ticketId,
        restoredAt: a.restored_at,
        problemFound: a.problem_found,
        causeOfOutage: a.cause_of_outage,
        actionTaken: a.action_taken,
        beneficiaryName: a.beneficiary_name,
        beneficiaryPosition: a.beneficiary_position,
        beneficiaryContactNo: a.beneficiary_contact_no,
        beneficiaryConfirmedAt: a.beneficiary_confirmed_at,
        files,
      });
      if (res.error) {
        setError(res.error);
        setBusy(null);
        return;
      }
      router.push(`/tickets/${ticketId}?submitted=1`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(null);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <section className="card space-y-4">
        <div>
          <h2 className="card-title">1 · Restoration and incident</h2>
          <div className="card-sub">Times are in Manila time.</div>
        </div>
        <label className="flex flex-col gap-1 sm:max-w-xs">
          <span className="field-label">
            Restored at
            <Req />
          </span>
          <input
            type="datetime-local"
            value={a.restored_at}
            onChange={set("restored_at")}
            min={downSinceInput}
            max={nowInput}
            required
            className="input"
          />
          <span className="text-xs text-muted">When the site actually came back online.</span>
        </label>
        <label className="flex flex-col gap-1">
          <span className="field-label">
            What was the problem?
            <Req />
          </span>
          <textarea rows={3} maxLength={4000} value={a.problem_found} onChange={set("problem_found")} className="input" required />
        </label>
        <label className="flex flex-col gap-1">
          <span className="field-label">
            Cause of outage
            <Req />
          </span>
          <textarea rows={2} maxLength={4000} value={a.cause_of_outage} onChange={set("cause_of_outage")} className="input" required />
        </label>
        <label className="flex flex-col gap-1">
          <span className="field-label">
            Action taken
            <Req />
          </span>
          <textarea rows={3} maxLength={4000} value={a.action_taken} onChange={set("action_taken")} className="input" required />
        </label>
      </section>

      <section className="card space-y-4">
        <div>
          <h2 className="card-title">2 · Beneficiary confirmation</h2>
          <div className="card-sub">The person at the site who confirmed the Wi-Fi is working again.</div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="field-label">
              Name
              <Req />
            </span>
            <input value={a.beneficiary_name} onChange={set("beneficiary_name")} className="input" required />
          </label>
          <label className="flex flex-col gap-1">
            <span className="field-label">
              Position
              <Req />
            </span>
            <input
              value={a.beneficiary_position}
              onChange={set("beneficiary_position")}
              placeholder="e.g. School Principal, MSWDO, Brgy. Captain"
              className="input"
              required
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="field-label">
              Contact number
              <Req />
            </span>
            <input
              value={a.beneficiary_contact_no}
              onChange={set("beneficiary_contact_no")}
              inputMode="tel"
              className="input"
              required
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="field-label">
              Date and time confirmed
              <Req />
            </span>
            <input
              type="datetime-local"
              value={a.beneficiary_confirmed_at}
              onChange={set("beneficiary_confirmed_at")}
              max={nowInput}
              className="input"
              required
            />
          </label>
        </div>
        <FileField
          label="Signed beneficiary confirmation"
          hint="Photo or scan of the signed confirmation (JPG, PNG, WEBP or PDF, max 10 MB)."
          kind="beneficiary_confirmation"
          files={benefProof}
          onChange={setBenefProof}
          onError={setError}
          accept={IMAGES_PDF}
          required
        />
      </section>

      <section className="card space-y-4">
        <div>
          <h2 className="card-title">3 · Photos and files</h2>
          <div className="card-sub">At least 2 site photos, e.g. the working access point and a speed test.</div>
        </div>
        <FileField
          label="Site photos (at least 2)"
          hint="JPG, PNG or WEBP, max 10 MB each."
          kind="site_photo"
          files={photos}
          onChange={setPhotos}
          onError={setError}
          accept={IMAGES}
          required
        />
        <FileField
          label="Incident report file (optional)"
          hint="Only if you have your own report; this form already is the incident report."
          kind="incident_report"
          files={report}
          onChange={setReport}
          onError={setError}
          accept={IMAGES_PDF}
        />
        <FileField
          label="Other supporting files (optional)"
          kind="other"
          files={other}
          onChange={setOther}
          onError={setError}
          accept={IMAGES_PDF}
        />
      </section>

      {error && (
        <p role="alert" className="alert-error">
          {error}
        </p>
      )}

      <div className="card flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy !== null} className="btn btn-primary">
          {busy ?? "Submit for DICT verification"}
        </button>
        {missing.length > 0 ? (
          <span className="text-sm text-muted">Still missing: {missing.join(", ")}.</span>
        ) : (
          <span className="text-sm font-semibold text-ok">Everything required is filled in.</span>
        )}
      </div>
    </form>
  );
}
