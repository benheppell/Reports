// Sign-in for the weekly performance pages. The session comes back in the magic link's URL
// fragment and is kept in localStorage; tokens are refreshed through /.netlify/functions/report-auth.
// No database key is held in the browser.
(function () {
  const KEY = "aqua-wp-session";
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } };
  const save = s => { try { s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); } catch {} };

  // Pick up a session from the magic link, then clean the address bar.
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get("access_token")) {
    save({ access_token: h.get("access_token"), refresh_token: h.get("refresh_token"),
           expires_at: Number(h.get("expires_at")) || Math.floor(Date.now() / 1000) + 3600 });
    history.replaceState(null, "", location.pathname + location.search);
  }
  const linkError = h.get("error_description");

  async function token() {
    let s = load();
    if (!s) return null;
    if (s.expires_at - 60 < Date.now() / 1000) {
      const r = await fetch("/.netlify/functions/report-auth", { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "refresh", refresh_token: s.refresh_token }) });
      if (!r.ok) { save(null); return null; }
      s = await r.json(); save(s);
    }
    return s.access_token;
  }

  // fetch with the viewer's token. Throws {status} 401 when there is no valid session.
  async function authFetch(url, opts = {}) {
    const t = await token();
    if (!t) { const e = new Error("Sign in to see this report."); e.status = 401; throw e; }
    const res = await fetch(url, { ...opts, cache: "no-store",
      headers: { ...(opts.headers || {}), Authorization: "Bearer " + t } });
    const body = await res.json().catch(() => ({}));
    if (res.status === 401) save(null);
    if (!res.ok || body.error) { const e = new Error(body.error || "HTTP " + res.status); e.status = res.status; throw e; }
    return body;
  }

  const esc = s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

  // Renders the sign-in form into el. Sends a link that returns to this page.
  function signInForm(el, note) {
    el.innerHTML = `<form class="signin" id="signin">
      <h2>Sign in</h2>
      <p>${esc(note || linkError || "Enter your work email and we will send you a sign-in link.")}</p>
      <div class="sirow"><input type="email" id="siemail" required autocomplete="email" placeholder="name@company.com">
      <button type="submit">Send link</button></div><p class="sist" id="sist"></p></form>`;
    document.getElementById("signin").addEventListener("submit", async ev => {
      ev.preventDefault();
      const st = document.getElementById("sist"), email = document.getElementById("siemail").value;
      st.textContent = "Sending";
      try {
        const r = await fetch("/.netlify/functions/report-auth", { method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "link", email, redirect: location.origin + location.pathname }) });
        const b = await r.json().catch(() => ({}));
        st.textContent = r.ok ? `If ${email} has access, a sign-in link is on its way. Open it on this device.`
                              : (b.error || "Could not send the link.");
      } catch { st.textContent = "Could not send the link."; }
    });
  }

  function signOut() { save(null); location.reload(); }

  window.AquaAuth = { authFetch, signInForm, signOut, signedIn: () => !!load() };
})();
