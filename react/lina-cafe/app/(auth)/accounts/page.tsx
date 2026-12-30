/* eslint-disable @next/next/no-html-link-for-pages */
import { redirect } from "next/navigation";
import { getI18n } from "@/app/lib/i18n";
import { queryAll } from "@/app/lib/db";
import { activeSession, getSessionUser } from "@/app/lib/auth";
import { firstGlyph, shopName } from "@/app/lib/shop";
import { switchAccount } from "@/app/lib/actions";

// GET /accounts — multi-account switcher (webc_pos serve_auth_accounts +
// display/auth/accounts.h.tt). Rows = live sibling sessions of this
// browser's switch_group, newest session first, deduped per user (a user
// who signed in twice is listed once), max 16.
const ACCT_MAX = 16;

const BTN_BASE =
  "inline-flex items-center justify-center gap-[0.45rem] border font-semibold leading-[1.25] text-center no-underline whitespace-nowrap cursor-pointer transition-[filter,background-color,border-color,color,transform] duration-150 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:active:translate-y-0";
const BTN_SM = "px-[0.65rem]! py-[0.42rem]! text-[0.8125rem]!";
const BTN_PRIMARY = `${BTN_BASE} border-blue bg-blue px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-50 hover:brightness-[0.92] ${BTN_SM}`;
const BTN_NEUTRAL = `${BTN_BASE} cat:border-gray-300 cat:bg-gray-100 px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-700 hover:border-blue hover:text-blue ${BTN_SM}`;
const BTN_GHOST = `${BTN_BASE} border-transparent bg-transparent px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-600 cat:hover:bg-gray-300 cat:hover:text-gray-700 ${BTN_SM}`;

export async function generateMetadata() {
  const { tr } = await getI18n();
  return { title: tr("auth.acct_title", "គណនី") };
}

type AcctRow = { sid: string; name: string; mail: string; type: string; isMe: boolean };

export default async function AccountsPage() {
  const { tr } = await getI18n();
  const shop = await shopName();

  const me = await getSessionUser();
  if (!me) redirect("/login?next=/accounts");

  const active = await activeSession();
  const mySid = active ? active.sid : "";
  const group = active ? active.group : "";

  const accts: AcctRow[] = [];
  const seen = new Set<string>();
  if (group) {
    const rows = queryAll<{ sid: string; uid: string; name: string | null; mail: string | null; type: string | null }>(
      "SELECT s.id AS sid, u.id AS uid, u.name, COALESCE(u.email,'') AS mail, " +
        "u.user_type_dict_id AS type " +
        "FROM user_sessions s JOIN users u ON u.id = s.user_id " +
        "WHERE s.switch_group = ? " +
        "AND s.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now') " +
        "AND u.deleted_at IS NULL " +
        "ORDER BY s.created_at DESC;",
      group,
    );
    for (const r of rows) {
      if (accts.length >= ACCT_MAX) break;
      if (!r.sid || !r.uid) continue;
      const uid = String(r.uid);
      if (seen.has(uid)) continue;
      seen.add(uid);
      accts.push({
        sid: String(r.sid),
        name: r.name ? String(r.name) : "",
        mail: r.mail ? String(r.mail) : "",
        type: r.type ? String(r.type) : "",
        isMe: String(r.sid) === mySid,
      });
    }
  }

  const tCurrent = tr("auth.acct_current", "ឥឡូវនេះ");
  const tSwitch = tr("auth.acct_switch", "ប្តូរ");
  const tRemove = tr("auth.acct_remove", "លុប");

  return (
    <div className="min-h-screen cat:bg-gray-50 flex flex-col">
      <div className="h-[3px] bg-[linear-gradient(90deg,var(--ctp-blue),var(--ctp-mauve)_55%,var(--ctp-peach))]"></div>
      <header className="border-b cat:border-gray-300 cat:bg-gray-100">
        <div className="flex justify-center">
          <div className="max-w-4xl w-full px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
            <a href="/" className="flex items-center gap-2 min-w-0">
              <span className="bg-linear-to-br from-blue to-mauve cat:text-gray-50 w-8 h-8 inline-flex items-center justify-center font-extrabold text-sm shrink-0">
                {firstGlyph(shop)}
              </span>
              <span className="font-extrabold text-base sm:text-lg leading-none truncate">
                {shop}
              </span>
            </a>
            <a href="/" className={BTN_NEUTRAL}>
              {tr("auth.back", "ត្រឡប់ទៅហាង")}
            </a>
          </div>
        </div>
      </header>

      <div className="flex-1 flex justify-center px-4 sm:px-6 py-6 sm:py-10">
        <div className="w-full max-w-4xl flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <span className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] cat:text-blue">
              {tr("auth.acct_sub", "ចូលហើយក្នុងកម្មវិធីនេះ")}
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              {tr("auth.acct_title", "គណនី")}
            </h1>
          </div>

          <div className="border cat:border-gray-300 cat:bg-gray-100 border-t-2! border-t-blue! flex flex-col">
            <ul className="flex flex-col divide-y cat:divide-gray-300">
              {accts.map((a) => (
                <li
                  key={a.sid}
                  className="flex items-center gap-3 px-3 sm:px-5 py-3.5 flex-wrap"
                >
                  <span className="inline-flex shrink-0 items-center justify-center border border-blue/30 bg-blue/10 font-bold text-blue w-11 h-11 text-base">
                    {a.name ? firstGlyph(a.name) : "?"}
                  </span>
                  <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                    <div className="text-base font-bold cat:text-gray-700 truncate">
                      {a.name}
                    </div>
                    <div className="text-sm cat:text-gray-500 truncate">
                      {a.mail}
                      {a.type && <> &#183; {a.type}</>}
                    </div>
                  </div>
                  {a.isMe ? (
                    <span className="inline-flex items-center gap-[0.35rem] border cat:border-gray-300 cat:bg-gray-100 px-2 py-1 text-xs font-bold leading-[1.2] cat:text-gray-600 border-green/35! bg-green/10! text-green!">
                      <span className="w-1.5 h-1.5 inline-block cat:bg-green shrink-0"></span>
                      {tCurrent}
                    </span>
                  ) : (
                    <form action={switchAccount} className="flex items-center gap-1.5 flex-wrap">
                      <input type="hidden" name="sid" value={a.sid} />
                      <input type="hidden" name="next" value="/accounts" />
                      <button name="op" value="switch" className={BTN_PRIMARY}>
                        {tSwitch}
                      </button>
                      <button
                        name="op"
                        value="remove"
                        className={`${BTN_NEUTRAL} cat:text-red`}
                      >
                        {tRemove}
                      </button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
            <div className="px-3 sm:px-5 py-3.5 border-t cat:border-gray-300 flex items-center justify-between gap-2 flex-wrap">
              <a href="/login?next=/accounts" className={BTN_NEUTRAL}>
                {tr("auth.acct_add", "បន្ថែមគណនី")}
              </a>
              <a href="/logout" className={`${BTN_GHOST} cat:text-red`}>
                {tr("shop.logout_link", "ចេញ")}
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
