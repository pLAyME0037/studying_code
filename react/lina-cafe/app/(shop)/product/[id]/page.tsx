/* eslint-disable @next/next/no-html-link-for-pages */
/* eslint-disable @next/next/no-img-element */
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getI18n } from "@/app/lib/i18n";
import { getSessionUser } from "@/app/lib/auth";
import { money, firstGlyph, getProduct } from "@/app/lib/shop";
import { SHOP_ACT, shopActivity } from "@/app/lib/shop-activity";
import {
  cartAdd,
  cartBuyNow,
  postReview,
  toggleReviewLike,
} from "@/app/lib/actions";

// URL data (searchParams/params) awaits outside <Suspense> — opted into
// blocking navigations (Next 16 `instant = false`); the ~5ms server
// render matches webc_pos's per-request page build.
export const instant = false;

// GET /product/<id> - four sections: pictures (kind + name) / detail +
// transaction / reviews (thread + likes) + stats / related + recommendation
// (webc_pos serve_shop_product + display/shop/product.h.tt). All lists are
// bounded server-side; the gallery lightbox is the plain
// /js/ProductGallery.js DOM script (no client component).
type PageProps = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: PageProps) {
  const { id } = await params;
  const viewer = await getSessionUser();
  const p = getProduct(id, viewer ? viewer.id : "");
  // Thrown before the shell flushes: this is what turns a missing product
  // into a real 404 status (the page-level notFound only lands in the
  // streamed part, which commits 200 with the PPR shell already sent).
  if (!p) notFound();
  return { title: p.name };
}

const BTN =
  "inline-flex items-center justify-center gap-[0.45rem] border font-semibold leading-[1.25] text-center no-underline whitespace-nowrap cursor-pointer transition-[filter,background-color,border-color,color,transform] duration-150 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:active:translate-y-0";
const BTN_PRIMARY =
  "border-blue bg-blue px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-50 hover:brightness-[0.92]";
const BTN_NEUTRAL =
  "cat:border-gray-300 cat:bg-gray-100 px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-700 hover:border-blue hover:text-blue";
const BTN_SM = "px-[0.65rem]! py-[0.42rem]! text-[0.8125rem]!";
const BTN_GHOST =
  "border-transparent bg-transparent px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-600 cat:hover:bg-gray-300 cat:hover:text-gray-700";
const CHIP =
  "inline-flex items-center gap-[0.35rem] border cat:border-gray-300 cat:bg-gray-100 px-2 py-1 text-xs font-bold leading-[1.2] cat:text-gray-600 border-blue/35! bg-blue/10! text-blue!";
const INPUT =
  "border cat:border-gray-300 cat:bg-gray-50 px-3 py-[0.625rem] text-base leading-[1.35] cat:text-gray-700 transition-[border-color,box-shadow] duration-150 cat:placeholder:text-gray-500 focus:border-blue focus:outline-none focus:ring-1 focus:ring-blue focus:ring-inset";
const CARD =
  "transition-[border-color,transform,box-shadow] duration-200 hover:-translate-y-[3px] hover:border-blue hover:shadow-[0_12px_26px_rgba(0,0,0,0.08)] dark:hover:shadow-[0_12px_26px_rgba(0,0,0,0.38)] [&_img]:transition-transform [&_img]:duration-300 hover:[&_img]:scale-[1.04] motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:[&_img]:transition-none motion-reduce:hover:[&_img]:scale-100 cat:bg-gray-100 border cat:border-gray-300 flex flex-col overflow-hidden";
const LIKE_BTN =
  "inline-flex cursor-pointer items-center gap-[0.35rem] border cat:border-gray-300 cat:bg-gray-100 px-[0.65rem] py-[0.3rem] text-[0.8125rem] font-semibold leading-[1.2] cat:text-gray-600 transition-[border-color,color,background-color] duration-150 hover:border-blue hover:text-blue data-[liked=1]:border-blue data-[liked=1]:bg-blue data-[liked=1]:text-onbase";

function LikeButton({
  reviewId,
  liked,
  likes,
}: {
  reviewId: string;
  liked: boolean;
  likes: number;
}) {
  return (
    <form action={toggleReviewLike}>
      <input type="hidden" name="review_id" value={reviewId} />
      <button className={LIKE_BTN} data-liked={liked ? "1" : undefined}>
        ♥ {likes}
      </button>
    </form>
  );
}

export default async function ProductPage({ params }: PageProps) {
  // The VIEW activity write mints a visitor id (randomUUID); connection()
  // opts this request-time render out of cacheComponents prerendering.
  await connection();
  const { id } = await params;
  const { tr } = await getI18n();
  const viewer = await getSessionUser();
  const p = getProduct(id, viewer ? viewer.id : "");
  if (!p) notFound();

  await shopActivity(SHOP_ACT.VIEW, {
    product_id: p.id,
    product_name: p.name,
  });

  const stockI = Math.trunc(p.stock);
  const soldI = p.sold;
  const out = stockI <= 0;
  const avgS = p.ratingCount > 0 ? p.avgRating.toFixed(1) : "";
  const idS = p.id;

  // Labels (tr once, render plain).
  const tRatings = tr("shop.ratings", "ចំណាត់ថ្នាក់");
  const tComments = tr("shop.comments", "មតិ");
  const tSold = tr("shop.sold_count", "បានលក់");
  const tOut = tr("shop.out_of_stock", "អស់ពីរាក់");
  const tIn = tr("shop.in_stock", "នៅសល់: ");
  const tAdd = tr("shop.add_to_cart", "ដាក់ក្នុងរទេះ");
  const tPost = tr("shop.post_comment", "ផ្សាយ");

  const pics = p.pics;
  const roots = p.roots;
  const replies = p.replies;

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <div className="grid gap-3 sm:gap-4 items-start md:grid-cols-3">
        {pics.length > 0 && (
          <section
            id="product-pictures"
            className="border cat:border-gray-300 cat:bg-gray-100 p-3 flex flex-col gap-3"
            data-gallery
          >
            <div className="bg-linear-to-br from-blue/15 to-mauve/15 border cat:border-gray-300 overflow-hidden flex items-center justify-center">
              <img
                data-gallery-main
                src={pics[0].image}
                alt={pics[0].name}
                className="w-full h-64 sm:h-80 md:h-[26rem] object-contain cursor-zoom-in"
              />
            </div>
            <div className="grid grid-cols-4 gap-2">
              {pics.map((pic, i) => (
                <button
                  key={i}
                  type="button"
                  data-gallery-thumb
                  data-full={pic.image}
                  className="transition-colors duration-150 hover:border-blue [&_img]:transition-transform [&_img]:duration-200 hover:[&_img]:scale-[1.03] motion-reduce:[&_img]:transition-none motion-reduce:hover:[&_img]:scale-100 cat:bg-gray-100 border cat:border-gray-300 text-left flex flex-col overflow-hidden"
                  aria-label={pic.name}
                >
                  <img
                    src={pic.image}
                    alt={pic.name}
                    className="w-full h-16 sm:h-20 object-cover pointer-events-none"
                  />
                  <span className="px-1.5 py-1.5 text-xs flex flex-col items-start gap-1 min-w-0">
                    <span className={`${CHIP} shrink-0`}>{pic.kind}</span>
                    <span className="w-full text-[10px] leading-snug cat:text-gray-500 line-clamp-2">
                      {pic.name}
                    </span>
                  </span>
                </button>
              ))}
            </div>
            <dialog
              id="gallery-lightbox"
              className="backdrop:bg-black/70 cat:bg-gray-100 border cat:border-gray-300 p-2 w-[92vw] max-w-3xl backdrop:bg-black/70"
            >
              <div className="flex items-center justify-between gap-2 pb-2">
                <button
                  type="button"
                  data-gallery-prev
                  className={`${BTN} ${BTN_NEUTRAL} ${BTN_SM}`}
                  aria-label="previous"
                >
                  ‹
                </button>
                <span
                  data-gallery-caption
                  className="text-sm cat:text-gray-500 truncate flex-1"
                />
                <button
                  type="button"
                  data-gallery-next
                  className={`${BTN} ${BTN_NEUTRAL} ${BTN_SM}`}
                  aria-label="next"
                >
                  ›
                </button>
                <button
                  type="button"
                  data-gallery-close
                  className={`${BTN} ${BTN_GHOST} ${BTN_SM} cat:text-red`}
                  aria-label="close"
                >
                  ×
                </button>
              </div>
              <img
                data-gallery-zoom
                src={pics[0].image}
                alt=""
                className="w-full max-h-[75vh] object-contain cat:bg-gray-200"
              />
            </dialog>
          </section>
        )}

        <section
          id="product-detail"
          className="border cat:border-gray-300 cat:bg-gray-100 border-t-2! border-t-blue! p-4 sm:p-5 flex flex-col gap-4"
        >
          <a
            href="/"
            className="inline-flex items-center gap-[0.35rem] text-[0.8125rem] font-semibold text-blue no-underline hover:underline self-start"
          >
            {tr("shop.back_list", "« ត្រឡប់ទៅបញ្ជីផលិតផល")}
          </a>
          {pics.length === 0 && (
            <div className="bg-linear-to-br from-blue/15 to-mauve/15 border cat:border-gray-300 h-44 flex items-center justify-center cat:text-blue font-extrabold text-5xl">
              {firstGlyph(p.name)}
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <div className="text-xs cat:text-gray-500 font-bold tracking-wide uppercase">
              SKU: {p.sku} · {p.cat}
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold leading-tight tracking-tight">
              {p.name}
            </h1>
          </div>
          {p.ratingCount > 0 && (
            <div className="flex items-center gap-2 flex-wrap text-sm cat:text-gray-500">
              <span className={CHIP}>
                <span className="cat:text-blue font-semibold">★ {avgS}</span>
              </span>
              <span>·</span>
              <span>
                {p.ratingCount} {tRatings}
              </span>
              <span>·</span>
              <span>
                {p.commentCount} {tComments}
              </span>
            </div>
          )}
          <div className="flex items-end justify-between gap-3 flex-wrap border-t cat:border-gray-300 pt-4">
            <div className="tabular-nums tracking-[-0.01em] text-3xl sm:text-4xl font-extrabold cat:text-blue leading-none">
              {money(p.price)}
            </div>
            <span className="text-sm cat:text-gray-500">
              {soldI} {tSold}
            </span>
          </div>
          <div
            className={`text-sm font-semibold flex items-center gap-2 ${
              out ? "cat:text-red" : "cat:text-green"
            }`}
          >
            <span
              className={`w-2 h-2 inline-block shrink-0 ${
                out ? "cat:bg-red" : "cat:bg-green"
              }`}
            ></span>
            {out ? tOut : tIn + String(stockI)}
          </div>
          {out ? (
            <div className="border-l-[3px] border-red bg-red/10 px-3 py-2.5 text-sm font-medium leading-[1.4] text-red">
              {tr("shop.out_notice", "ផលិតផលនេះអស់ពីរាក់")}
            </div>
          ) : (
            <div className="border cat:border-gray-300 cat:bg-gray-50 p-3 flex flex-col gap-2">
              <div className="flex flex-col sm:flex-row gap-2">
                <form
                  action={cartAdd}
                  className="flex items-stretch gap-2 flex-1 min-w-0"
                >
                  <input type="hidden" name="product_id" value={idS} />
                  <input
                    type="hidden"
                    name="redirect"
                    value={`/product/${idS}`}
                  />
                  <input
                    type="number"
                    name="qty"
                    defaultValue="1"
                    min="1"
                    max={stockI}
                    aria-label="Quantity"
                    className={`${INPUT} w-20 px-[0.4rem]! text-center font-bold`}
                  />
                  <button className={`${BTN} ${BTN_PRIMARY} flex-1`}>
                    {tAdd}
                  </button>
                </form>
                <form action={cartBuyNow} className="flex flex-1 sm:flex-none">
                  <input type="hidden" name="product_id" value={idS} />
                  <button
                    className={`${BTN} border-mauve bg-mauve px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-50 hover:brightness-[0.92] flex-1`}
                  >
                    {tr("shop.buy_now", "ទិញឥឡូវនេះ")}
                  </button>
                </form>
              </div>
            </div>
          )}
        </section>

        <section
          id="user-stats"
          className="border cat:border-gray-300 cat:bg-gray-100 p-4 sm:p-5 flex flex-col gap-4"
        >
          <div className="flex items-center gap-2">
            <span className="inline-block h-[1.05rem] w-1 shrink-0 bg-blue"></span>
            <h2 className="text-base font-extrabold">
              {tr("shop.user_stats", "មតិអ្នកប្រើប្រាស់")}
            </h2>
          </div>
          {p.ratingCount > 0 && (
            <>
              <div className="flex items-end gap-3">
                <span className="tabular-nums tracking-[-0.01em] text-4xl font-extrabold cat:text-blue leading-none">
                  ★ {avgS}
                </span>
                <span className="text-sm cat:text-gray-500">
                  {p.ratingCount} {tRatings}
                </span>
              </div>
              <div className="flex flex-col gap-2">
                {[5, 4, 3, 2, 1].map((s) => {
                  const count = p.starCount[s];
                  const spct = Math.trunc((count * 100) / p.ratingCount);
                  return (
                    <div
                      key={s}
                      className="flex items-center gap-2 text-sm"
                      data-star-bar={s}
                    >
                      <span className="w-10 text-right shrink-0">{s} ★</span>
                      <div className="flex-1 h-2 cat:bg-gray-300 overflow-hidden">
                        <div
                          className="h-2 bg-linear-to-r from-blue to-mauve"
                          style={{ width: `${spct}%` }}
                        />
                      </div>
                      <span className="w-8 text-right cat:text-gray-500 shrink-0">
                        {count}
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          )}
          <div className="text-sm cat:text-gray-500 border-t cat:border-gray-300 pt-3 flex flex-wrap items-center gap-2">
            <span>
              {p.commentCount} {tComments}
            </span>
            <span>·</span>
            <span>
              {soldI} {tSold}
            </span>
          </div>
        </section>
      </div>

      <section
        id="product-reviews"
        className="border cat:border-gray-300 cat:bg-gray-100 p-4 sm:p-6 flex flex-col gap-5"
      >
        <div className="flex items-center justify-between gap-3 flex-wrap border-b cat:border-gray-300 pb-3">
          <div className="flex items-center gap-2">
            <span className="inline-block h-[1.05rem] w-1 shrink-0 bg-blue"></span>
            <h2 className="text-lg sm:text-xl font-extrabold">
              {tr("shop.reviews", "មតិយោបល់")}{" "}
              <span className="text-sm font-medium cat:text-gray-500">
                ({p.commentCount})
              </span>
            </h2>
          </div>
        </div>

        {viewer !== null ? (
          <form
            action={postReview}
            className="border cat:border-gray-300 cat:bg-gray-50 p-3 flex flex-col gap-3"
          >
            <input type="hidden" name="product_id" value={idS} />
            <div className="flex items-center gap-2 text-sm font-semibold cat:text-gray-700">
              <span className="inline-flex shrink-0 items-center justify-center border border-blue/30 bg-blue/10 font-bold text-blue w-7 h-7 text-xs">
                {firstGlyph(viewer.name || viewer.id)}
              </span>
              <span className="truncate">{viewer.name || viewer.id}</span>
            </div>
            <textarea
              name="body"
              rows={3}
              maxLength={1000}
              required
              placeholder={tr("shop.write_comment", "សរសេរមតិរបស់អ្នក...")}
              className={`${INPUT} min-h-20 resize-y w-full text-base`}
            />
            <div className="flex items-center gap-2 flex-wrap">
              <select name="rating" className={`${INPUT} cat:bg-gray-50`}>
                <option value="">
                  {tr("shop.no_rating", "គ្មានចំណាត់ថ្នាក់")}
                </option>
                {[1, 2, 3, 4, 5].map((rr) => (
                  <option key={rr} value={rr}>
                    {rr} ★
                  </option>
                ))}
              </select>
              <button className={`${BTN} ${BTN_PRIMARY}`}>{tPost}</button>
            </div>
          </form>
        ) : (
          <a
            href={`/login?next=/product/${idS}`}
            className="hover:bg-blue/10 border cat:border-blue/40 cat:bg-blue/5 px-3 py-3 flex items-center justify-between gap-3 text-sm font-semibold cat:text-blue"
          >
            <span>
              {tr(
                "shop.login_to_comment",
                "ចូលគណនីដើម្បីផ្សាយមតិ និង LIKE",
              )}
            </span>
            <span aria-hidden="true">→</span>
          </a>
        )}

        {p.commentCount === 0 && (
          <div className="border-dashed border border-dashed cat:border-gray-300 cat:bg-gray-50 p-6 text-sm cat:text-gray-500 text-center">
            {tr("shop.no_comments", "មិនទាន់មានមតិនៅឡើយ")}
          </div>
        )}

        {roots.map((rv) => {
          const star = rv.rating > 0 ? `★ ${rv.rating.toFixed(0)}` : "";
          return (
            <article
              key={rv.id}
              className="border-t cat:border-gray-300 pt-3"
              data-review-id={rv.id}
            >
              <div className="flex flex-col gap-2.5">
                <div className="flex items-start gap-3">
                  <span className="inline-flex shrink-0 items-center justify-center border border-blue/30 bg-blue/10 font-bold text-blue w-9 h-9 text-sm">
                    {firstGlyph(rv.user)}
                  </span>
                  <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-base">{rv.user}</span>
                      {star && <span className={CHIP}>{star}</span>}
                    </div>
                    <span className="text-xs cat:text-gray-500">{rv.when}</span>
                  </div>
                </div>
                <div className="text-base whitespace-pre-line leading-relaxed">
                  {rv.body}
                </div>
                <div className="flex items-center gap-3 flex-wrap">
                  <LikeButton
                    reviewId={rv.id}
                    liked={rv.liked}
                    likes={rv.likes}
                  />
                  {viewer !== null && (
                    <details className="text-sm">
                      <summary className="cat:text-blue font-semibold cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                        {tr("shop.reply", "ឆ្លើយតប")}
                      </summary>
                      <form
                        action={postReview}
                        className="flex flex-col gap-2 pt-2 max-w-2xl"
                      >
                        <input type="hidden" name="product_id" value={idS} />
                        <input type="hidden" name="parent_id" value={rv.id} />
                        <textarea
                          name="body"
                          rows={2}
                          maxLength={1000}
                          required
                          placeholder={tr("shop.write_reply", "ឆ្លើយតប...")}
                          className={`${INPUT} min-h-20 resize-y w-full text-base`}
                        />
                        <button
                          className={`${BTN} ${BTN_PRIMARY} ${BTN_SM} self-start`}
                        >
                          {tPost}
                        </button>
                      </form>
                    </details>
                  )}
                </div>

                {replies
                  .filter((rp) => rp.parent === rv.id)
                  .map((rp) => (
                    <article
                      key={rp.id}
                      className="border-l-2 cat:border-blue/30 pl-3 pt-3 flex flex-col gap-2"
                      data-review-id={rp.id}
                    >
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="inline-flex shrink-0 items-center justify-center border border-blue/30 bg-blue/10 font-bold text-blue w-7 h-7 text-xs">
                          {firstGlyph(rp.user)}
                        </span>
                        <span className="font-semibold text-sm">{rp.user}</span>
                        <span className="text-xs cat:text-gray-500">
                          {rp.when}
                        </span>
                      </div>
                      <div className="text-base whitespace-pre-line leading-relaxed">
                        {rp.body}
                      </div>
                      <LikeButton
                        reviewId={rp.id}
                        liked={rp.liked}
                        likes={rp.likes}
                      />
                    </article>
                  ))}
              </div>
            </article>
          );
        })}
      </section>

      <section id="product-related" className="flex flex-col gap-4 sm:gap-5">
        <div className="border cat:border-gray-300 cat:bg-gray-100 p-4 sm:p-5 flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <span className="inline-block h-[1.05rem] w-1 shrink-0 bg-blue"></span>
            <h2 className="text-lg font-extrabold">
              {tr("shop.related", "ផលិតផលទាក់ទង")}
            </h2>
          </div>
          {p.related.length === 0 ? (
            <div className="text-sm cat:text-gray-500">
              {tr("shop.no_related", "មិនមានផលិតផលទាក់ទង")}
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
              {p.related.map((c) => (
                <a key={c.id} href={`/product/${c.id}`} className={CARD}>
                  {c.image ? (
                    <div className="bg-linear-to-br from-blue/15 to-mauve/15 overflow-hidden">
                      <img
                        src={c.image}
                        alt={c.name}
                        loading="lazy"
                        className="w-full h-36 sm:h-44 object-cover"
                      />
                    </div>
                  ) : (
                    <div className="bg-linear-to-br from-blue/15 to-mauve/15 w-full h-36 sm:h-44 flex items-center justify-center cat:text-blue font-extrabold text-4xl">
                      {firstGlyph(c.name)}
                    </div>
                  )}
                  <div className="p-3 flex flex-col gap-1 flex-1">
                    <span className="font-semibold text-sm sm:text-base leading-snug line-clamp-2">
                      {c.name}
                    </span>
                    <span className="tabular-nums tracking-[-0.01em] text-base sm:text-lg font-extrabold cat:text-blue">
                      {money(c.price)}
                    </span>
                  </div>
                </a>
              ))}
            </div>
          )}
        </div>

        <div className="border cat:border-gray-300 cat:bg-gray-100 p-4 sm:p-5 flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <span className="inline-block h-[1.05rem] w-1 shrink-0 bg-blue"></span>
            <h2 className="text-lg font-extrabold">
              {tr("shop.recommended", "ផលិតផលដែលគេទិញច្រើន")}
            </h2>
          </div>
          {p.recommend.length === 0 ? (
            <div className="text-sm cat:text-gray-500">
              {tr("shop.no_recommended", "មិនទាន់មានទិន្នន័យ")}
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
              {p.recommend.map((c) => (
                <a key={c.id} href={`/product/${c.id}`} className={CARD}>
                  {c.image ? (
                    <div className="bg-linear-to-br from-blue/15 to-mauve/15 overflow-hidden">
                      <img
                        src={c.image}
                        alt={c.name}
                        loading="lazy"
                        className="w-full h-36 sm:h-44 object-cover"
                      />
                    </div>
                  ) : (
                    <div className="bg-linear-to-br from-blue/15 to-mauve/15 w-full h-36 sm:h-44 flex items-center justify-center cat:text-blue font-extrabold text-4xl">
                      {firstGlyph(c.name)}
                    </div>
                  )}
                  <div className="p-3 flex flex-col gap-1 flex-1">
                    <span className="font-semibold text-sm sm:text-base leading-snug line-clamp-2">
                      {c.name}
                    </span>
                    <span className="tabular-nums tracking-[-0.01em] text-base sm:text-lg font-extrabold cat:text-blue">
                      {money(c.price)}
                    </span>
                    <span className="text-xs cat:text-gray-500">
                      {c.sold} {tSold}
                    </span>
                  </div>
                </a>
              ))}
            </div>
          )}
        </div>
      </section>

      {pics.length > 0 && <script src="/js/ProductGallery.js" defer />}
    </div>
  );
}
