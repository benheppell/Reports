// Sign-in for the weekly performance pages, done server-side so the browser holds no API key.
// POST { action: "link", email, redirect }  sends a magic link to an email already on
//   public.report_access (others get the same reply, so the form does not reveal who has access).
// POST { action: "refresh", refresh_token } returns a fresh session.
// The link opens <redirect>#access_token=...&refresh_token=...; the page keeps the session.
// Supabase Auth must allow https://aquareports.netlify.app/** as a redirect URL.

import { json, sb, wrap } from "../lib/auth.mjs";

const SITE = /^https:\/\/(aquareports\.netlify\.app|[a-z0-9-]+--aquareports\.netlify\.app)\/pipeline\//;

export default wrap(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only." }, 405);
  let body;
  try { body = await req.json(); } catch { return json({ error: "Bad JSON." }, 400); }

  if (body.action === "link") {
    const email = String(body.email || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Enter a valid email address." }, 400);
    const redirect = SITE.test(String(body.redirect || "")) ? body.redirect : "https://aquareports.netlify.app/pipeline/";
    const a = await sb(`/rest/v1/report_access?email=eq.${encodeURIComponent(email)}&select=email`);
    if (a.ok && Array.isArray(a.data) && a.data.length) {
      const r = await sb(`/auth/v1/otp?redirect_to=${encodeURIComponent(redirect)}`,
        { method: "POST", body: { email, create_user: true } });
      if (!r.ok && r.status === 429) return json({ error: "Too many sign-in emails just now. Try again in a few minutes." }, 429);
      if (!r.ok) return json({ error: "Could not send the sign-in email. Try again shortly." }, 502);
    }
    return json({ ok: true });
  }

  if (body.action === "refresh") {
    const r = await sb("/auth/v1/token?grant_type=refresh_token",
      { method: "POST", body: { refresh_token: String(body.refresh_token || "") } });
    if (!r.ok) return json({ error: "Session expired. Sign in again." }, 401);
    const { access_token, refresh_token, expires_at } = r.data;
    return json({ access_token, refresh_token, expires_at });
  }

  return json({ error: "Unknown action." }, 400);
});
