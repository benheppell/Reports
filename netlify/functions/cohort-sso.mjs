// Single sign-on into the guest cohort app shown at /london/cohort/.
// That app is its own site with its own email + password login against the same Supabase project.
// Here a viewer already signed in to the reports (and allowed London) gets a fresh, separate
// Supabase session for the same email, handed to the app in the URL fragment, which the app's
// Supabase client reads on load (detectSessionInUrl, implicit flow). The reports' own cookie
// session is not shared, so neither side's token refresh can sign the other out.
// The gate injects a one-line script on /london/cohort/ that comes here when the app has no session.

import { guard, json, sb } from "../lib/auth.mjs";

export default guard(() => "london", async (req, v) => {
  const link = await sb("/auth/v1/admin/generate_link", { method: "POST", body: { type: "magiclink", email: v.email } });
  const hashed = link.ok && link.data && (link.data.hashed_token || (link.data.properties || {}).hashed_token);
  if (!hashed) return json({ error: "Could not start a cohort session." }, 502);
  let s = await sb("/auth/v1/verify", { method: "POST", body: { type: "magiclink", token_hash: hashed } });
  if (!(s.ok && s.data && s.data.access_token)) {
    s = await sb("/auth/v1/verify", { method: "POST", body: { type: "email", token_hash: hashed } });
  }
  if (!(s.ok && s.data && s.data.access_token)) return json({ error: "Could not start a cohort session." }, 502);
  const d = s.data;
  const frag = new URLSearchParams({
    access_token: d.access_token, refresh_token: d.refresh_token, token_type: "bearer", type: "magiclink",
    expires_in: String(d.expires_in || 3600),
    expires_at: String(d.expires_at || Math.floor(Date.now() / 1000) + (d.expires_in || 3600)),
  });
  return new Response(null, { status: 302, headers: { location: `/london/cohort/#${frag}`, "cache-control": "private, no-store" } });
});
