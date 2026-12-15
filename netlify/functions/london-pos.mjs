// London POS dashboards (TISSL sales by venue and by shift) inside the reports site.
// The pages are built daily by the private benheppell/aqua-london-pos repo into dashboards/*.html
// with the sales figures written into the page. They are never copied into this public repo:
// this function reads the current file from GitHub when a signed-in London viewer opens it.
// Requires Netlify env var POS_GITHUB_TOKEN: a fine-grained GitHub token with read-only
// Contents access to benheppell/aqua-london-pos and nothing else.
// Served at /london/pos/<file>.html, for example /london/pos/aqua-shard-shifts.html

import { guard, json } from "../lib/auth.mjs";

const REPO = "benheppell/aqua-london-pos";
const cache = new Map(); // file -> { at, body }
const TTL = 5 * 60 * 1000;

const handler = async (req) => {
  const file = new URL(req.url).pathname.replace(/^\/london\/pos\/?/, "") || "index.html";
  if (!/^[a-z0-9-]+\.html$/.test(file)) return json({ error: "Not found" }, 404);
  const token = process.env.POS_GITHUB_TOKEN;
  if (!token) return json({ error: "Server not configured: set POS_GITHUB_TOKEN in the Netlify environment variables." }, 500);

  let hit = cache.get(file);
  if (!hit || Date.now() - hit.at > TTL) {
    const r = await fetch(`https://api.github.com/repos/${REPO}/contents/dashboards/${file}`, {
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github.raw", "user-agent": "aqua-reports" },
    });
    if (r.status === 404) return json({ error: "Not found" }, 404);
    if (!r.ok) return json({ error: `GitHub returned ${r.status}` }, 502);
    hit = { at: Date.now(), body: await r.text() };
    cache.set(file, hit);
  }
  return new Response(hit.body, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, max-age=300" },
  });
};

export default guard(() => "london", handler);
export const config = { path: ["/london/pos", "/london/pos/*"] };
