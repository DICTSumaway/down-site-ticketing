import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import type { Photo } from "@/lib/reports/service-docx";
import { defaultPeriod, MAX_PHOTOS_PER_BOX, parseDay } from "@/lib/reports/service-report";
import { buildContractServiceReport } from "@/lib/reports/service-report-server";
import { createSupabaseServer } from "@/lib/supabase/server";

/**
 * Monthly Service + Downtime Report (Word) for a contract (all sites) or one site, over a date range.
 *   GET  /reports/service-report?contract=PROWIN&from=2026-11-01&to=2026-11-30
 *   GET  /reports/service-report?site=L4-0FD-010B4&from=...&to=...
 *   POST the same fields as a form, plus photos1 / photos2 files (Network Logs photos, one-site report only).
 * Runs as the signed-in user (RLS applies).
 */

const MAX_TOTAL_BYTES = 4 * 1024 * 1024; // Vercel accepts at most ~4.5 MB per request; the page shrinks photos first.

function photoType(b: Uint8Array): Photo["type"] | null {
  if (b[0] === 0xff && b[1] === 0xd8) return "jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  return null;
}

async function readPhotos(files: FormDataEntryValue[]): Promise<Photo[]> {
  const out: Photo[] = [];
  for (const f of files) {
    if (typeof f === "string" || f.size === 0) continue;
    const data = new Uint8Array(await f.arrayBuffer());
    const type = photoType(data);
    if (!type) throw new Error(`"${f.name}" is not a JPEG or PNG photo.`);
    out.push({ data, type });
  }
  if (out.length > MAX_PHOTOS_PER_BOX) throw new Error(`At most ${MAX_PHOTOS_PER_BOX} photos per Network Logs box.`);
  return out;
}

async function handle(params: URLSearchParams | FormData, photos?: { box1: Photo[]; box2: Photo[] }) {
  const session = await getSession();
  if (!session?.user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const get = (k: string) => {
    const v = params.get(k);
    return typeof v === "string" ? v.trim() : "";
  };
  const contract = get("contract");
  const siteCode = get("site");
  if (!contract && !siteCode) return NextResponse.json({ error: "Choose a contract or a site." }, { status: 400 });
  const def = defaultPeriod();
  const from = parseDay(get("from")) ?? def.from;
  const to = parseDay(get("to")) ?? def.to;
  if (to < from) return NextResponse.json({ error: "The 'To' date is before the 'From' date." }, { status: 400 });

  try {
    const buf = await buildContractServiceReport(await createSupabaseServer(), {
      contract: contract || undefined,
      siteCode: siteCode || undefined,
      period: { from, to },
      preparedBy: session.user.fullName,
      photos: siteCode ? photos : undefined,
    });
    const safe = (siteCode || contract).replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="Service-Downtime-Report_${safe}_${from}_to_${to}.docx"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Report failed." }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  return handle(request.nextUrl.searchParams);
}

export async function POST(request: NextRequest) {
  const len = Number(request.headers.get("content-length") ?? 0);
  if (len > MAX_TOTAL_BYTES + 64 * 1024) {
    return NextResponse.json({ error: "Photos are too large in total (max 4 MB). Use fewer or smaller photos." }, { status: 413 });
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Could not read the form." }, { status: 400 });
  }
  try {
    const photos = { box1: await readPhotos(form.getAll("photos1")), box2: await readPhotos(form.getAll("photos2")) };
    return handle(form, photos);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Bad photo." }, { status: 400 });
  }
}
