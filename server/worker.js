/* ============================================================
   WCVS — Sites Worker (vnsajc.site)

   Serves the static report. There is no paywall, no checkout and
   no secret of any kind: every file in assets/ is public, exactly
   as it would be on plain static hosting. The Worker exists only
   because the Sites manifest needs an entrypoint.
   ============================================================ */

export default {
  async fetch(request, env) {
    const response = await env.ASSETS.fetch(request);

    /* Hashed build images and fonts can be cached hard; the HTML
       should revalidate so an edit shows up immediately. */
    const headers = new Headers(response.headers);
    const path = new URL(request.url).pathname;
    if (path === '/' || path.endsWith('.html')) {
      headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
    }

    return new Response(response.body, { status: response.status, headers });
  }
};
