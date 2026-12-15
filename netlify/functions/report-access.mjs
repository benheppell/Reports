// Admin list for the Aqua reports: who can sign in and which markets they see.
// Admins only (public.report_access.is_admin).
// GET                                      the list
// POST   { email, markets: [...], is_admin } add or change one person; markets ["*"] is every market
// DELETE { email }                          remove one person (they can no longer sign in)

import { MARKETS, HttpError, guard, json, sb } from "../lib/auth.mjs";

const handler = async (req, who) => {
  if (!who.is_admin) throw new HttpError(403, "Only admins can manage access.");

  if (req.method === "GET") {
    const r = await sb("/rest/v1/report_access?select=email,markets,is_admin,added_at&order=email");
    if (!r.ok) return json({ error: "Could not read the access list." }, 502);
    return json({ people: r.data, markets: MARKETS, me: who.email });
  }

  let body;
  try { body = await req.json(); } catch { return json({ error: "Bad JSON." }, 400); }
  const email = String(body.email || "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Enter a valid email address." }, 400);

  if (req.method === "POST") {
    const raw = Array.isArray(body.markets) ? body.markets : [];
    const markets = raw.includes("*") ? ["*"] : raw.filter(m => MARKETS.includes(m));
    const is_admin = !!body.is_admin;
    if (email === who.email && !is_admin) return json({ error: "You cannot remove your own admin access." }, 400);
    const r = await sb("/rest/v1/report_access?on_conflict=email", {
      method: "POST", body: [{ email, markets, is_admin }],
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" } });
    if (!r.ok) return json({ error: "Could not save." }, 502);
    return json({ ok: true });
  }

  if (req.method === "DELETE") {
    if (email === who.email) return json({ error: "You cannot remove yourself." }, 400);
    const r = await sb(`/rest/v1/report_access?email=eq.${encodeURIComponent(email)}`, { method: "DELETE" });
    if (!r.ok) return json({ error: "Could not remove." }, 502);
    return json({ ok: true });
  }

  return json({ error: "Method not allowed." }, 405);
};

export default guard(() => null, handler);
