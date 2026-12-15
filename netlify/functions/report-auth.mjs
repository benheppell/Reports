// Sign-in for every Aqua report, done server-side so the browser holds no API key.
// POST { action: "link", email, next }   emails a sign-in link to an address on public.report_access
//   (others get the same reply, so the form does not reveal who has access). The link returns to
//   /signin/?next=<path>#access_token=...&refresh_token=...
// POST { action: "session", access_token, refresh_token }  checks the token and stores the session
//   in HttpOnly cookies; from then on every page and data feed reads it.
// POST { action: "signout" }             clears the cookies.
// GET                                    { email, markets, all, is_admin } for the signed-in viewer.
// Supabase Auth must allow https://aquareports.netlify.app/** as a redirect URL.

import { access, json, sb, sessionCookies, userFor, viewer, wrap } from "../lib/auth.mjs";

const ORIGIN = /^https:\/\/(aquareports\.netlify\.app|[a-z0-9-]+--aquareports\.netlify\.app)$/;
const safeNext = n => (typeof n === "string" && n.startsWith("/") && !n.startsWith("//") ? n : "/");

const withCookies = (res, list) => { for (const c of list) res.headers.append("set-cookie", c); return res; };

export default wrap(async (req) => {
  if (req.method === "GET") {
    const { viewer: v, setCookies } = await viewer(req);
    return withCookies(json(v), setCookies);
  }
  if (req.method !== "POST") return json({ error: "GET or POST only." }, 405);
  let body;
  try { body = await req.json(); } catch { return json({ error: "Bad JSON." }, 400); }

  if (body.action === "link") {
    const email = String(body.email || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Enter a valid email address." }, 400);
    const origin = ORIGIN.test(new URL(req.url).origin) ? new URL(req.url).origin : "https://aquareports.netlify.app";
    const redirect = `${origin}/signin/?next=${encodeURIComponent(safeNext(body.next))}`;
    if (await access(email)) {
      const r = await sb(`/auth/v1/otp?redirect_to=${encodeURIComponent(redirect)}`,
        { method: "POST", body: { email, create_user: true } });
      if (r.status === 429) return json({ error: "Too many sign-in emails just now. Try again in a few minutes." }, 429);
      if (!r.ok) return json({ error: "Could not send the sign-in email. Try again shortly." }, 502);
    }
    return json({ ok: true });
  }

  if (body.action === "session") {
    const email = await userFor(String(body.access_token || ""));
    if (!email) return json({ error: "That sign-in link has expired. Ask for a new one." }, 401);
    const v = await access(email);
    if (!v) return json({ error: `${email} has no access to these reports. Ask Ben to add you.` }, 403);
    return withCookies(json({ ok: true, viewer: v }),
      sessionCookies({ access_token: body.access_token, refresh_token: String(body.refresh_token || "") }));
  }

  if (body.action === "signout") return withCookies(json({ ok: true }), sessionCookies(null));

  return json({ error: "Unknown action." }, 400);
});
