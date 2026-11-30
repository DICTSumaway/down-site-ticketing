"use client";

import { useState } from "react";

/** Shows a one-time link with a Copy button. */
export function CopyLink({ link, forEmail }: { link: string; forEmail?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2 rounded-[10px] border border-l-4 border-line border-l-gold bg-soft p-3">
      <p className="m-0 text-sm">
        One-time link{forEmail ? (
          <>
            {" "}
            for <b>{forEmail}</b>
          </>
        ) : null}
        . Send it to the person yourself. It works once and expires in 24 hours (Supabase setting).
      </p>
      <div className="flex flex-wrap gap-2">
        <input readOnly value={link} className="input flex-1 font-mono text-xs" onFocus={(e) => e.target.select()} />
        <button
          type="button"
          className="btn btn-primary"
          onClick={async () => {
            await navigator.clipboard.writeText(link);
            setCopied(true);
          }}
        >
          {copied ? "Copied ✓" : "Copy link"}
        </button>
      </div>
    </div>
  );
}
