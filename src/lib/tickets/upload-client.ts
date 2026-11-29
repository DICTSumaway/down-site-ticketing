"use client";

import { getSupabaseBrowser } from "@/lib/supabase/browser";
import { storagePath, type UploadedFile } from "./uploads";
import type { AttachmentKind } from "./types";

const BUCKET = "ticket-files";

/**
 * Uploads files straight from the browser to Supabase Storage as the signed-in user.
 * Storage RLS only accepts files under tickets/<id>/ for tickets this user may act on.
 */
export async function uploadAll(
  ticketId: string,
  groups: { kind: AttachmentKind; files: File[] }[],
  onProgress?: (done: number, total: number) => void,
): Promise<UploadedFile[]> {
  const supabase = getSupabaseBrowser();
  const all = groups.flatMap((g) => g.files.map((file) => ({ kind: g.kind, file })));
  const out: UploadedFile[] = [];
  let done = 0;
  onProgress?.(0, all.length);

  for (const { kind, file } of all) {
    const path = storagePath(ticketId, file.name);
    const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
      contentType: file.type,
      upsert: false,
    });
    if (error) throw new Error(`Upload failed for ${file.name}: ${error.message}`);
    out.push({ path, file_name: file.name, mime_type: file.type, size_bytes: file.size, kind });
    done += 1;
    onProgress?.(done, all.length);
  }
  return out;
}
