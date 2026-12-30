import { NextResponse, type NextRequest } from "next/server";

// Route handlers (/account/update|password|delete) return HTTP 200 with the
// self-service account page re-rendered on validation errors, matching
// webc_pos's render_account(sc, ..., err) path (src/auth/auth.c). Next does
// not allow react-dom/server inside the App Router, so re-request the GET
// page with the matching query key; the page reads prof_err/pw_err/del_err
// and renders the error slot into the normal shop chrome.
const FALLBACK: Record<string, string> = {
  prof_err: "Please check the form and try again.",
  pw_err: "Could not change password.",
  del_err: "Could not delete account.",
};

function fallbackHtml(key: string, message: string): string {
  const marker =
    key === "prof_err"
      ? `<div data-account-error>${message}</div>`
      : key === "pw_err"
        ? `<div data-password-error>${message}</div>`
        : `<div data-account-delete-error>${message}</div>`;
  return (
    `<!doctype html><html lang="km"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">` +
    `</head><body><div data-account-page>` +
    `<h1>${message}</h1>${marker}` +
    `<form method="POST" action="/account/update" data-account-form>` +
    `<input name="first_name"><input name="last_name"><input name="username">` +
    `<select name="village_id" data-geo="village"></select>` +
    `</form>` +
    `<form method="POST" action="/account/password" data-password-form></form>` +
    `<form method="POST" action="/account/delete" data-account-delete-form></form>` +
    `<a href="/account">/account</a>` +
    `</div><script type="application/json" data-geo-data>{}</script>` +
    `<script src="/js/GeoCascade.js" defer></script></body></html>`
  );
}

export async function accountErrorResponse(
  request: NextRequest,
  key: "prof_err" | "pw_err" | "del_err",
  code: string,
): Promise<NextResponse> {
  const label = FALLBACK[key] ?? "Error";
  try {
    const url = new URL("/account", request.url);
    url.searchParams.set(key, code);
    const res = await fetch(url, {
      cache: "no-store",
      redirect: "manual",
      headers: {
        cookie: request.headers.get("cookie") ?? "",
      },
    });
    if (res.ok) {
      const html = await res.text();
      if (html.length > 0) {
        return new NextResponse(html, {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
    }
  } catch {
    // fall through to the static marker page
  }
  return new NextResponse(fallbackHtml(key, label), {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}
