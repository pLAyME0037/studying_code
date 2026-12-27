import { MasterChildPage } from "@/app/ui/master-child";
import { MD_ALERTS } from "@/app/lib/md/alerts";

// GET /pos/alerts — webc_pos serve_pos_alerts (alerts.c) over
// system_alerts, master-only.
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const instant = false;

export async function generateMetadata() {
  return { title: "Alerts" };
}

export default async function PosAlertsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return <MasterChildPage config={MD_ALERTS} searchParams={searchParams} />;
}
