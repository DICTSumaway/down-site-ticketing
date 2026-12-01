import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { defaultPeriod, parseDay } from "@/lib/reports/service-report";
import { buildContractServiceReport } from "@/lib/reports/service-report-server";
import { createSupabaseServer } from "@/lib/supabase/server";

/**
 * Download the Monthly Service + Downtime Report (Word) for one contract and a date range:
 * /reports/service-report?contract=PROWIN&from=2026-11-01&to=2026-11-30
 * Runs as the signed-in user (RLS applies).
 */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session?.user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const sp = request.nextUrl.searchParams;
  const contract = sp.get("contract")?.trim();
  if (!contract) return NextResponse.json({ error: "Choose a contract." }, { status: 400 });
  const def = defaultPeriod();
  const from = parseDay(sp.get("from")) ?? def.from;
  const to = parseDay(sp.get("to")) ?? def.to;
  if (to < from) return NextResponse.json({ error: "The 'To' date is before the 'From' date." }, { status: 400 });

  try {
    const buf = await buildContractServiceReport(await createSupabaseServer(), {
      contract,
      period: { from, to },
      preparedBy: session.user.fullName,
    });
    const safe = contract.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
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
