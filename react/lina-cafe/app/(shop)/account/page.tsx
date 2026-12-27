import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/app/lib/auth";
import { cartEntryCount, CART_COOKIE } from "@/app/lib/cart";
import { getI18n } from "@/app/lib/i18n";
import { shopName } from "@/app/lib/shop";
import { currentPath } from "@/app/lib/request";

export const instant = false;

export default async function AccountPage() {
  const user = await getSessionUser();
  const { tr } = await getI18n();
  const jar = await cookies();
  const count = cartEntryCount(jar.get(CART_COOKIE)?.value);

  // If guest, redirect to login
  if (!user) {
    return redirect("/login?next=/account");
  }

  const name = await shopName();
  const back = await currentPath();

  return (
    <section
      className="p-4 md:p-8 max-w-2xl mx-auto"
      data-account-page
    >
      <h2 className="mb-4 text-xl font-semibold text-mantle" data-account-page>
        {tr("auth.acct_title", "Accounts")}
      </h2>

      {/* Account form */}
      <form
        className="space-y-4"
        data-account-form
      >
        <div>
          <label className="block text-sm font-medium mb-2" data-account-form>
            {tr("auth.acct_current", "Current")}
          </label>
          <input
            type="text"
            name="first_name"
            value={user.name || ""}
            readOnly
            className="bg-transparent border-b border-surface0 text-mantine w-full"
          />
        </div>

        <div>
          <label className="block text-sm font-medium mb-2" data-account-form>
            {tr("auth.label_last_name", "Last Name")}
          </label>
          <input
            type="text"
            name="last_name"
            value={user.last_name || ""}
            readOnly
            className="bg-transparent border-b border-surface0 text-mantine w-full"
          />
        </div>

        <div>
          <label className="block text-sm font-medium mb-2" data-account-form>
            {tr("auth.label_username", "Username")}
          </label>
          <input
            type="text"
            name="username"
            value={user.username || ""}
            readOnly
            className="bg-transparent border-b border-surface0 text-mantine w-full"
          />
        </div>

        <div>
          <label className="block text-sm font-medium mb-2" data-account-form>
            {tr("auth.label_email", "Email")}
          </label>
          <input
            type="email"
            name="email"
            value={user.email || ""}
            className="bg-transparent border-b border-surface0 text-mantine w-full"
          />
        </div>

        <div>
          <label className="block text-sm font-medium mb-2" data-account-form>
            {tr("auth.label_phone", "Phone")}
          </label>
          <input
            type="tel"
            name="phone"
            value={user.phone || ""}
            className="bg-transparent border-b border-surface0 text-mantine w-full"
          />
        </div>
      </form>

      {/* Password form */}
      <form
        className="space-y-4 mt-6"
        data-password-form
      >
        <div>
          <label className="block text-sm font-medium mb-2" data-password-form>
            {tr("auth.label_password", "Current Password")}
          </label>
          <input
            type="password"
            name="current_password"
            className="bg-transparent border-b border-surface0 text-mantine w-full"
          />
        </div>
        <div>
          <label className="block text-sm font-medium mb-2" data-password-form>
            {tr("auth.label_password", "New Password")}
          </label>
          <input
            type="password"
            name="new_password"
            className="bg-transparent border-b border-surface0 text-mantine w-full"
          />
        </div>
        <div>
          <label className="block text-sm font-medium mb-2" data-password-form>
            {tr("auth.label_password", "Confirm New Password")}
          </label>
          <input
            type="password"
            name="confirm_password"
            className="bg-transparent border-b border-surface0 text-mantine w-full"
          />
        </div>
      </form>

      {/* Account delete form */}
      <form
        className="space-y-4 mt-6"
        data-account-delete-form
      >
        <div>
          <label className="block text-sm font-medium mb-2" data-account-delete-form>
            {tr("auth.acct_current", "Current Password")}
          </label>
          <input
            type="password"
            name="password"
            className="bg-transparent border-b border-surface0 text-mantine w-full"
          />
        </div>
        <button
          type="submit"
          className="btn-danger w-full"
          form-data-delete
        >
          {tr("auth.acct_remove", "Remove Account")}
        </button>
      </form>

      {/* Orders list */}
      <div className="mt-6" data-account-orders>
        <h3 className="mb-3 text-sm font-medium text-mantle">
          {tr("auth.acct_title", "Order History")}
        </h3>
        {/* Orders would be rendered here */}
        <p className="text-muted-foreground">No orders yet.</p>
      </div>

      {/* Geo cascade data for village update */}
      <input
        type="hidden"
        name="village_id"
        value=""
        data-geo-cascade
        data-geo-data='[]'
      />

      <Link
        href="/account/update"
        className="mt-4 text-blue underline"
        data-account-update-link
      >
        {tr("auth.acct_sub", "Signed in on this device")}
      </Link>

      <Link
        href="/logout"
        className="mt-4 text-blue underline"
      >
        {tr("auth.back", "Back to store")}
      </Link>
    </section>
  );
}