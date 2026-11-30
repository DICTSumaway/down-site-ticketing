import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { ImportWizard } from "./ImportWizard";

export const instant = false;

export default async function SiteImportPage() {
  await requireRole(["dict_admin"]);
  return (
    <div className="space-y-5">
      <Link href="/admin/sites" className="link text-sm">
        ← Sites
      </Link>
      <div className="page-top">
        <span className="badge">Admin</span>
        <h1>Import sites from CSV</h1>
        <p>
          In Google Sheets: <b>File → Download → Comma-separated values (.csv)</b> for the tab with the site list, then
          upload it here. Sites are matched by <b>site code</b>: importing again updates them instead of adding
          duplicates. Nothing is saved until you press Import.
        </p>
      </div>
      <ImportWizard />
    </div>
  );
}
