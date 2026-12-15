// Sign-in for the weekly performance pages. Supabase Auth issues the session (magic link);
// public.report_access says which markets each email may see. Everything goes through the
// service key on the server, so no database key ever reaches the browser.
// Requires Netlify env vars: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.

export const MARKETS = ["london", "hk", "usa", "dubai", "paris"];

export function env() {
  const url = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new HttpError(500, "Server not configured: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  return { url, key };
}

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    // Per-user data: never cached by the CDN or shared between viewers.
    headers: { "content-type": "application/json", "cache-control": "private, no-store" },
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

// The signed-in viewer and their access row, or an HttpError (401 not signed in, 403 no access).
export async function viewer(req) {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") || "");
  if (!m) throw new HttpError(401, "Sign in to see this report.");
  const { url, key } = env();
  const res = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${m[1]}` } });
  if (!res.ok) throw new HttpError(401, "Your sign-in has expired. Sign in again.");
  const user = await res.json();
  const email = String(user.email || "").toLowerCase();
  const r = await sb(`/rest/v1/report_access?email=eq.${encodeURIComponent(email)}&select=email,markets,is_admin`);
  const row = r.ok && Array.isArray(r.data) ? r.data[0] : null;
  if (!row) throw new HttpError(403, `${email} has no access to these reports. Ask Ben to add you.`);
  return { email, markets: row.is_admin ? MARKETS : row.markets.filter(x => MARKETS.includes(x)), is_admin: row.is_admin };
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
