/* eslint-disable @next/next/no-img-element */
import { getSessionUser } from "@/app/lib/auth";
import { getI18n } from "@/app/lib/i18n";
import { queryAll, queryOne } from "@/app/lib/db";
import { geoAncestors } from "@/app/lib/geo-actions";
import { firstGlyph, money, statusLabel } from "@/app/lib/shop";

// display/auth/account.h.tt — customer self-service page body. Shared by
// the GET page and the error re-render path of the account POST routes.
export const ACCOUNT_ERR_FALLBACKS: Record<string, string> = {
  err_fill: "សូមបំពេញឈ្មោះ និងឈ្មោះអ្នកប្រើ",
  err_taken: "ឈ្មោះ អ៊ីមែល ឬលេខទូរស័ព្ទនេះបានប្រើរួមហើយ",
  err_village: "Invalid village selected.",
  err_sys: "មិនអាចរក្សាទុកបានទេ",
  err_password_fill: "សូមបំពេញពាក្យសម្ងាត់ទាំងអស់",
  err_password_short: "ពាក្យសម្ងាត់ត្រូវមានយ៉ាងតិច៦អក្ខរា",
  err_password_match: "ពាក្យសម្ងាត់មិនត្រូវគ្នាទេ",
  err_password: "ពាក្យសម្ងាត់បច្ចុប្បន្នមិនត្រឹមត្រូវ",
};

type InfoRow = {
  first_name: string | null;
  last_name: string | null;
  username: string | null;
  email: string | null;
  phone: string | null;
  gender: number | string | null;
  profile_pic: string | null;
  customer_id: string | null;
  tier: string | null;
  points: number | string | null;
  village_id: string | null;
  village_name: string | null;
};

type OrderRow = {
  id: string;
  order_number: string | null;
  status: string | null;
  created_at: string | null;
  total_amount: number | string | null;
};

const BTN_BASE =
  "inline-flex items-center justify-center gap-[0.45rem] border font-semibold leading-[1.25] text-center no-underline whitespace-nowrap cursor-pointer transition-[filter,background-color,border-color,color,transform] duration-150 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:active:translate-y-0";
const BTN_SM = "px-[0.65rem]! py-[0.42rem]! text-[0.8125rem]!";
const BTN_PRIMARY = `${BTN_BASE} border-blue bg-blue px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-50 hover:brightness-[0.92]`;
const BTN_PRIMARY_W = `${BTN_PRIMARY} w-full`;
const BTN_LIGHT_SM = `${BTN_BASE} cat:border-gray-50 cat:bg-gray-50 px-[0.9rem] py-[0.625rem] text-[0.9375rem] text-blue hover:brightness-[0.93] ${BTN_SM} self-start sm:self-center shrink-0`;
const BTN_RED_W = `${BTN_BASE} border-red bg-red px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-50 hover:brightness-[0.92] w-full`;
const INPUT =
  "border cat:border-gray-300 cat:bg-gray-50 px-3 py-[0.625rem] text-base leading-[1.35] cat:text-gray-700 transition-[border-color,box-shadow] duration-150 cat:placeholder:text-gray-500 focus:border-blue focus:outline-none focus:ring-1 focus:ring-blue focus:ring-inset w-full text-base";
const INPUT_PLAIN =
  "border cat:border-gray-300 cat:bg-gray-50 px-3 py-[0.625rem] text-base leading-[1.35] cat:text-gray-700 transition-[border-color,box-shadow] duration-150 focus:border-blue focus:outline-none focus:ring-1 focus:ring-blue focus:ring-inset w-full";
const LABEL = "flex flex-col gap-1 text-sm font-medium cat:text-gray-600";
const CARD_HEAD =
  "px-3 sm:px-5 py-3 sm:py-4 border-b cat:border-gray-300 flex items-center justify-between gap-2";
const SECTION_HEAD =
  "px-3 sm:px-5 py-3 sm:py-4 border-b cat:border-gray-300 flex items-center gap-2";
const BAR = "inline-block h-[1.05rem] w-1 shrink-0 bg-blue";
const CHIP_BLUE =
  "inline-flex items-center gap-[0.35rem] border cat:border-gray-300 cat:bg-gray-100 px-2 py-1 text-xs font-bold leading-[1.2] cat:text-gray-600 border-blue/35! bg-blue/10! text-blue!";
const ERR_BOX =
  "border-l-[3px] border-red bg-red/10 px-3 py-2.5 text-sm font-medium leading-[1.4] text-red";

function errText(
  tr: (k: string, f: string) => string,
  key: string,
): string | null {
  if (!key) return null;
  const fallback = ACCOUNT_ERR_FALLBACKS[key];
  if (!fallback) return key;
  return tr(`account.${key}`, fallback);
}

export async function AccountView({
  profKey = "",
  pwKey = "",
  delKey = "",
}: {
  profKey?: string;
  pwKey?: string;
  delKey?: string;
}) {
  const me = await getSessionUser();
  if (!me) return null;
  const { tr } = await getI18n();

  const info = queryOne<InfoRow>(
    "SELECT u.first_name, u.last_name, u.username, COALESCE(u.email,'') AS email, " +
      "u.phone, u.gender, COALESCE(u.profile_pic,'') AS profile_pic, " +
      "COALESCE(u.customer_id,'') AS customer_id, " +
      "COALESCE(c.customer_type_dict_id,'') AS tier, " +
      "COALESCE(c.loyalty_points,0) AS points, " +
      "COALESCE(u.village_id,'') AS village_id, " +
      "COALESCE(v.name_kh,'') AS village_name " +
      "FROM users u " +
      "LEFT JOIN customers c ON c.id = u.customer_id AND c.deleted_at IS NULL " +
      "LEFT JOIN villages v ON v.id = u.village_id AND v.deleted_at IS NULL " +
      "WHERE u.id = ? AND u.deleted_at IS NULL LIMIT 1;",
    me.id,
  );
  if (!info) return null;

  const orders = info.customer_id
    ? queryAll<OrderRow>(
        "SELECT o.id, o.order_number, COALESCE(o.order_status_dict_id,'') AS status, " +
          "o.created_at, o.total_amount FROM orders o " +
          "WHERE o.customer_id = ? AND o.deleted_at IS NULL " +
          "ORDER BY o.created_at DESC, o.id DESC LIMIT 50;",
        info.customer_id,
      )
    : [];

  const geo = await geoAncestors();
  const s: Record<string, string> = {};
  const vid = info.village_id ? String(info.village_id) : "";
  if (vid) {
    const row = queryOne<{ commune_id: string }>(
      "SELECT commune_id FROM villages WHERE id = ? LIMIT 1;",
      vid,
    );
    if (row?.commune_id) s[vid] = String(row.commune_id);
  }
  const geoData = JSON.stringify({ ...geo, s });

  const first = info.first_name ? String(info.first_name) : "";
  const last = info.last_name ? String(info.last_name) : "";
  const username = info.username ? String(info.username) : "";
  const email = info.email ? String(info.email) : "";
  const phone = info.phone ? String(info.phone) : "";
  const pic = info.profile_pic ? String(info.profile_pic) : "";
  const tier = info.tier ? String(info.tier) : "";
  const points = Number(info.points ?? 0);
  const gender = info.gender === null || info.gender === undefined ? 1 : Number(info.gender);
  const villageName = info.village_name ? String(info.village_name) : vid;

  const profErr = errText(tr, profKey);
  const pwErr = errText(tr, pwKey);
  const delErr = errText(tr, delKey);

  return (
    <>
      <div data-account-page className="flex flex-col gap-4 sm:gap-6">
        <section className="border cat:border-gray-300 cat:bg-gray-100 overflow-hidden">
          <div className="relative overflow-hidden bg-[linear-gradient(120deg,var(--ctp-blue),var(--ctp-mauve)_65%,var(--ctp-peach))] cat:text-gray-50 [&>*]:relative [&>*]:z-[1] after:pointer-events-none after:absolute after:inset-0 after:content-[''] after:bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.08)_0_1px,transparent_1px_20px)] px-4 py-5 sm:px-6 sm:py-6 flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                {pic !== "" ? (
                  <img
                    src={pic}
                    alt=""
                    className="w-16 h-16 sm:w-20 sm:h-20 object-cover border-2 cat:border-gray-50/60 shrink-0"
                  />
                ) : (
                  <span className="w-16 h-16 sm:w-20 sm:h-20 border-2 cat:border-gray-50/60 inline-flex items-center justify-center text-2xl sm:text-3xl font-extrabold shrink-0">
                    {firstGlyph(first)}
                  </span>
                )}
                <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                  <span className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] opacity-75">
                    {tr("account.title", "គណនីរបស់ខ្ញុំ")}
                  </span>
                  <h1 className="text-2xl sm:text-3xl font-extrabold leading-tight truncate">
                    {first} {last}
                  </h1>
                  <div className="text-sm opacity-85 truncate">
                    @{username}
                    {email !== "" && <> · {email}</>}
                  </div>
                </div>
              </div>
              <a href="/accounts" className={BTN_LIGHT_SM}>
                {tr("auth.acct_title", "គណនី")}
                <span aria-hidden="true">→</span>
              </a>
            </div>

            <div className="flex flex-wrap gap-2">
              {tier !== "" && (
                <>
                  <div className="account-stat border cat:border-gray-50/25 bg-black/10 px-3 py-2 flex flex-col gap-0.5 min-w-[7rem]">
                    <span className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] opacity-70">
                      {tr("account.tier", "ថ្នាក់អតិថិជន")}
                    </span>
                    <span className="text-lg font-extrabold leading-tight">{tier}</span>
                  </div>
                  <div className="account-stat border cat:border-gray-50/25 bg-black/10 px-3 py-2 flex flex-col gap-0.5 min-w-[7rem]">
                    <span className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] opacity-70">
                      {tr("account.points", "ពិន្ទុ")}
                    </span>
                    <span className="text-lg font-extrabold leading-tight tabular-nums tracking-[-0.01em]">
                      {points}
                    </span>
                  </div>
                </>
              )}
              <div className="account-stat border cat:border-gray-50/25 bg-black/10 px-3 py-2 flex flex-col gap-0.5 min-w-[7rem]">
                <span className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] opacity-70">
                  {tr("account.orders", "ប្រវត្តិការបញ្ជាទិញ")}
                </span>
                <span className="text-lg font-extrabold leading-tight tabular-nums tracking-[-0.01em]">
                  {orders.length}
                </span>
              </div>
            </div>
          </div>
        </section>

        <div className="grid lg:grid-cols-3 gap-4 items-start">
          <div className="lg:col-span-2 flex flex-col gap-4">
            <section className="border cat:border-gray-300 cat:bg-gray-100 border-t-2! border-t-blue!">
              <div className={CARD_HEAD}>
                <div className="flex items-center gap-2 min-w-0">
                  <span className={BAR}></span>
                  <h2 className="text-base sm:text-lg font-extrabold truncate">
                    {tr("account.profile", "ព័ត៌មានផ្ទាល់ខ្លួន")}
                  </h2>
                </div>
                <span className="text-xs cat:text-gray-500 truncate">@{username}</span>
              </div>
              <form
                method="POST"
                action="/account/update"
                encType="multipart/form-data"
                data-account-form
                className="p-3 sm:p-5 flex flex-col gap-3"
              >
                {profErr && (
                  <div data-account-error className={ERR_BOX}>
                    {profErr}
                  </div>
                )}
                <div className="grid sm:grid-cols-2 gap-3">
                  <div
                    className="flex flex-col gap-1 text-sm font-medium cat:text-gray-600"
                    data-geo-cascade
                  >
                    <span>{tr("account.location", "ទីតាំង")}</span>
                    <div className="grid sm:grid-cols-2 gap-3">
                      <select
                        data-geo="province"
                        disabled
                        aria-label="Province"
                        className={INPUT_PLAIN}
                      >
                        <option value="">Select Province</option>
                      </select>
                      <select
                        data-geo="district"
                        disabled
                        aria-label="District"
                        className={INPUT_PLAIN}
                      >
                        <option value="">Select District</option>
                      </select>
                      <select
                        data-geo="commune"
                        disabled
                        aria-label="Commune"
                        className={INPUT_PLAIN}
                      >
                        <option value="">Select Commune</option>
                      </select>
                      <select
                        name="village_id"
                        data-geo="village"
                        aria-label="Village"
                        defaultValue={vid}
                        className={INPUT_PLAIN}
                      >
                        <option value="">Select Village</option>
                        {vid !== "" && <option value={vid}>{villageName}</option>}
                      </select>
                    </div>
                  </div>
                  <label className={LABEL}>
                    <span>{tr("auth.su_name", "ឈ្មោះ")}</span>
                    <input
                      name="first_name"
                      required
                      defaultValue={first}
                      autoComplete="given-name"
                      className={INPUT}
                    />
                  </label>
                  <label className={LABEL}>
                    <span>{tr("auth.su_last_name", "ត្រកូល")}</span>
                    <input
                      name="last_name"
                      required
                      defaultValue={last}
                      autoComplete="family-name"
                      className={INPUT}
                    />
                  </label>
                  <label className={LABEL}>
                    <span>{tr("auth.label_username", "ឈ្មោះអ្នកប្រើ")}</span>
                    <input
                      name="username"
                      required
                      defaultValue={username}
                      autoComplete="username"
                      className={INPUT}
                    />
                  </label>
                  <label className={LABEL}>
                    <span>{tr("auth.su_email", "អ៊ីមែល")}</span>
                    <input
                      name="email"
                      type="email"
                      defaultValue={email}
                      autoComplete="email"
                      className={INPUT}
                    />
                  </label>
                  <label className={LABEL}>
                    <span>{tr("auth.su_phone", "លេខទូរស័ព្ទ")}</span>
                    <input
                      name="phone"
                      type="tel"
                      defaultValue={phone}
                      autoComplete="tel"
                      className={INPUT}
                    />
                  </label>
                  <label className={LABEL}>
                    <span>{tr("account.gender", "ភេទ")}</span>
                    <select name="gender" defaultValue={gender === 1 ? "MALE" : gender === 0 ? "FEMALE" : "NON"} className={INPUT}>
                      <option value="MALE">{tr("account.male", "ប្រុស")}</option>
                      <option value="FEMALE">{tr("account.female", "ស្រី")}</option>
                      <option value="NON">{tr("account.non", "ផ្សេង")}</option>
                    </select>
                  </label>
                </div>
                <label className={LABEL}>
                  <span>{tr("account.photo", "រូបថត")}</span>
                  <input
                    name="profile_pic"
                    type="file"
                    accept="image/png,image/jpeg,image/gif,image/webp"
                    className="w-full border cat:border-gray-300 cat:bg-gray-50 p-[0.35rem] text-sm cat:text-gray-600 file:cursor-pointer file:border-r file:border-y-0 file:border-l-0 cat:file:border-gray-300 cat:file:bg-gray-200 file:px-4 file:py-[0.45rem] file:pr-4 file:font-semibold cat:file:text-gray-700"
                  />
                </label>
                <div className="border-t cat:border-gray-300 pt-3 flex justify-end">
                  <button type="submit" className={BTN_PRIMARY}>
                    {tr("account.save", "រក្សាទុក")}
                  </button>
                </div>
              </form>
            </section>

            <section className="border cat:border-gray-300 cat:bg-gray-100 border-t-2! border-t-blue!">
              <div className={CARD_HEAD}>
                <div className="flex items-center gap-2 min-w-0">
                  <span className={BAR}></span>
                  <h2 className="text-base sm:text-lg font-extrabold truncate">
                    {tr("account.orders", "ប្រវត្តិការបញ្ជាទិញ")}
                  </h2>
                </div>
                <span className={CHIP_BLUE}>{orders.length}</span>
              </div>
              {orders.length === 0 ? (
                <div className="px-3 py-6 text-sm cat:text-gray-500 text-center flex flex-col items-center gap-3">
                  <span className="cat:text-gray-500">
                    <svg
                      width="24"
                      height="24"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="square"
                      aria-hidden="true"
                    >
                      <path d="M6 2h12l2 6v14H4V8l2-6Z" />
                      <path d="M4 8h16" />
                    </svg>
                  </span>
                  <span>{tr("account.no_orders", "មិនទាន់មានការបញ្ជាទិញនៅឡើយ")}</span>
                </div>
              ) : (
                <ul className="flex flex-col divide-y cat:divide-gray-300">
                  {orders.map((o) => (
                    <li
                      key={o.id}
                      data-account-order
                      className="px-3 sm:px-5 py-3 flex items-center justify-between gap-3 flex-wrap"
                    >
                      <div className="min-w-0 flex flex-col gap-0.5">
                        <a
                          href={`/order/${o.id}`}
                          className="text-base font-bold cat:text-blue hover:underline truncate"
                        >
                          {o.order_number ? String(o.order_number) : ""}
                        </a>
                        <span className="text-xs cat:text-gray-500">
                          {o.created_at ? String(o.created_at) : ""}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="tabular-nums tracking-[-0.01em] font-extrabold cat:text-gray-700">
                          {money(Number(o.total_amount ?? 0))}
                        </span>
                        <span className="inline-flex items-center gap-[0.35rem] border cat:border-gray-300 cat:bg-gray-100 px-2 py-1 text-xs font-bold leading-[1.2] cat:text-gray-600">
                          {statusLabel(tr, o.status ? String(o.status) : "")}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <div className="flex flex-col gap-4">
            <section className="border cat:border-gray-300 cat:bg-gray-100 border-t-2! border-t-blue!">
              <div className={SECTION_HEAD}>
                <span className={BAR}></span>
                <h2 className="text-base font-extrabold">
                  {tr("account.change_password", "ប្តូរពាក្យសម្ងាត់")}
                </h2>
              </div>
              <form
                method="POST"
                action="/account/password"
                data-password-form
                className="p-3 sm:p-4 flex flex-col gap-3"
              >
                {pwErr && (
                  <div data-password-error className={ERR_BOX}>
                    {pwErr}
                  </div>
                )}
                <label className={LABEL}>
                  <span>{tr("account.current_password", "ពាក្យសម្ងាត់បច្ចុប្បន្ន")}</span>
                  <input
                    name="current_password"
                    type="password"
                    required
                    autoComplete="current-password"
                    className={INPUT}
                  />
                </label>
                <label className={LABEL}>
                  <span>{tr("account.new_password", "ពាក្យសម្ងាត់ថ្មី")}</span>
                  <input
                    name="new_password"
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    className={INPUT}
                  />
                </label>
                <label className={LABEL}>
                  <span>{tr("account.confirm_password", "បញ្ជាក់ពាក្យសម្ងាត់")}</span>
                  <input
                    name="confirm_password"
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    className={INPUT}
                  />
                </label>
                <button type="submit" className={BTN_PRIMARY_W}>
                  {tr("account.save", "រក្សាទុក")}
                </button>
              </form>
            </section>

            <section className="border cat:border-gray-300 cat:bg-gray-100 border-t-2! border-t-red!">
              <div className="px-3 sm:px-5 py-3 sm:py-4 border-b cat:border-red/30 flex items-center gap-2">
                <span className="inline-block h-[1.05rem] w-1 shrink-0 bg-blue bg-red!"></span>
                <h2 className="text-base font-extrabold cat:text-red">
                  {tr("account.delete", "លុបគណនី")}
                </h2>
              </div>
              <form
                method="POST"
                action="/account/delete"
                data-account-delete-form
                className="p-3 sm:p-4 flex flex-col gap-3"
              >
                {delErr && (
                  <div data-account-delete-error className={ERR_BOX}>
                    {delErr}
                  </div>
                )}
                <p className="text-sm cat:text-gray-600">
                  {tr("account.delete_note", "សកម្មភាពនេះមិនអាចត្រឡប់វិញបានទេ")}
                </p>
                <label className={LABEL}>
                  <span>{tr("auth.label_password", "ពាក្យសម្ងាត់")}</span>
                  <input
                    name="password"
                    type="password"
                    required
                    autoComplete="current-password"
                    className={INPUT}
                  />
                </label>
                <button type="submit" className={BTN_RED_W}>
                  {tr("account.delete", "លុបគណនី")}
                </button>
              </form>
            </section>
          </div>
        </div>
      </div>
      <script
        type="application/json"
        data-geo-data
        dangerouslySetInnerHTML={{ __html: geoData.replace(/</g, "\\u003c") }}
      />
      <script src="/js/GeoCascade.js" defer />
    </>
  );
}
