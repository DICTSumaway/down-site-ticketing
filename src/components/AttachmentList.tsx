import { ATTACHMENT_KIND_LABELS, type Attachment } from "@/lib/tickets/types";

/** Thumbnails for images, links for PDFs. Links are temporary (1 hour). */
export function AttachmentList({ files }: { files: Attachment[] }) {
  if (files.length === 0)
    return <p className="m-0 text-sm text-muted">No files.</p>;
  return (
    <ul className="m-0 grid list-none grid-cols-2 gap-2.5 p-0 sm:grid-cols-3 lg:grid-cols-4">
      {files.map((f) => {
        const isImage = f.mime_type.startsWith("image/");
        return (
          <li
            key={f.id}
            className="overflow-hidden rounded-[9px] border border-line bg-white"
          >
            <a
              href={f.url ?? undefined}
              target="_blank"
              rel="noopener"
              className="block"
            >
              {isImage && f.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={f.url}
                  alt={f.file_name}
                  className="block h-28 w-full object-cover"
                />
              ) : (
                <div className="flex h-28 items-center justify-center bg-soft font-display text-lg font-bold text-navy">
                  PDF
                </div>
              )}
            </a>
            <div className="px-2 py-1.5">
              <div className="text-[11px] font-bold tracking-wide text-muted uppercase">
                {ATTACHMENT_KIND_LABELS[f.kind]}
              </div>
              <div className="truncate text-xs" title={f.file_name}>
                {f.file_name}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
