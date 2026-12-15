// Shared helpers for report pages. The session lives in HttpOnly cookies set at /signin/, so a
// plain same-origin fetch carries it; nothing secret is held in the page.
(function () {
  const toSignIn = () => location.assign("/signin/?next=" + encodeURIComponent(location.pathname + location.search));

  async function authFetch(url, opts = {}) {
    const res = await fetch(url, { ...opts, cache: "no-store", credentials: "same-origin" });
    const body = await res.json().catch(() => ({}));
    if (res.status === 401) { toSignIn(); const e = new Error("Sign in to see this report."); e.status = 401; throw e; }
    if (!res.ok || body.error) { const e = new Error(body.error || "HTTP " + res.status); e.status = res.status; throw e; }
    return body;
  }

  function signInForm() { toSignIn(); }
  function signOut() { location.assign("/signin/?signout=1"); }
  const me = () => authFetch("/.netlify/functions/report-auth");

  window.AquaAuth = { authFetch, signInForm, signOut, me };
})();
