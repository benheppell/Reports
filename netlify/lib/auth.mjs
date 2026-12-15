// Sign-in for every Aqua report. Supabase Auth issues the session (emailed link); the session is
// kept in HttpOnly cookies set by report-auth, so pages and data feeds need no token handling.
// public.report_access says which markets each email may see:
//   markets  e.g. {london,hk}; '*' means every market, including any added later
//   is_admin every market, plus managing access at /pipeline/access/
// Everything runs with the service key on the server; no database key reaches the browser.
// Requires Netlify env vars: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.

export const MARKETS = ["london", "hk", "usa", "dubai", "paris"];
export const AT = "aqua_at", RT = "aqua_rt";

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function env() {
  const url = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new HttpError(500, "Server not configured: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  return { url, key };
}

export const json = (obj, status = 200, headers = {}) =>
  new Response(JSON.stringify(obj), {
    status,
    // Per-viewer data: the browser may keep it briefly, the CDN never shares it.
    headers: { "content-type": "application/json", "cache-control": "private, no-store", ...headers },
  });

export async function sb(path, { method = "GET", body, headers = {} } = {}) {
  const { url, key } = env();
  const res = await fetch(url + path, {
    method,
    headers: { apikey: key, Authorization: `Bearer ${key}`, "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { ok: res.ok, status: res.status, data };
}

export function cookies(req) {
  const out = {};
  for (const part of (req.headers.get("cookie") || "").split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i)] = decodeURIComponent(part.slice(i + 1));
  }
  return out;
}

export function sessionCookies(s) {
  const base = "Path=/; HttpOnly; Secure; SameSite=Lax";
  if (!s) return [`${AT}=; ${base}; Max-Age=0`, `${RT}=; ${base}; Max-Age=0`];
  return [`${AT}=${encodeURIComponent(s.access_token)}; ${base}; Max-Age=${60 * 60 * 24 * 30}`,
          `${RT}=${encodeURIComponent(s.refresh_token)}; ${base}; Max-Age=${60 * 60 * 24 * 30}`];
}

// Who the access token belongs to, or null.
export async function userFor(token) {
  if (!token) return null;
  const { url, key } = env();
  const res = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const u = await res.json();
  return u && u.email ? String(u.email).toLowerCase() : null;
}

export async function refresh(refresh_token) {
  if (!refresh_token) return null;
  const r = await sb("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token } });
  return r.ok && r.data && r.data.access_token ? r.data : null;
}

export async function access(email) {
  const r = await sb(`/rest/v1/report_access?email=eq.${encodeURIComponent(email)}&select=email,markets,is_admin`);
  const row = r.ok && Array.isArray(r.data) ? r.data[0] : null;
  if (!row) return null;
  const all = row.is_admin || (row.markets || []).includes("*");
  return { email, all, is_admin: !!row.is_admin,
           markets: all ? MARKETS : (row.markets || []).filter(x => MARKETS.includes(x)) };
}

// The signed-in viewer from the session cookie (or a bearer token), refreshing an expired access
// token. Returns { viewer, setCookies }. Throws 401 when not signed in, 403 when not on the list.
export async function viewer(req) {
  const c = cookies(req);
  const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") || "");
  let email = await userFor(bearer ? bearer[1] : c[AT]);
  let setCookies = [];
  if (!email && !bearer && c[RT]) {
    const s = await refresh(c[RT]);
    if (s) { email = await userFor(s.access_token); setCookies = sessionCookies(s); }
  }
  if (!email) throw new HttpError(401, "Sign in to see this report.");
  const v = await access(email);
  if (!v) throw new HttpError(403, `${email} has no access to these reports. Ask Ben to add you.`);
  return { viewer: v, setCookies };
}

function withCookies(res, setCookies) {
  if (!setCookies.length) return res;
  const h = new Headers(res.headers);
  for (const c of setCookies) h.append("set-cookie", c);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

// Wraps a data feed: the viewer must be signed in and allowed the market marketOf(req) returns
// (null: any signed-in viewer). The handler gets (req, viewer).
export function guard(marketOf, handler) {
  return async (req, context) => {
    try {
      const { viewer: v, setCookies } = await viewer(req);
      const m = marketOf(req);
      if (m && !v.markets.includes(m)) throw new HttpError(403, `${v.email} does not have access to this market.`);
      const res = await handler(req, v, context);
      return withCookies(res, setCookies);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, status: e.status }, e.status);
      return json({ error: `Upstream error: ${String(e).slice(0, 300)}` }, 502);
    }
  };
}

export function wrap(fn) {
  return async (req) => {
    try { return await fn(req); }
    catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, status: e.status }, e.status);
      return json({ error: `Upstream error: ${String(e).slice(0, 300)}` }, 502);
    }
  };
}
