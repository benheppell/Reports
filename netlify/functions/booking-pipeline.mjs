// Live data endpoint for the Aqua weekly performance report (/pipeline/<market>/).
// Signed-in viewers with access to the market only (netlify/lib/auth.mjs). Calls
// public.booking_pipeline_payload(market) with the service key. Written by the daily run.
// Requires Netlify env vars: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
// Endpoint: ?m=london

import { MARKETS, guard, json, sb } from "../lib/auth.mjs";

const handler = async (req, viewer) => {
  const m = new URL(req.url).searchParams.get("m");
  if (!MARKETS.includes(m)) return json({ error: `Bad m. Use one of ${MARKETS.join(", ")}.` }, 400);
  const r = await sb("/rest/v1/rpc/booking_pipeline_payload", { method: "POST", body: { p_market: m } });
  if (!r.ok) return json({ error: `booking_pipeline_payload failed (${r.status}): ${JSON.stringify(r.data).slice(0, 300)}` }, 502);
  if (!r.data || !Array.isArray(r.data.rows)) return json({ error: "booking_pipeline_payload returned no rows array." }, 502);
  return json({ ...r.data, viewer });
};

export default guard(req => new URL(req.url).searchParams.get("m"), handler);
