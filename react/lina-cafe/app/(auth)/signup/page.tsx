/* eslint-disable @next/next/no-html-link-for-pages */
import { getI18n } from "@/app/lib/i18n";
import { firstGlyph, shopName } from "@/app/lib/shop";
import { signupAction } from "@/app/lib/actions";

// URL data (searchParams/params) awaits outside <Suspense> — opted into
// blocking navigations (Next 16 `instant = false`); the ~5ms server
// render matches webc_pos's per-request page build.
export const instant = false;

// GET /signup — split-brand account creation page (webc_pos render_signup +
// display/auth/signup.h.tt). Errors ride ?e=<key>.
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(v: string | string[] | undefined): string {
  if (Array.isArray(v)) return v[0] ?? "";
  return v ?? "";
}

const ERR_FALLBACKS: Record<string, string> = {
  su_err_fill: "សូមបំពេញព័ត៌មានទាំងអស់",
  su_err_short: "ពាក្យសម្ងាត់ត្រូវមានយ៉ាងតិច៦អក្ខរា",
  su_err_phone: "លេខទូរស័ព្ទនេះបានចុះឈ្មោះរួមហើយ",
  su_err_taken: "ឈ្មោះ អ៊ីមែល ឬលេខទូរស័ព្ទនេះបានប្រើរួមហើយ",
  su_err_sys: "មិនអាចបង្កើតគណនីបានទេ",
};

// Signup_Field table ported from src/auth/auth.c (input, tr key, Khmer
// fallback, type, autocomplete token, minlength, wide).
const FIELDS = [
  { name: "first_name", trk: "auth.su_name", def: "ឈ្មោះ", type: "text", ac: "given-name", min: 0, wide: false },
  { name: "last_name", trk: "auth.su_last_name", def: "ត្រកូល", type: "text", ac: "family-name", min: 0, wide: false },
  { name: "username", trk: "auth.label_username", def: "ឈ្មោះអ្នកប្រើ", type: "text", ac: "username", min: 0, wide: false },
  { name: "phone", trk: "auth.su_phone", def: "លេខទូរស័ព្ទ", type: "tel", ac: "tel", min: 0, wide: false },
  { name: "email", trk: "auth.su_email", def: "អ៊ីមែល", type: "email", ac: "email", min: 0, wide: true },
  { name: "password", trk: "auth.label_password", def: "ពាក្យសម្ងាត់", type: "password", ac: "new-password", min: 6, wide: true },
] as const;

const BTN_PRIMARY =
  "inline-flex items-center justify-center gap-[0.45rem] border font-semibold leading-[1.25] text-center no-underline whitespace-nowrap cursor-pointer transition-[filter,background-color,border-color,color,transform] duration-150 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:active:translate-y-0 border-blue bg-blue px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-50 hover:brightness-[0.92] px-[1.1rem]! py-[0.8rem]! text-base! w-full";
const INPUT =
  "border cat:border-gray-300 cat:bg-gray-50 px-3 py-[0.625rem] text-base leading-[1.35] cat:text-gray-700 transition-[border-color,box-shadow] duration-150 cat:placeholder:text-gray-500 focus:border-blue focus:outline-none focus:ring-1 focus:ring-blue focus:ring-inset w-full text-base";
const ASIDE =
  "relative overflow-hidden bg-[linear-gradient(140deg,var(--ctp-blue),var(--ctp-mauve)_62%,var(--ctp-peach))] cat:text-gray-50 [&>*]:relative [&>*]:z-[1] after:pointer-events-none after:absolute after:inset-0 after:content-[''] after:bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.08)_0_1px,transparent_1px_22px)] px-4 py-4 sm:px-8 sm:py-7 flex flex-col gap-5 md:min-h-screen md:justify-between";

export async function generateMetadata() {
  const { tr } = await getI18n();
  return { title: tr("auth.signup_title", "បង្កើតគណនីថ្មី") };
}

export default async function SignupPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const { tr } = await getI18n();
  const name = await shopName();

  const errKey = first(sp.e);
  const err = errKey && ERR_FALLBACKS[errKey] ? tr(`auth.${errKey}`, ERR_FALLBACKS[errKey]) : null;

  return (
    <div className="min-h-screen cat:bg-gray-50 grid content-start md:grid-cols-2">
      <aside className={ASIDE}>
        <div className="flex items-center justify-between gap-3">
          <a href="/" className="flex items-center gap-2 min-w-0 cat:text-gray-50">
            <span className="bg-none! bg-onbase! text-blue! w-9 h-9 inline-flex items-center justify-center font-extrabold text-lg shrink-0">
              {firstGlyph(name)}
            </span>
            <span className="font-extrabold text-lg leading-none truncate">{name}</span>
          </a>
          <a href="/login" className="text-sm opacity-85 hover:underline whitespace-nowrap">
            {tr("shop.signin_link", "ចូល")}
          </a>
        </div>
        <div className="hidden md:flex flex-col gap-4">
          <span className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] opacity-75">
            {tr("shop.footer", "POS · ហាងលក់រាយ")}
          </span>
          <h1 className="text-3xl lg:text-4xl font-extrabold leading-tight tracking-tight">
            {tr("auth.signup_title", "បង្កើតគណនីថ្មី")}
          </h1>
          <span className="w-14 h-1 bg-onbase/70"></span>
        </div>
        <div className="hidden md:flex items-center gap-2 text-xs text-[0.6875rem] font-bold uppercase tracking-[0.14em] opacity-70">
          <span className="w-8 h-px bg-onbase/60"></span>
          <span>{name}</span>
        </div>
      </aside>

      <div className="flex items-center justify-center px-4 py-6 sm:px-8 sm:py-10">
        <div className="w-full max-w-xl flex flex-col gap-4">
          <div className="md:hidden flex flex-col gap-1">
            <span className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] cat:text-gray-500">
              {tr("shop.footer", "POS · ហាងលក់រាយ")}
            </span>
            <h1 className="text-2xl font-extrabold tracking-tight">
              {tr("auth.signup_title", "បង្កើតគណនីថ្មី")}
            </h1>
          </div>

          <form
            action={signupAction}
            data-signup-form
            className="border cat:border-gray-300 cat:bg-gray-100 border-t-2! border-t-blue! w-full flex flex-col"
          >
            <div className="px-4 sm:px-5 py-4 border-b cat:border-gray-300 flex flex-col gap-1">
              <span className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] cat:text-blue">
                {tr("auth.signup_title", "បង្កើតគណនីថ្មី")}
              </span>
              <div className="text-xl font-extrabold">
                {tr("auth.signup_title", "បង្កើតគណនីថ្មី")}
              </div>
              <div className="text-sm cat:text-gray-500">
                {tr("auth.su_have", "មានគណនីហើយ? ចូល")}
              </div>
            </div>
            <div className="p-4 sm:p-5 flex flex-col gap-3">
              {err && (
                <div
                  data-signup-error
                  className="border-l-[3px] border-red bg-red/10 px-3 py-2.5 text-sm font-medium leading-[1.4] text-red"
                >
                  {err}
                </div>
              )}
              <div className="grid sm:grid-cols-2 gap-3">
                {FIELDS.map((f) => (
                  <label
                    key={f.name}
                    className={`flex flex-col gap-1 text-sm font-medium cat:text-gray-600${f.wide ? " sm:col-span-2" : ""}`}
                  >
                    <span>{tr(f.trk, f.def)}</span>
                    <input
                      name={f.name}
                      type={f.type}
                      autoComplete={f.ac}
                      required
                      minLength={f.min > 0 ? f.min : undefined}
                      className={INPUT}
                    />
                  </label>
                ))}
              </div>
              <button type="submit" className={BTN_PRIMARY}>
                {tr("auth.su_submit", "បង្កើតគណនី")}
                <span aria-hidden="true">→</span>
              </button>
              <div className="border-t cat:border-gray-300 pt-3 flex flex-col gap-2 text-sm">
                <a
                  href="/login"
                  className="text-blue no-underline hover:underline text-center font-semibold"
                >
                  {tr("auth.su_have", "មានគណនីហើយ? ចូល")}
                </a>
                <a href="/" className="text-center cat:text-gray-500 hover:underline">
                  {tr("auth.back", "ត្រឡប់ទៅហាង")}
                </a>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
