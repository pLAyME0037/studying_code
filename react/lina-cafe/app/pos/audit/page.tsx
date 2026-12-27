import { MasterChildPage } from "@/app/ui/master-child";
import { MD_AUDIT } from "@/app/lib/md/audit";

// GET /pos/audit — webc_pos serve_pos_audit (audit.c): the audit_logs
// read-only view (soft-deleted rows behind ?deleted=1), no children, no
// write routes registered.
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const instant = false;

export async function generateMetadata() {
  return { title: "Audit" };
}

export default async function PosAuditPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return <MasterChildPage config={MD_AUDIT} searchParams={searchParams} />;
}
