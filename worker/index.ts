// TAILA edge worker. Pages are static files served by Cloudflare for free; this code
// runs only for addresses that are not a file:
//   /<shop>               short shop links (taila.page/aiym) -> the shop page
//   POST /api/ai/listing  AI listing helper: a product photo -> title, category, colour, description
// Anything else gets our own 404 page.
interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> };
  AI: { run: (model: string, input: unknown) => Promise<unknown> };
  SUPABASE_URL: string;
  SUPABASE_KEY: string;
}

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
 "description": "1-2 коротких предложения по-русски: ткань или фактура, фасон, длина. Только то, что видно на фото."}`;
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

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/api/ai/listing') return aiListing(req, env);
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
