import { redirect } from "next/navigation";
import { getSessionUser } from "@/app/lib/auth";
import { getI18n } from "@/app/lib/i18n";
import { AccountView } from "@/app/ui/account-view";

// URL data (searchParams/params) awaits outside <Suspense> — opted into
// blocking navigations (Next 16 `instant = false`); the ~5ms server
// render matches webc_pos's per-request page build.
export const instant = false;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(v: string | string[] | undefined): string {
  if (Array.isArray(v)) return v[0] ?? "";
  return v ?? "";
}

export async function generateMetadata() {
  const { tr } = await getI18n();
  return { title: tr("account.title", "គណនីរបស់ខ្ញុំ") };
}

export default async function AccountPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=/account");

  const sp = await searchParams;
  return (
    <AccountView
      profKey={first(sp.prof_err)}
      pwKey={first(sp.pw_err)}
      delKey={first(sp.del_err)}
    />
  );
}
