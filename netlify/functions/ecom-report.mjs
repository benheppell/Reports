// Live data endpoint for the e-commerce report pages (Aqua Luna: /hk/aqualuna/).
// Reads public.ecom_report server-side so the database key never reaches the browser. The table is
// rewritten each morning by the GitHub daily job (aqua/jobs/aqualuna_ecom.py); nothing is computed here.
// Requires Netlify env vars: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
// Endpoint: /.netlify/functions/ecom-report?site=aqualuna

import { guard } from "../lib/auth.mjs";

const SITES = ["aqualuna"];

const handler = async (req) => {
  const json = (obj, status) =>
    new Response(JSON.stringify(obj), {
      status,
      headers: { "content-type": "application/json",
        "cache-control": status === 200 ? "private, max-age=600" : "no-store" },
    });
  const site = new URL(req.url).searchParams.get("site") || "aqualuna";
  if (!SITES.includes(site)) return json({ error: `Bad site. Use one of ${SITES.join(", ")}.` }, 400);
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return json({ error: "Server not configured: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY." }, 500);
  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/rest/v1/ecom_report?site=eq.${site}&select=payload,updated_at`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    const text = await res.text();
    if (!res.ok) return json({ error: `ecom_report read failed (${res.status}): ${text.slice(0, 300)}` }, 502);
    const rows = JSON.parse(text);
    if (!rows.length) return json({ error: "No data yet. It is written by the morning job." }, 404);
    return json({ ...rows[0].payload, updated_at: rows[0].updated_at }, 200);
  } catch (e) {
    return json({ error: `Upstream error: ${String(e).slice(0, 300)}` }, 502);
  }
};

// Signed-in viewers with access to the market only (netlify/lib/auth.mjs).
export default guard(() => "hk", handler);
