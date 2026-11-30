// TAILA edge worker. Pages are static files served by Cloudflare for free; this code
// runs only for addresses that are not a file:
//   /<shop>      short shop links (taila.page/aiym) -> the shop page
//   /api/...     small server tasks (added in later sections)
// Anything else falls through to the static files and their 404 page.
interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> };
}

const SHOP_PATH = /^\/([a-z0-9][a-z0-9-]{1,38}[a-z0-9])\/?$/;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const m = url.pathname.match(SHOP_PATH);
    if (m && (req.method === 'GET' || req.method === 'HEAD')) {
      // Serve the shop page; its script reads the shop address from the path.
      const page = await env.ASSETS.fetch(new Request(new URL('/shop/', url).toString(), req));
      if (page.ok) return page;
    }
    const res = await env.ASSETS.fetch(req);
    if (res.status !== 404) return res;
    // Not a file and not a shop: our own 404 page, with the right status.
    const nf = await env.ASSETS.fetch(new Request(new URL('/404', url).toString()));
    return new Response(nf.body, { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  },
};
