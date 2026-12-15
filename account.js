// Added to every report page at build time (aqua/publish.py). Shows who is signed in with a sign-out
// link, and hides links and cards for markets this viewer cannot open. Access itself is enforced on
// the server (netlify/edge-functions/gate.js and netlify/lib/auth.mjs); this only tidies the page.
(function () {
  const MARKETS = ["london", "hk", "usa", "dubai", "paris"];
  const marketOf = href => {
    let p; try { p = new URL(href, location.href); } catch { return null; }
    if (p.origin !== location.origin) return null;
    const seg = p.pathname.split("/").filter(Boolean);
    if (!seg.length) return null;
    if ((seg[0] === "ads" || seg[0] === "pipeline") && MARKETS.includes(seg[1])) return seg[1];
    const head = seg[0].split("-")[0];
    return MARKETS.includes(head) ? head : null;
  };
  // Inside a market dashboard the report sits in a frame: no second account bar, and any link
  // that leaves the report opens in the whole window rather than inside the frame.
  const framed = window.top !== window.self;
  if (framed) document.addEventListener("click", e => {
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a || a.target) return;
    const h = a.getAttribute("href");
    if (!h || h[0] === "#" || h[0] === "?") return;
    let u; try { u = new URL(h, location.href); } catch { return; }
    if (u.origin === location.origin && u.pathname === location.pathname) return;
    a.target = "_top";
  }, true);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

  fetch("/.netlify/functions/report-auth", { cache: "no-store", credentials: "same-origin" })
    .then(r => r.ok ? r.json() : null).then(v => {
      if (!v || !v.email) return;
      const allowed = new Set(v.markets);
      document.querySelectorAll("a[href]").forEach(a => {
        const m = marketOf(a.getAttribute("href"));
        if (!m || allowed.has(m)) return;
        // A market card on the home page goes as a whole; anything else, just the link.
        const card = a.closest(".card");
        if (card && card.querySelector("h2 a") && marketOf(card.querySelector("h2 a").getAttribute("href")) === m) card.remove();
        else a.remove();
      });
      if (framed) return;
      const bar = document.createElement("div");
      bar.setAttribute("style", "position:fixed;top:8px;right:12px;z-index:50;font:12px/1.4 -apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;"
        + "background:rgba(255,255,255,.92);border:1px solid #e5e7eb;border-radius:99px;padding:4px 12px;color:#6b7280;display:flex;gap:10px");
      bar.innerHTML = `<span>${esc(v.email)}</span>`
        + (v.is_admin ? `<a href="/pipeline/access/" style="color:#2563eb;text-decoration:none">Access</a>` : "")
        + `<a href="/signin/?signout=1" style="color:#2563eb;text-decoration:none">Sign out</a>`;
      document.body.appendChild(bar);
    }).catch(() => {});
})();
