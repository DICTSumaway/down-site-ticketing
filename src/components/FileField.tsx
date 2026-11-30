"use client";

import { useRef } from "react";
import { checkFile } from "@/lib/tickets/uploads";
import type { AttachmentKind } from "@/lib/tickets/types";

/** Picks files for one attachment kind; shows the list with remove buttons. Upload happens on submit. */
export function FileField({
  label,
  hint,
  kind,
  files,
  onChange,
  onError,
  required,
  accept,
  multiple = true,
}: {
  label: string;
  hint?: string;
  kind: AttachmentKind;
  files: File[];
  onChange: (files: File[]) => void;
  onError: (msg: string | null) => void;
  required?: boolean;
  accept: string;
  multiple?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);

  function add(list: FileList | null) {
    if (!list) return;
    const picked = Array.from(list);
    for (const f of picked) {
      const err = checkFile(f, kind);
      if (err) {
        onError(err);
        return;
      }
    }
    onError(null);
    onChange(multiple ? [...files, ...picked] : picked.slice(0, 1));
    if (input.current) input.current.value = "";
  }

  return (
    <div className="flex flex-col gap-1">
      <span className="field-label">
        {label}
        {required && <span className="text-bad"> *</span>}
      </span>
      {hint && <span className="text-xs text-muted">{hint}</span>}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn btn-outline !py-1.5 text-sm"
          onClick={() => input.current?.click()}
        >
          {multiple
            ? "+ Add files"
            : files.length
              ? "Replace file"
              : "Choose file"}
        </button>
        <input
          ref={input}
          type="file"
          accept={accept}
          multiple={multiple}
          className="hidden"
          onChange={(e) => add(e.target.files)}
        />
        <span className="text-xs text-muted">{files.length} selected</span>
      </div>
      {files.length > 0 && (
        <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0">
          {files.map((f, i) => (
            <li
              key={`${f.name}-${i}`}
              className="flex items-center gap-2 rounded-md bg-soft px-2.5 py-1 text-sm"
            >
              <span className="flex-1 truncate">{f.name}</span>
              <span className="text-xs text-muted">
                {(f.size / 1024 / 1024).toFixed(1)} MB
              </span>
              <button
                type="button"
                className="text-xs font-semibold text-bad hover:underline"
                onClick={() => onChange(files.filter((_, j) => j !== i))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
