import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { kickDispatch } from "@/lib/email/server";

/**
 * Sends queued emails. Called by:
 *  - a scheduled job in production (Phase 8: Authorization: Bearer <CRON_SECRET>), or
 *  - a signed-in DICT admin.
 */
async function handle(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const bearer = request.headers.get("authorization");
  const byCron = Boolean(secret) && bearer === `Bearer ${secret}`;
  if (!byCron) {
    const session = await getSession();
    if (session?.user?.role !== "dict_admin") {
      return NextResponse.json({ error: "Not allowed." }, { status: 401 });
    }
  }
  return NextResponse.json(await kickDispatch(), { headers: { "Cache-Control": "no-store" } });
}

export const GET = handle;
export const POST = handle;
