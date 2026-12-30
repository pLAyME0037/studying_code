import { redirect } from "next/navigation";

// Legacy admin alias from the original port: webc_pos has no /pos/reports
// route, and the real registry lives at /reports (the sidebar + statement bar
// already point there). Keep this path as a redirect so old bookmarks do not
// hit the dead generic master-child shell (there is no `reports` table).
export const instant = false;

export default function PosReportsPage(): never {
  redirect("/reports");
}
