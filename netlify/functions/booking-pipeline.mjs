// Live data endpoint for the Aqua weekly performance report (/pipeline/<market>/).
// Signed-in viewers only: the bearer token is checked with Supabase Auth and the market against
// public.report_access. Calls public.booking_pipeline_payload(market) with the service key, so the
// DB key never reaches the browser. The table is written by the daily scheduled run.
// Requires Netlify env vars: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
// Endpoints: ?m=london  the market's payload
//            ?m=me      { email, markets, is_admin } for the signed-in viewer

import { MARKETS, HttpError, json, sb, viewer, wrap } from "../lib/auth.mjs";

export default wrap(async (req) => {
  const m = new URL(req.url).searchParams.get("m");
  if (m !== "me" && (!m || !MARKETS.includes(m))) {
    return json({ error: `Bad m. Use me or one of ${MARKETS.join(", ")}.` }, 400);
  }
  const who = await viewer(req);
  if (m === "me") return json(who);
  if (!who.markets.includes(m)) throw new HttpError(403, `${who.email} does not have access to this market.`);

  const r = await sb("/rest/v1/rpc/booking_pipeline_payload", { method: "POST", body: { p_market: m } });
  if (!r.ok) return json({ error: `booking_pipeline_payload failed (${r.status}): ${JSON.stringify(r.data).slice(0, 300)}` }, 502);
  if (!r.data || !Array.isArray(r.data.rows)) return json({ error: "booking_pipeline_payload returned no rows array." }, 502);
  return json({ ...r.data, viewer: who });
});
