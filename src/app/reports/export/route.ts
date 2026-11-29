import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { exportFileName, toCsv, toXlsx } from "@/lib/reports/export";
import { loadMonthlyReport } from "@/lib/reports/load";
import { currentManilaMonth, parseMonth } from "@/lib/reports/monthly";
import { createSupabaseServer } from "@/lib/supabase/server";

/** Download the monthly report as CSV or Excel. Runs as the signed-in user (RLS applies). */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session?.user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const sp = request.nextUrl.searchParams;
  const month = parseMonth(sp.get("month")) ?? currentManilaMonth();
  const format = sp.get("format") === "csv" ? "csv" : "xlsx";
  const report = await loadMonthlyReport(await createSupabaseServer(), month, {
    providerId: sp.get("provider") || undefined,
    province: sp.get("province") || undefined,
    contract: sp.get("contract") || undefined,
  });

  if (format === "csv") {
    return new NextResponse(toCsv(report), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${exportFileName(report, "csv")}"`,
        "Cache-Control": "no-store",
      },
    });
  }
  const buf = await toXlsx(report);
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${exportFileName(report, "xlsx")}"`,
      "Cache-Control": "no-store",
    },
  });
}
