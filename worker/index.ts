// TAILA edge worker. Pages are static files served by Cloudflare for free; this code
// runs for addresses that are not a file, and first for /shop/ and /item/ (see wrangler.jsonc):
//   /<shop>               short shop links (taila.page/aiym) -> the shop page
//   POST /api/ai/listing  AI listing helper: a product photo -> title, category, colour, description
//   /shop/, /item/ and short links, when a link-preview robot asks: the real title, text and photo
// Anything else gets our own 404 page.
interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> };
  AI: { run: (model: string, input: unknown) => Promise<unknown> };
  SUPABASE_URL: string;
  SUPABASE_KEY: string;
}
// Cloudflare's HTML rewriter (a Workers built-in; typed loosely to avoid an extra package).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
declare const HTMLRewriter: any;

const SHOP_PATH = /^\/([a-z0-9][a-z0-9-]{1,38}[a-z0-9])\/?$/;
const CATEGORIES = ['dress', 'outerwear', 'top', 'bottom', 'shoes', 'kids', 'national', 'accessory', 'other'];
// Free on Workers AI and able to read images (checked 30 Nov 2026).
const VISION_MODEL = '@cf/google/gemma-4-26b-a4b-it';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/** Only signed-in TAILA users may use the AI helper (it has a daily free budget). */
async function signedIn(req: Request, env: Env): Promise<boolean> {
  const auth = req.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return false;
  const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_KEY, Authorization: auth } });
  return r.ok;
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function aiListing(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!(await signedIn(req, env))) return json({ error: 'not_authenticated' }, 401);
  const body = (await req.json().catch(() => null)) as { photo?: string } | null;
  const photo = body?.photo || '';
  // Only photos from our own storage (a shop's folder), never arbitrary addresses.
  if (!/^[0-9a-f-]{36}\/[A-Za-z0-9_.-]+$/.test(photo)) return json({ error: 'bad_photo' }, 400);
  // The photo must belong to a shop this person runs, and each person gets 40 AI calls a day,
  // so nobody can use up the free daily AI allowance for everyone.
  const quota = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/ai_quota_take`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_KEY, Authorization: req.headers.get('Authorization') || '', 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_photo: photo }),
  });
  // 404 = the check is not installed in the database yet (rollout); then allow as before.
  const allowed = quota.ok ? (await quota.json()) === true : quota.status === 404;
  if (!allowed) return json({ error: 'ai_limit' }, 429);
  const small = photo.replace('_l.', '_s.');
  const img = await fetch(`${env.SUPABASE_URL}/storage/v1/object/public/product-photos/${small}`);
  if (!img.ok) return json({ error: 'bad_photo' }, 400);
  const type = img.headers.get('Content-Type') || 'image/webp';
  const data = `data:${type};base64,${toBase64(await img.arrayBuffer())}`;

  const prompt = `Ты помогаешь продавцу одежды в Бишкеке заполнить карточку товара по фото.
Ответь ТОЛЬКО JSON без пояснений:
{"title": "название на русском, 2-6 слов, без бренда, если его не видно",
 "category": одно из ${JSON.stringify(CATEGORIES)},
 "color": "основной цвет одним-двумя словами по-русски",
 "description": "1-2 коротких предложения по-русски: ткань или фактура, фасон, длина. Только то, что видно на фото."}
Если на фото нет одежды, обуви или аксессуара, верни {"title": ""}.`;
  let out: unknown;
  try {
    out = await env.AI.run(VISION_MODEL, {
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: data } }] }],
      // Gemma 4 can "think" before answering; turn that off so the answer is quick and cheap.
      // If thinking stays on anyway, the larger limit still leaves room for the answer.
      chat_template_kwargs: { enable_thinking: false },
      max_completion_tokens: 1200,
      temperature: 0.2,
    });
  } catch (e) {
    // The reason helps us fix model changes; it never contains user data.
    return json({ error: 'ai_unavailable', reason: String((e as Error)?.message || e).slice(0, 200) }, 503);
  }
  const o = out as { response?: string; choices?: { message?: { content?: string } }[] };
  const text = String(o.response ?? o.choices?.[0]?.message?.content ?? '');
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return json({ error: 'ai_unavailable', reason: 'no_json:' + (text || JSON.stringify(out)).slice(0, 300) }, 503);
  try {
    const r = JSON.parse(m[0]) as Record<string, unknown>;
    if (!String(r.title ?? '').trim()) return json({ error: 'not_clothing' }, 422);
    const clip = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);
    return json({
      title: clip(r.title, 80),
      category: CATEGORIES.includes(String(r.category)) ? String(r.category) : 'other',
      color: clip(r.color, 30),
      description: clip(r.description, 600),
    });
  } catch {
    return json({ error: 'ai_unavailable', reason: 'bad_json' }, 503);
  }
}


// Robots that build link previews. People never get the rewritten page, so their speed is unchanged.
const PREVIEW_BOT = /TelegramBot|WhatsApp|facebookexternalhit|Facebot|Instagram|Twitterbot|Slackbot|Discordbot|vkShare|LinkedInBot|Viber|SkypeUriPreview|Googlebot|bingbot|YandexBot/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
type Preview = { title: string; description: string; image: string | null };

async function withPreview(page: Response, url: URL, env: Env, shop: string | null, item: string | null): Promise<Response> {
  if (!page.ok || (!shop && !item)) return page;
  let pv: Preview | null = null;
  try {
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/link_preview`, {
      method: 'POST',
      headers: { apikey: env.SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_shop: shop, p_item: item }),
      cf: { cacheTtl: 300 },
    } as RequestInit);
    if (r.ok) pv = (await r.json()) as Preview | null;
  } catch { /* keep the generic preview */ }
  if (!pv) return page;
  const img = !pv.image || pv.image.startsWith('demo/')
    ? new URL('/icon-512.png', url).href // previews cannot show SVG drawings
    : `${env.SUPABASE_URL}/storage/v1/object/public/product-photos/${pv.image}`;
  const set = (attr: string, value: string) => ({ element(el: { setAttribute(n: string, v: string): void }) { el.setAttribute(attr, value); } });
  return new HTMLRewriter()
    .on('title', { element(el: { setInnerContent(c: string): void }) { el.setInnerContent(pv!.title); } })
    .on('meta[property="og:title"]', set('content', pv.title))
    .on('meta[property="og:description"]', set('content', pv.description))
    .on('meta[name="description"]', set('content', pv.description))
    .on('meta[property="og:image"]', set('content', img))
    .transform(page);
}

// Same security headers as public/_headers, for pages this worker builds or forwards
// (short links, link previews, the 404 page), in case the file is not applied to them.
const SECURITY: Record<string, string> = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://ssewcrbyowphbrdjzucf.supabase.co; connect-src 'self' https://cloudflareinsights.com https://ssewcrbyowphbrdjzucf.supabase.co wss://ssewcrbyowphbrdjzucf.supabase.co; font-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Cross-Origin-Opener-Policy': 'same-origin',
};
function secure(res: Response): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY)) if (!out.headers.has(k)) out.headers.set(k, v);
  return out;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    return secure(await route(req, env));
  },
};

async function route(req: Request, env: Env): Promise<Response> {
  {
    const url = new URL(req.url);
    if (url.pathname === '/api/ai/listing') return aiListing(req, env);
    const bot = PREVIEW_BOT.test(req.headers.get('User-Agent') || '');
    // /shop/ and /item/ are real pages, never short links.
    const page = /^\/(shop|item)\/?$/.test(url.pathname);
    const m = page ? null : url.pathname.match(SHOP_PATH);
    if (m && (req.method === 'GET' || req.method === 'HEAD')) {
      // Serve the shop page; its script reads the shop address from the path.
      const page = await env.ASSETS.fetch(new Request(new URL('/shop/', url).toString(), req));
      if (page.ok) return bot ? withPreview(page, url, env, m[1], null) : page;
    }
    const res = await env.ASSETS.fetch(req);
    if (bot && res.ok && page) {
      const id = url.searchParams.get('id') || '';
      return url.pathname.startsWith('/item')
        ? withPreview(res, url, env, null, UUID.test(id) ? id : null)
        : withPreview(res, url, env, url.searchParams.get('s'), null);
    }
    if (res.status !== 404) return res;
    // Not a file and not a shop: our own 404 page, with the right status.
    const nf = await env.ASSETS.fetch(new Request(new URL('/404', url).toString()));
    return new Response(nf.body, { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
}
