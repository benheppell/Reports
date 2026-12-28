// Sign-in gate in front of every Aqua report page. Runs before the CDN on each request.
//   not signed in                      -> /signin/?next=<path>
//   signed in, market not on the list  -> a "no access" page
// The market comes from the path: /london/..., /london-pace-tracker, /ads/london/, /pipeline/london/.
// Shared pages (home, /pipeline/, /pipeline/access/) need any signed-in viewer; the data feeds under
// /.netlify/functions check access themselves (netlify/lib/auth.mjs), so they are not gated here.
// Access is public.report_access: markets per email, '*' or is_admin for every market.

const MARKETS = ["london", "hk", "usa", "dubai", "paris"];
const AT = "aqua_at", RT = "aqua_rt", TTL = 60_000;
const cache = new Map(); // short-lived: token -> email, email -> access

const env = () => ({
  url: (Netlify.env.get("SUPABASE_URL") || "").replace(/\/$/, ""),
  key: Netlify.env.get("SUPABASE_SERVICE_ROLE_KEY"),
});

function memo(k, v) {
  if (v !== undefined) { cache.set(k, { v, t: Date.now() }); return v; }
  const e = cache.get(k);
  return e && Date.now() - e.t < TTL ? e.v : undefined;
}

function marketOf(path) {
  const seg = path.split("/").filter(Boolean);
  if (!seg.length) return null;
  if ((seg[0] === "ads" || seg[0] === "pipeline") && MARKETS.includes(seg[1])) return seg[1];
  const head = seg[0].split("-")[0];
  return MARKETS.includes(head) ? head : null;
}

function cookies(req) {
  const out = {};
  for (const p of (req.headers.get("cookie") || "").split(/;\s*/)) {
    const i = p.indexOf("=");
    if (i > 0) out[p.slice(0, i)] = decodeURIComponent(p.slice(i + 1));
  }
  return out;
}

async function emailFor(token) {
  if (!token) return null;
  const hit = memo("t:" + token);
  if (hit !== undefined) return hit;
  const { url, key } = env();
  const r = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` } });
  const email = r.ok ? String((await r.json()).email || "").toLowerCase() || null : null;
  return email ? memo("t:" + token, email) : null;
}

async function accessFor(email) {
  const hit = memo("a:" + email);
  if (hit !== undefined) return hit;
  const { url, key } = env();
  const r = await fetch(`${url}/rest/v1/report_access?email=eq.${encodeURIComponent(email)}&select=markets,is_admin`,
    { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  const row = r.ok ? (await r.json())[0] : null;
  const v = row ? { all: row.is_admin || (row.markets || []).includes("*"), markets: row.markets || [] } : null;
  return memo("a:" + email, v);
}

async function refresh(rt) {
  const { url, key } = env();
  const r = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST", headers: { apikey: key, "content-type": "application/json" },
    body: JSON.stringify({ refresh_token: rt }) });
  return r.ok ? await r.json() : null;
}

const base = "Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000";

const page = (status, title, body) => new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0;padding:48px 20px;font:15px/1.55 -apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#111827}
.w{max-width:520px;margin:0 auto}h1{font-size:22px;margin:0 0 8px}p{color:#6b7280}a{color:#2563eb;text-decoration:none}</style></head>
<body><div class="w"><h1>${title}</h1>${body}</div></body></html>`,
  { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" } });

// The cohort app has its own password login. When it holds no session yet, send the viewer
// (already signed in here) to cohort-sso, which hands the app a session for the same email.
// sessionStorage stops a loop if that fails: the app's own login then shows as before.
const SSO = `<script>(function(){try{if(location.hash.indexOf("access_token")<0&&!localStorage.getItem("supabase.auth.token")&&!sessionStorage.getItem("aqua_sso")){sessionStorage.setItem("aqua_sso","1");location.replace("/.netlify/functions/cohort-sso")}}catch(e){}})()</script>`;

async function withCohortSso(res) {
  const html = await res.text();
  const out = html.includes("<head>") ? html.replace("<head>", "<head>" + SSO) : SSO + html;
  const h = new Headers(res.headers);
  h.delete("content-length"); h.delete("content-encoding"); h.delete("etag");
  return new Response(out, { status: res.status, headers: h });
}

export default async (req, context) => {
  const url = new URL(req.url);
  const c = cookies(req);
  let email = await emailFor(c[AT]);
  let fresh = null;
  if (!email && c[RT]) {
    fresh = await refresh(c[RT]);
    if (fresh) email = await emailFor(fresh.access_token);
  }
  if (!email) {
    const next = encodeURIComponent(url.pathname + url.search);
    return new Response(null, { status: 302, headers: { location: `/signin/?next=${next}`, "cache-control": "no-store" } });
  }
  const a = await accessFor(email);
  const m = marketOf(url.pathname);
  let res;
  if (!a) {
    res = page(403, "No access", `<p>${email} is signed in but has no access to these reports. Ask Ben to add you.</p>
      <p><a href="/signin/?signout=1">Sign out</a></p>`);
  } else if (m && !a.all && !a.markets.includes(m)) {
    res = page(403, "No access to this market", `<p>${email} does not have access to ${m === "hk" ? "Hong Kong" : m === "usa" ? "USA" : m[0].toUpperCase() + m.slice(1)} reports.</p>
      <p><a href="/">Your reports</a> &middot; <a href="/signin/?signout=1">Sign out</a></p>`);
  } else {
    res = await context.next();
    // Gated pages are per viewer; keep shared caches out of it.
    res = new Response(res.body, res);
    res.headers.set("cache-control", "private, no-store");
    if (url.pathname.startsWith("/london/cohort") && (res.headers.get("content-type") || "").includes("text/html")) {
      res = await withCohortSso(res);
    }
  }
  if (fresh) {
    res.headers.append("set-cookie", `${AT}=${encodeURIComponent(fresh.access_token)}; ${base}`);
    res.headers.append("set-cookie", `${RT}=${encodeURIComponent(fresh.refresh_token)}; ${base}`);
  }
  return res;
};

export const config = {
  path: "/*",
  excludedPath: ["/signin", "/signin/*", "/.netlify/*", "/manifest.json", "/favicon.ico", "/*.png", "/*.svg", "/*.webmanifest"],
};
