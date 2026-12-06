// Seller cabinet: sign in, open a shop, manage products, stock and reservations.
// This is the only page that loads the Supabase library (sign-in and photo upload).
// Every read and write below is limited to the seller's own shop by row-level security.
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY, PHOTO_BUCKET } from '../config';
import { googleReady } from '../lib/google';
import { BASE, esc, money, photoUrl, toast, sortSizes, waNumber, rpc, $ } from '../lib/api';
import { t } from '../i18n';
import { parseTable, decodeFile, templateCsv, type BulkRow } from '../lib/bulk';
import { homeHtml, analyticsHtml, type Insights } from '../lib/insights-view';
import { rememberRole, hadAccount } from '../lib/role';
import { demoInsights, demoReservations } from '../lib/demo-cabinet';
import { reviewHtml, stars, type Review, type Look } from '../lib/looks';
import { CATEGORIES, DISTRICTS, KINDS, BRAND_COLORS, TEMPLATES, statusBadge, when, errText, emptyBox, shopUrl } from '../lib/ui';

type ShopRow = { id: string; slug: string; name: string; kind: string; description: string | null; district: string | null; address: string | null; phone: string | null; whatsapp: string | null; instagram: string | null; working_hours: string | null; hold_hours: number; is_published: boolean; is_demo: boolean; template: string; brand_color: string; tagline: string | null; cover_photo: string | null; logo_photo: string | null; delivers?: boolean; delivery_zones?: string | null; delivery_price?: string | null; delivery_terms?: string | null };
type VariantRow = { id: string; size: string; color: string; sort: number; quantity: number };
type ProductRow = { id: string; title: string; description: string | null; category: string; price: number; old_price: number | null; photos: string[]; is_active: boolean; collection: string | null; variants: VariantRow[] };
type ResRow = { id: string; code: string; status: string; product_title: string; size: string; color: string; price: number; customer_name: string; customer_phone: string; note: string | null; expires_at: string; created_at: string; fulfilment?: string; delivery_address?: string | null; delivery_pay?: string | null };
type Draft = { id: string | null; title: string; description: string; category: string; price: string; old_price: string; photos: string[]; is_active: boolean; collection: string; variants: { size: string; color: string; quantity: number }[] };

const sb = createClient(SUPABASE_URL, SUPABASE_KEY);
/** ?demo=1: example cabinet with made-up numbers, no sign-in, nothing can be changed. */
const DEMO = new URLSearchParams(location.search).has('demo');
const app = $('#app');
const here = `${location.origin}${BASE}seller/`;

let shops: ShopRow[] = [];
let shop: ShopRow | null = null;
type Tab = 'home' | 'res' | 'prod' | 'stats' | 'shop';
let tab: Tab = 'home';
/** Analytics by period length (7 = the home screen's week). Cleared when the shop changes. */
let insights: Record<number, Insights> = {};
let days = 30;
type ProdFilter = 'all' | 'low' | 'out' | 'nophoto' | 'hidden';
let prodFilter: ProdFilter = 'all';
let prodQuery = '';
let sellerReviews: Review[] | null = null;
let replyTo: string | null = null;
type LookRow = { id: string | null; photo: string; caption: string | null; product_ids: string[]; is_active: boolean };
let looks: LookRow[] = [];
/** Look editor sheet (like the product editor), or null when closed. */
let lookDraft: LookRow | null = null;
let products: ProductRow[] = [];
let reservations: ResRow[] = [];
let draft: Draft | null = null;
/** Bulk upload sheet: rows parsed from the pasted table, or null when closed. */
let bulk: { rows: BulkRow[]; text: string } | null = null;
// New visitors most likely want to open a shop; people who signed in before want to sign in.
let authMode: 'in' | 'up' = hadAccount() ? 'in' : 'up';
let telegramOn = false;
let members = 0;
let inviteLink = '';
let timer = 0;

// Invite links (?invite=CODE) hand a shop to its real owner. The code waits in this
// phone until the person has signed in, then it is accepted once.
const INVITE_KEY = 'taila_invite';
(() => {
  const code = new URLSearchParams(location.search).get('invite');
  if (!code) return;
  try { localStorage.setItem(INVITE_KEY, code); } catch { /* private mode */ }
  history.replaceState(null, '', location.pathname);
})();
function pendingInvite(): string {
  try { return localStorage.getItem(INVITE_KEY) || ''; } catch { return ''; }
}

const field = (label: string, inner: string, hint = '') =>
  `<label class="field"><span>${esc(label)}</span>${inner}${hint ? `<span class="hint" style="font-weight:400">${hint}</span>` : ''}</label>`;
const options = (list: string[], current: string | null, label: (v: string) => string) =>
  list.map((v) => `<option value="${esc(v)}"${v === current ? ' selected' : ''}>${esc(label(v))}</option>`).join('');
const val = (sel: string) => (($(sel) as HTMLInputElement | null)?.value ?? '').trim();

function fail(e: unknown): void { toast(errText(e)); }

/** Supabase returns { message } on errors; our database functions put a short code there. */
function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw Object.assign(new Error(res.error.message), { code: res.error.message });
  return res.data;
}

// ---------------- sign in ----------------
function authError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('invalid login')) return t('s.err.bad');
  if (m.includes('not confirmed')) return t('s.err.unconfirmed');
  if (m.includes('already registered')) return t('s.err.exists');
  if (m.includes('password')) return t('s.err.weak');
  if (m.includes('rate limit') || m.includes('security purposes')) return t('s.err.rate');
  if (m.includes('not authorized') || m.includes('sending')) return t('s.err.mail');
  return message;
}

function drawAuth(note = ''): void {
  const benefits = ['s.b1', 's.b2', 's.b3'];
  app.innerHTML = `<div class="seller-hero seller-land">
    <div class="sl-intro">
    <h1>${esc(t('s.title2'))}</h1>
    <p class="muted" style="margin-top:6px">${esc(t('s.sub2'))}</p>
    <ul class="benefits">${benefits.map((k) => `<li><b>${esc(t(`${k}.h`))}</b><span>${esc(t(`${k}.p`))}</span></li>`).join('')}</ul>
    </div>
    <div class="sl-form">
    <div class="panel">
      <div class="seg wide" role="tablist" aria-label="${esc(t('s.mode'))}">
        <button type="button" role="tab" data-mode="up" aria-selected="${authMode === 'up'}">${esc(t('s.open'))}</button>
        <button type="button" role="tab" data-mode="in" aria-selected="${authMode === 'in'}">${esc(t('s.signin'))}</button>
      </div>
      ${note ? `<p class="notice" style="margin-top:12px">${esc(note)}</p>` : ''}
      <p class="small muted" style="margin-top:12px">${esc(t(authMode === 'up' ? 's.up.p' : 's.in.p'))}</p>
      <form id="auth" novalidate>
        ${field(t('s.email'), '<input class="input" name="email" type="email" autocomplete="email" required>')}
        ${field(t('s.pass'), `<input class="input" name="password" type="password" minlength="8" autocomplete="${authMode === 'in' ? 'current-password' : 'new-password'}" required>`)}
        <p class="error" id="err" hidden></p>
        <button class="btn block" style="margin-top:16px" type="submit">${esc(t(authMode === 'in' ? 's.signin' : 's.open.btn'))}</button>
      </form>
      ${authMode === 'in' ? `<a class="small" style="display:block;margin-top:10px;text-align:center" href="${esc(BASE)}reset/">${esc(t('pw.link'))}</a>` : ''}
      <button class="btn ghost block google" style="margin-top:10px" id="google" type="button" hidden>${esc(t('s.google'))}</button>
      <p class="hint" style="margin-top:14px">${esc(t('s.same'))}</p>
    </div>
    <a class="btn ghost block" style="margin-top:14px" href="${esc(BASE)}seller/?demo=1">${esc(t('s.demo'))}</a>
    <p class="small muted" style="margin-top:16px;text-align:center">${esc(t('s.buyer'))} <a href="${esc(BASE)}my/">${esc(t('s.buyer.link'))}</a></p>
    </div>
  </div>`;
  void googleReady().then((on) => { const b = document.getElementById('google'); if (b && on) b.hidden = false; });
}

async function submitAuth(form: HTMLFormElement): Promise<void> {
  const fd = new FormData(form);
  const email = String(fd.get('email') || '').trim();
  const password = String(fd.get('password') || '');
  const err = $('#err');
  const btn = form.querySelector('button[type=submit]') as HTMLButtonElement;
  err.hidden = true;
  if (!email || password.length < 8) { err.textContent = t(password.length < 8 ? 's.err.weak' : 's.err.bad'); err.hidden = false; return; }
  btn.disabled = true;
  const res = authMode === 'in'
    ? await sb.auth.signInWithPassword({ email, password })
    : await sb.auth.signUp({ email, password, options: { emailRedirectTo: here } });
  btn.disabled = false;
  if (res.error) { err.textContent = authError(res.error.message); err.hidden = false; return; }
  if (!res.data.session) { authMode = 'in'; drawAuth(t('s.sent', { e: email })); return; }
  // With a session, onAuthStateChange below takes over.
}

// ---------------- first shop ----------------
const TRANSLIT: Record<string, string> = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', ң: 'n', о: 'o', ө: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ү: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sh', ы: 'y', э: 'e', ю: 'yu', я: 'ya', ъ: '', ь: '' };
function slugify(name: string): string {
  return name.toLowerCase().split('').map((c) => TRANSLIT[c] ?? c).join('')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}

function drawOnboard(): void {
  app.innerHTML = `<div class="narrow">
    <h1 style="font-size:1.8rem">${esc(t('o.h'))}</h1>
    <form id="onboard" class="panel" novalidate>
      ${field(t('o.name'), '<input class="input" id="o-name" maxlength="60" required>')}
      ${field(t('o.slug'), '<input class="input" id="o-slug" maxlength="40" autocapitalize="none" spellcheck="false" required>', `taila.page/<b id="o-prev"></b>`)}
      ${field(t('o.kind'), `<select class="input" id="o-kind">${options(KINDS, 'shop', (k) => t(`kind.${k}`))}</select>`)}
      ${field(t('o.district'), `<select class="input" id="o-district">${options(DISTRICTS, 'Центр', (d) => d)}</select>`)}
      ${field(t('o.address'), '<input class="input" id="o-address" maxlength="160">')}
      ${field(t('o.phone'), '<input class="input" id="o-phone" type="tel" inputmode="tel" placeholder="0555 123 456" maxlength="20">')}
      ${field(t('o.ig'), '<input class="input" id="o-ig" maxlength="40" autocapitalize="none">')}
      <p class="error" id="err" hidden></p>
      <button class="btn block" style="margin-top:16px" type="submit">${esc(t('o.create'))}</button>
    </form>
    <button class="btn ghost block" style="margin-top:12px" id="signout" type="button">${esc(t('sh.out'))}</button>
  </div>`;
}

// ---------------- data ----------------
async function loadShops(): Promise<void> {
  const rows = check(await sb.from('shop_members').select('shops(*)')) as unknown as { shops: ShopRow | ShopRow[] | null }[];
  shops = rows.flatMap((r) => (Array.isArray(r.shops) ? r.shops : r.shops ? [r.shops] : []));
  let saved = '';
  try { saved = localStorage.getItem('taila_shop') || ''; } catch { /* ignore */ }
  shop = shops.find((s) => s.id === saved) || shops[0] || null;
  rememberRole(shops.length > 0);
}

async function loadReservations(): Promise<void> {
  if (!shop) return;
  reservations = check(await sb.from('reservations')
    .select('id,code,status,product_title,size,color,price,customer_name,customer_phone,note,expires_at,created_at,fulfilment,delivery_address,delivery_pay')
    .eq('shop_id', shop.id).order('created_at', { ascending: false }).limit(100)) as ResRow[];
}

async function loadProducts(): Promise<void> {
  if (!shop) return;
  const rows = check(await sb.from('products')
    .select('id,title,description,category,price,old_price,photos,is_active,collection,product_variants(id,size,color,sort,stock(quantity))')
    .eq('shop_id', shop.id).order('created_at', { ascending: false })) as any[];
  products = rows.map((p) => ({
    ...p,
    variants: (p.product_variants || []).map((v: any) => {
      const st = Array.isArray(v.stock) ? v.stock[0] : v.stock; // one-to-one, shape depends on the API
      return { id: v.id, size: v.size, color: v.color, sort: v.sort, quantity: st?.quantity ?? 0 };
    }).sort((a: VariantRow, b: VariantRow) => a.sort - b.sort),
  }));
}

// ---------------- dashboard ----------------
// Seller menu: the shopper menu (wardrobe, looks…) is not shown in the cabinet.
const SELLER_TABS: { id: Tab; icon: string }[] = [
  { id: 'home', icon: '<path d="M4 10.5 12 4l8 6.5V20H14v-5h-4v5H4z"/>' },
  { id: 'res', icon: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4v3h6V4M9 12h6M9 16h4"/>' },
  { id: 'prod', icon: '<path d="M9 4 4 6.5 5.5 11 7 10.4V20h10v-9.6l1.5.6L20 6.5 15 4c-.5 1.5-1.6 2.3-3 2.3S9.5 5.5 9 4z"/>' },
  { id: 'stats', icon: '<path d="M4 20h16M7 16v-5M12 16V7M17 16v-8"/>' },
  { id: 'shop', icon: '<path d="M4 9h16l-1.2-4H5.2zM5 9v11h14V9M9 20v-6h6v6"/>' },
];

function sellerBar(news: number): string {
  return `<nav class="tabbar sellerbar" aria-label="${esc(t('cab.menu'))}">${SELLER_TABS.map((m) => `<a href="#${m.id}" data-tab="${m.id}" ${tab === m.id ? 'aria-current="page"' : ''}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${m.icon}</svg>
      <span>${esc(t(`tab.${m.id}`))}</span>${m.id === 'res' && news ? `<em class="dot">${news}</em>` : ''}</a>`).join('')}</nav>`;
}

function drawDash(): void {
  if (!shop) return;
  const link = `${location.origin}${shopUrl(shop.slug)}`;
  const news = reservations.filter((r) => r.status === 'pending').length;
  const body = tab === 'home' ? (insights[7] ? homeHtml(insights[7], { name: shop.name, link }) + reviewsPanel() : loadingHtml())
    : tab === 'res' ? resHtml() : tab === 'prod' ? prodHtml()
    : tab === 'stats' ? (insights[days] ? analyticsHtml(insights[days]) : loadingHtml()) : shopHtml();
  app.innerHTML = `<div class="wrap cab">
    <div class="cab-head">
      <div class="cab-shop">
        ${shops.length > 1 ? `<select class="input" id="switch" aria-label="${esc(t('cab.switch'))}">${shops.map((s) => `<option value="${esc(s.id)}"${s.id === shop!.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select>`
          : `<b>${esc(shop.name)}</b>`}
        ${shop.is_demo ? `<span class="badge">${esc(t('demo'))}</span>` : ''}
        ${shop.is_published ? '' : `<span class="badge warn">${esc(t('cab.hidden'))}</span>`}
      </div>
      <a class="btn small ghost" href="${esc(link)}" target="_blank" rel="noopener">${esc(t('cab.view'))}</a>
    </div>
    ${DEMO ? `<p class="notice demo-note">${esc(t('demo.cab'))} <a href="${esc(BASE)}seller/">${esc(t('demo.cab.cta'))}</a></p>` : ''}
    ${sellerBar(news)}
    <h1 class="cab-title">${esc(t(`tab.${tab}.h`))}</h1>
    <div id="body">${body}</div>
  </div>`;
}

const loadingHtml = () => `<div class="panel"><p class="muted">${esc(t('loading'))}</p></div>`;

function resCard(r: ResRow): string {
  const wa = waNumber(r.customer_phone);
  const active = r.status === 'pending' || r.status === 'confirmed';
  const dlv = r.fulfilment === 'delivery';
  return `<div class="row"><div class="grow">
    <div><b style="font-size:1.1rem">${esc(r.code)}</b> ${statusBadge(r.status, 'rs')}${dlv ? ` <span class="badge">${esc(t('dl.delivery'))}</span>` : ''}</div>
    <div style="margin-top:4px">${esc(r.product_title)}, <b>${esc(r.size)}</b>${r.color ? `, ${esc(r.color)}` : ''} — ${money(r.price)}</div>
    <div class="small" style="margin-top:4px">${esc(r.customer_name)},
      <a href="tel:${esc(r.customer_phone)}">${esc(r.customer_phone)}</a>${wa ? ` (<a href="https://wa.me/${wa}" target="_blank" rel="noopener">WhatsApp</a>)` : ''}</div>
    ${dlv ? `<div class="small" style="margin-top:4px">${esc(t('dl.address'))}: <b>${esc(r.delivery_address || '—')}</b>
      (<a href="https://2gis.kg/bishkek/search/${encodeURIComponent(r.delivery_address || '')}" target="_blank" rel="noopener">2ГИС</a>)<br>
      ${esc(t('dl.pay'))}: ${esc(t(r.delivery_pay === 'seller' ? 'dl.pay.seller' : 'dl.pay.cash'))}</div>` : ''}
    ${r.note ? `<div class="small muted">«${esc(r.note)}»</div>` : ''}
    <div class="small muted">${esc(active ? t('r.until', { d: when(r.expires_at) }) : when(r.created_at))}</div>
    ${active ? `<div class="stockline">
      ${r.status === 'pending' ? `<button class="btn small" data-res="${r.id}" data-to="confirmed">${esc(t('r.confirm'))}</button>` : ''}
      <button class="btn small ${r.status === 'pending' ? 'ghost' : ''}" data-res="${r.id}" data-to="picked_up">${esc(t(dlv ? 'r.delivered' : 'r.picked'))}</button>
      <button class="btn small danger" data-res="${r.id}" data-to="cancelled">${esc(t('r.cancel'))}</button>
    </div>` : ''}
  </div></div>`;
}

function resHtml(): string {
  if (reservations.length === 0) return emptyBox(t('r.empty.h'), t('r.empty.p'));
  const active = reservations.filter((r) => r.status === 'pending' || r.status === 'confirmed');
  const past = reservations.filter((r) => !active.includes(r)).slice(0, 30);
  return `${active.length ? `<div class="panel"><h3>${esc(t('r.new'))}</h3>${active.map(resCard).join('')}</div>` : ''}
    ${past.length ? `<div class="panel"><h3>${esc(t('r.history'))}</h3>${past.map(resCard).join('')}</div>` : ''}`;
}

/** Reviews on the home screen: unanswered first, with a short reply form. */
function reviewsPanel(): string {
  if (!sellerReviews || !sellerReviews.length) return '';
  const list = [...sellerReviews].sort((a, b) => Number(!!a.reply) - Number(!!b.reply) || b.created_at.localeCompare(a.created_at)).slice(0, 6);
  const avg = sellerReviews.reduce((p, q) => p + q.rating, 0) / sellerReviews.length;
  return `<div class="panel" id="rv-panel"><h3>${esc(t('rv.h'))} <span class="rv-avg">${stars(Math.round(avg))} ${avg.toFixed(1)} · ${esc(t('rv.count', { n: sellerReviews.length }))}</span></h3>
    <p class="hint">${esc(t('rv.seller.p'))}</p>
    ${list.map((v) => reviewHtml(v, replyTo === v.id
      ? `<form class="replyform" data-replyform="${esc(v.id)}"><textarea class="input" name="reply" maxlength="500" placeholder="${esc(t('rv.reply.ph'))}">${esc(v.reply || '')}</textarea>
          <button class="btn small" type="submit">${esc(t('rv.reply.send'))}</button></form>`
      : `<button class="linkbtn small" type="button" data-reply="${esc(v.id)}">${esc(t(v.reply ? 'rv.reply.edit' : 'rv.reply'))}</button>`)).join('')}
  </div>`;
}

function looksSection(): string {
  return `<div class="panel"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
      <h3>${esc(t('lk.cab.h'))}</h3><button class="btn small" type="button" id="look-add">${esc(t('lk.cab.add'))}</button></div>
    <p class="hint">${esc(t('lk.cab.p'))}</p>
    ${looks.length ? `<div class="cab-looks">${looks.map((l, i) => `<button type="button" class="cab-look" data-look="${i}">
        <img src="${esc(photoUrl(l.photo, 's'))}" alt="" width="90" height="120" loading="lazy">
        <span class="small">${esc(t('lk.cab.n', { n: l.product_ids.length }))}${l.is_active ? '' : ` · ${esc(t('p.hidden'))}`}</span></button>`).join('')}</div>` : ''}
  </div>`;
}

function drawLookEditor(): void {
  if (!lookDraft) return;
  const d = lookDraft;
  let sheet = $('#sheet');
  if (!sheet) { sheet = document.createElement('div'); sheet.id = 'sheet'; sheet.className = 'sheet'; document.body.appendChild(sheet); }
  sheet.innerHTML = `<div class="sheet-head"><div class="wrap"><b>${esc(t(d.id ? 'lk.cab.edit' : 'lk.cab.add'))}</b>
      <button class="btn small ghost" id="look-close" type="button">${esc(t('e.close'))}</button></div></div>
    <form class="sheet-body" id="lookform" novalidate>
      <div class="block-title">${esc(t('lk.cab.photo'))}</div>
      <div class="photos">${d.photo ? `<div class="slot"><img src="${esc(photoUrl(d.photo, 's'))}" alt=""></div>` : ''}
        <label class="add" aria-label="+">+<input type="file" id="look-file" accept="image/*" hidden></label></div>
      <p class="hint">${esc(t('lk.cab.photo.p'))}</p>
      ${field(t('lk.cab.caption'), `<input class="input" id="look-caption" maxlength="300" value="${esc(d.caption || '')}" placeholder="${esc(t('lk.cab.caption.ph'))}">`)}
      <div class="block-title" id="look-items-h">${esc(t('lk.cab.items', { n: d.product_ids.length }))}</div>
      <div class="lookpick">${products.filter((p) => p.is_active).map((p) => `<label class="lp${d.product_ids.includes(p.id) ? ' on' : ''}">
          <input type="checkbox" data-lookitem="${esc(p.id)}" ${d.product_ids.includes(p.id) ? 'checked' : ''}>
          <img src="${esc(photoUrl(p.photos[0], 's'))}" alt="" width="44" height="58"><span>${esc(p.title)}</span></label>`).join('')}</div>
      <label class="field" style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="look-active" ${d.is_active ? 'checked' : ''} style="width:22px;height:22px"><span style="margin:0">${esc(t('lk.cab.active'))}</span></label>
      <p class="error" id="look-err" hidden></p>
      <button class="btn block" style="margin-top:16px" type="submit">${esc(t('lk.cab.save'))}</button>
      ${d.id ? `<button class="btn danger block" style="margin-top:10px" id="look-del" type="button">${esc(t('lk.cab.del'))}</button>` : ''}
    </form>`;
}
const closeLook = () => { lookDraft = null; $('#sheet')?.remove(); };

async function loadLooks(): Promise<void> {
  if (!shop) return;
  if (DEMO) {
    const x = await rpc<{ looks: Look[] } | null>('shop_extras', { p_shop_id: shop.id }).catch(() => null);
    looks = (x?.looks || []).map((l) => ({ id: l.id, photo: l.photo, caption: l.caption, product_ids: l.items.map((i) => i.id), is_active: true }));
    return;
  }
  looks = check(await sb.from('looks').select('id,photo,caption,product_ids,is_active').eq('shop_id', shop.id).order('created_at', { ascending: false })) as LookRow[];
}

async function loadReviews(): Promise<void> {
  if (!shop) return;
  if (DEMO) {
    const x = await rpc<{ reviews: { items: Review[] } } | null>('shop_extras', { p_shop_id: shop.id }).catch(() => null);
    sellerReviews = x?.reviews.items || [];
    return;
  }
  sellerReviews = check(await sb.rpc('seller_reviews', { p_shop_id: shop.id })) as Review[];
}

const totalStock = (p: ProductRow) => p.variants.reduce((a, v) => a + v.quantity, 0);
const FILTERS: Record<ProdFilter, (p: ProductRow) => boolean> = {
  all: () => true,
  low: (p) => p.is_active && p.variants.some((v) => v.quantity === 1),
  out: (p) => p.is_active && totalStock(p) === 0,
  nophoto: (p) => p.photos.length === 0,
  hidden: (p) => !p.is_active,
};

function prodHtml(): string {
  const bar = `<div class="toolbar"><button class="btn" id="add" type="button">${esc(t('p.add'))}</button>
    <button class="btn small ghost" id="bulk" type="button">${esc(t('bk.btn'))}</button>
    ${products.length ? `<button class="btn small ghost" id="confirm" type="button">${esc(t('p.confirm'))}</button>` : ''}</div>`;
  if (products.length === 0) return bar + emptyBox(t('p.empty.h'), t('p.empty.p'));
  const q = prodQuery.trim().toLowerCase();
  const list = products.filter(FILTERS[prodFilter]).filter((p) => !q || p.title.toLowerCase().includes(q));
  const count = (f: ProdFilter) => products.filter(FILTERS[f]).length;
  const chips = (['all', 'low', 'out', 'nophoto', 'hidden'] as ProdFilter[])
    .filter((f) => f === 'all' || count(f) > 0 || prodFilter === f)
    .map((f) => `<button type="button" class="chip" data-pf="${f}" aria-pressed="${prodFilter === f}">${esc(t(`pl.f.${f}`))} <span>${count(f)}</span></button>`).join('');
  return `${bar}
    <div class="prodtools"><input class="input" id="pq" type="search" placeholder="${esc(t('pl.search'))}" value="${esc(prodQuery)}" aria-label="${esc(t('pl.search'))}">
      <div class="scroller chips">${chips}</div></div>
    ${list.length === 0 ? `<p class="muted" style="margin-top:14px">${esc(t('pl.none'))}</p>` : `<div class="panel">${list.map((p) => {
      const total = totalStock(p);
      const flags = [
        !p.is_active ? `<span class="badge">${esc(t('p.hidden'))}</span>` : '',
        p.is_active && total === 0 ? `<span class="badge bad">${esc(t('pl.b.out'))}</span>` : '',
        p.is_active && total > 0 && p.variants.some((v) => v.quantity === 1) ? `<span class="badge warn">${esc(t('pl.b.low'))}</span>` : '',
        p.photos.length === 0 ? `<span class="badge">${esc(t('pl.b.nophoto'))}</span>` : '',
      ].join(' ');
      return `<div class="row">
    <img class="thumb" src="${esc(photoUrl(p.photos[0], 's'))}" alt="" width="60" height="80" loading="lazy">
    <div class="grow">
      <div><b>${esc(p.title)}</b> ${flags}</div>
      <div class="small muted">${money(p.price)} · ${esc(t('in.instock', { n: total }))}</div>
      ${p.variants.map((v) => `<div class="stockline"><span class="tag mini">${esc(v.size)}</span>${v.color ? `<span class="small muted">${esc(v.color)}</span>` : ''}
        <span class="stepper"><button type="button" data-step="-1" data-variant="${v.id}" aria-label="−">−</button><output>${v.quantity}</output><button type="button" data-step="1" data-variant="${v.id}" aria-label="+">+</button></span></div>`).join('')}
      <button class="btn small ghost" style="margin-top:10px" data-edit="${p.id}" type="button">${esc(t('p.edit'))}</button>
    </div></div>`;
    }).join('')}</div>`}
    ${looksSection()}`;
}

function shopHtml(): string {
  const s = shop!;
  const tplPrev: Record<string, string> = {
    atelier: '<i style="height:22px;background:var(--purple)"></i><i style="height:12px"></i>',
    boutique: '<i style="height:30px;background:var(--plum)"></i><i style="height:6px"></i>',
    bazaar: '<i style="height:10px;background:var(--purple)"></i><i style="height:26px"></i>',
  };
  return `<form id="shopform" class="panel" novalidate>
    <h3>${esc(t('br.h'))}</h3>
    <p class="hint" style="margin-top:4px">${esc(t('br.p'))} <a href="${esc(shopUrl(s.slug))}" target="_blank" rel="noopener">${esc(t('br.view'))}</a></p>
    <div class="field"><span>${esc(t('br.tpl'))}</span><div class="tpl" role="radiogroup">
      ${TEMPLATES.map((k) => `<label><input type="radio" name="s-tpl" value="${k}"${(s.template || 'atelier') === k ? ' checked' : ''}><span class="mini-prev">${tplPrev[k]}</span>${esc(t(`tpl.${k}`))}</label>`).join('')}
    </div><span class="hint" style="font-weight:400">${esc(t(`tpl.${s.template || 'atelier'}.p`))}</span></div>
    <div class="field"><span>${esc(t('br.color'))}</span><div class="swatches" role="radiogroup">
      ${BRAND_COLORS.map((c) => `<label style="background:${c}" title="${c}"><input type="radio" name="s-color" value="${c}"${(s.brand_color || '#644c7d') === c ? ' checked' : ''} aria-label="${c}"></label>`).join('')}
    </div></div>
    ${field(t('br.tagline'), `<input class="input" id="s-tagline" maxlength="80" value="${esc(s.tagline || '')}" placeholder="${esc(t('br.tagline.ph'))}">`)}
    <div class="field"><span>${esc(t('br.cover'))}</span><div class="imgpick">
      <img class="prev" src="${esc(photoUrl(s.cover_photo, 's'))}" alt="" width="96" height="60">
      <label class="btn small ghost">${esc(t(s.cover_photo ? 'br.change' : 'br.upload'))}<input type="file" id="s-cover" accept="image/*" hidden></label>
      ${s.cover_photo ? `<button class="btn small ghost" type="button" data-clearimg="cover_photo">${esc(t('br.remove'))}</button>` : ''}
    </div><span class="hint" style="font-weight:400">${esc(t('br.cover.hint'))}</span></div>
    <div class="field"><span>${esc(t('br.logo'))}</span><div class="imgpick">
      <img class="prev round" src="${esc(photoUrl(s.logo_photo, 's'))}" alt="" width="60" height="60">
      <label class="btn small ghost">${esc(t(s.logo_photo ? 'br.change' : 'br.upload'))}<input type="file" id="s-logo" accept="image/*" hidden></label>
      ${s.logo_photo ? `<button class="btn small ghost" type="button" data-clearimg="logo_photo">${esc(t('br.remove'))}</button>` : ''}
    </div></div>
    <h3 style="margin-top:24px">${esc(t('br.info'))}</h3>
    ${field(t('o.name'), `<input class="input" id="s-name" maxlength="60" value="${esc(s.name)}">`)}
    ${field(t('sh.desc'), `<textarea class="input" id="s-desc" maxlength="600">${esc(s.description || '')}</textarea>`)}
    ${field(t('o.kind'), `<select class="input" id="s-kind">${options(KINDS, s.kind, (k) => t(`kind.${k}`))}</select>`)}
    ${field(t('o.district'), `<select class="input" id="s-district">${options(DISTRICTS.includes(s.district || '') ? DISTRICTS : [s.district || '', ...DISTRICTS], s.district, (d) => d)}</select>`)}
    ${field(t('o.address'), `<input class="input" id="s-address" maxlength="160" value="${esc(s.address || '')}">`)}
    ${field(t('form.phone'), `<input class="input" id="s-phone" type="tel" maxlength="20" value="${esc(s.phone || '')}">`)}
    ${field('WhatsApp', `<input class="input" id="s-wa" type="tel" maxlength="20" value="${esc(s.whatsapp || '')}">`)}
    ${field(t('o.ig'), `<input class="input" id="s-ig" maxlength="40" autocapitalize="none" value="${esc(s.instagram || '')}">`)}
    ${field(t('sh.hours'), `<input class="input" id="s-hours" maxlength="80" value="${esc(s.working_hours || '')}">`)}
    ${field(t('sh.hold'), `<select class="input" id="s-hold">${options(['6', '12', '24', '48'].includes(String(s.hold_hours)) ? ['6', '12', '24', '48'] : [String(s.hold_hours), '6', '12', '24', '48'], String(s.hold_hours), (h) => h)}</select>`)}
    <h3 style="margin-top:24px">${esc(t('dl.h'))}</h3>
    <label class="field" style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="s-dlv" ${s.delivers ? 'checked' : ''} style="width:22px;height:22px"><span style="margin:0">${esc(t('dl.on'))}</span></label>
    <p class="hint">${esc(t('dl.on.hint'))}</p>
    ${field(t('dl.zones'), `<input class="input" id="s-dzones" maxlength="160" value="${esc(s.delivery_zones || '')}" placeholder="${esc(t('dl.zones.ph'))}">`)}
    ${field(t('dl.price'), `<input class="input" id="s-dprice" maxlength="80" value="${esc(s.delivery_price || '')}" placeholder="${esc(t('dl.price.ph'))}">`)}
    ${field(t('dl.terms'), `<textarea class="input" id="s-dterms" maxlength="300" placeholder="${esc(t('dl.terms.ph'))}">${esc(s.delivery_terms || '')}</textarea>`)}
    <label class="field" style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="s-pub" ${s.is_published ? 'checked' : ''} style="width:22px;height:22px"><span style="margin:0">${esc(t('sh.pub'))}</span></label>
    <button class="btn block" style="margin-top:16px" type="submit">${esc(t('sh.save'))}</button>
  </form>
  <div class="panel"><h3>${esc(t('sh.tg.h'))}</h3>
    ${telegramOn ? `<p style="margin-top:8px"><span class="badge ok">${esc(t('sh.tg.on'))}</span></p>` : `<button class="btn ghost" style="margin-top:12px" id="tg" type="button">${esc(t('sh.tg.btn'))}</button><p class="hint" id="tg-note"></p>`}
  </div>
  <div class="panel"><h3>${esc(t('inv.h'))}</h3>
    <p class="small muted" style="margin-top:6px">${esc(t('inv.count', { n: members || 1 }))}</p>
    <p class="hint">${esc(t('inv.p'))}</p>
    ${inviteLink ? `<div class="linkbox"><code>${esc(inviteLink.replace(/^https?:\/\//, ''))}</code>
      <button class="btn small" id="inv-copy" type="button">${esc(t('d.link.copy'))}</button></div>
      <p class="hint">${esc(t('inv.once'))}</p>
      <a class="btn small ghost" style="margin-top:8px" href="https://wa.me/?text=${encodeURIComponent(t('inv.msg', { s: s.name, l: inviteLink }))}" target="_blank" rel="noopener">${esc(t('inv.wa'))}</a>`
    : `<button class="btn ghost" style="margin-top:12px" id="inv" type="button">${esc(t('inv.btn'))}</button>`}
    ${members > 1 ? `<button class="btn small danger" style="margin-top:12px;display:flex" id="leave" type="button">${esc(t('inv.leave'))}</button>` : ''}
  </div>
  <button class="btn ghost block" style="margin-top:14px" id="signout" type="button">${esc(t('sh.out'))}</button>`;
}

// ---------------- product editor ----------------
function drawEditor(): void {
  if (!draft) return;
  const d = draft;
  let sheet = $('#sheet');
  if (!sheet) { sheet = document.createElement('div'); sheet.id = 'sheet'; sheet.className = 'sheet'; document.body.appendChild(sheet); }
  const quick = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '42', '44', '46', '48', '50', '52', '36', '37', '38', '39', '40', t('e.one')];
  sheet.innerHTML = `<div class="sheet-head"><div class="wrap"><b>${esc(t(d.id ? 'e.edit' : 'e.new'))}</b>
      <button class="btn small ghost" id="e-close" type="button">${esc(t('e.close'))}</button></div></div>
    <form class="sheet-body" id="editor" novalidate>
      <div class="block-title">${esc(t('e.photos'))}</div>
      <div class="photos">
        ${d.photos.map((ph, i) => `<div class="slot"><img src="${esc(photoUrl(ph, 's'))}" alt=""><button type="button" data-rmphoto="${i}" aria-label="×">×</button></div>`).join('')}
        ${d.photos.length < 4 ? `<label class="add" aria-label="+">+<input type="file" id="e-file" accept="image/*" multiple hidden></label>` : ''}
      </div>
      ${d.photos.length && !d.photos[0].startsWith('demo/') ? `<button class="btn small ghost" style="margin-top:10px" id="e-ai" type="button">${esc(t('ai.btn'))}</button><p class="hint">${esc(t('ai.hint'))}</p>` : ''}
      ${field(t('e.title'), `<input class="input" id="e-title" maxlength="80" value="${esc(d.title)}">`)}
      ${field(t('e.cat'), `<select class="input" id="e-cat">${options(CATEGORIES, d.category, (c) => t(`cat.${c}`))}</select>`)}
      ${field(t('e.col'), `<input class="input" id="e-col" maxlength="30" list="e-cols" value="${esc(d.collection)}" placeholder="${esc(t('e.col.ph'))}"><datalist id="e-cols">${[...new Set(products.map((p) => p.collection).filter(Boolean))].map((c) => `<option value="${esc(c as string)}">`).join('')}</datalist>`, esc(t('e.col.hint')))}
      ${field(t('e.price'), `<input class="input" id="e-price" inputmode="numeric" maxlength="8" value="${esc(d.price)}">`)}
      ${field(t('e.old'), `<input class="input" id="e-old" inputmode="numeric" maxlength="8" value="${esc(d.old_price)}">`)}
      ${field(t('e.desc'), `<textarea class="input" id="e-desc" maxlength="1000">${esc(d.description)}</textarea>`)}
      <div class="block-title">${esc(t('e.sizes'))}</div>
      <p class="hint" style="margin:0 0 8px">${esc(t('e.quick'))}</p>
      <div class="tags">${quick.map((q) => `<button type="button" class="tag mini" style="min-height:34px;cursor:pointer" data-quick="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      <div id="e-variants">${d.variants.map((v, i) => `<div class="vrow" data-i="${i}">
        <input class="input" data-f="size" maxlength="12" placeholder="${esc(t('e.size'))}" value="${esc(v.size)}">
        <input class="input" data-f="color" maxlength="30" placeholder="${esc(t('e.color'))}" value="${esc(v.color)}">
        <span class="stepper"><button type="button" data-vstep="-1">−</button><output>${v.quantity}</output><button type="button" data-vstep="1">+</button></span>
        <button type="button" class="iconbtn" data-rmvar="${i}" aria-label="×">×</button></div>`).join('')}</div>
      <button class="btn small ghost" style="margin-top:10px" id="e-addvar" type="button">${esc(t('e.addsize'))}</button>
      <label class="field" style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="e-active" ${d.is_active ? 'checked' : ''} style="width:22px;height:22px"><span style="margin:0">${esc(t('e.active'))}</span></label>
      <p class="error" id="e-err" hidden></p>
      <button class="btn block" style="margin-top:16px" type="submit">${esc(t('e.save'))}</button>
      ${d.id ? `<button class="btn danger block" style="margin-top:10px" id="e-del" type="button">${esc(t('e.delete'))}</button>` : ''}
    </form>`;
}

/** Copy what is typed in the editor back into the draft before redrawing. */
function readEditor(): void {
  if (!draft || !$('#editor')) return;
  draft.title = val('#e-title'); draft.category = val('#e-cat'); draft.price = val('#e-price'); draft.collection = val('#e-col');
  draft.old_price = val('#e-old'); draft.description = val('#e-desc');
  draft.is_active = ($('#e-active') as HTMLInputElement).checked;
  document.querySelectorAll<HTMLElement>('#e-variants .vrow').forEach((row) => {
    const v = draft!.variants[Number(row.dataset.i)];
    if (!v) return;
    v.size = (row.querySelector('[data-f=size]') as HTMLInputElement).value.trim().toUpperCase();
    v.color = (row.querySelector('[data-f=color]') as HTMLInputElement).value.trim();
  });
}

function openEditor(p?: ProductRow): void {
  draft = p
    ? { id: p.id, title: p.title, description: p.description || '', category: p.category, price: String(p.price), old_price: p.old_price ? String(p.old_price) : '', photos: [...p.photos], is_active: p.is_active, collection: p.collection || '', variants: p.variants.map((v) => ({ size: v.size, color: v.color, quantity: v.quantity })) }
    : { id: null, title: '', description: '', category: 'dress', price: '', old_price: '', photos: [], is_active: true, collection: '', variants: [] };
  drawEditor();
}
function closeEditor(): void { draft = null; $('#sheet')?.remove(); }

/** Shrink a photo in the phone before upload: WebP where the browser can, JPEG otherwise. */
async function shrink(file: File, max: number): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * k);
  canvas.height = Math.round(bmp.height * k);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const toBlob = (type: string, q: number) => new Promise<Blob | null>((res) => canvas.toBlob(res, type, q));
  let blob = await toBlob('image/webp', 0.8);
  if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg', 0.8);
  if (blob && blob.size > 550_000) blob = await toBlob(blob.type, 0.6);
  if (!blob) throw new Error('photo');
  return blob;
}

/** Upload one picture in two sizes (large + 400 px) into the shop's folder; returns the large one's path. */
async function uploadImage(file: File, max = 1200): Promise<string> {
  if (!shop) throw new Error('photo');
  const key = crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2);
  const large = await shrink(file, max);
  const small = await shrink(file, 400);
  const ext = large.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${shop.id}/${key}_l.${ext}`;
  const store = sb.storage.from(PHOTO_BUCKET);
  const up1 = await store.upload(path, large, { contentType: large.type, cacheControl: '31536000' });
  const up2 = await store.upload(path.replace('_l.', '_s.'), small, { contentType: small.type, cacheControl: '31536000' });
  if (up1.error || up2.error) throw up1.error || up2.error;
  return path;
}

async function addPhotos(files: FileList): Promise<void> {
  if (!draft || !shop) return;
  readEditor();
  toast(t('e.uploading'));
  for (const file of Array.from(files).slice(0, 4 - draft.photos.length)) {
    try { draft.photos.push(await uploadImage(file)); } catch { toast(t('e.err.photo')); }
  }
  drawEditor();
}

/** Cover (wide, 1600 px) or logo (square, 400 px): uploaded and saved straight away. */
async function setShopImage(column: 'cover_photo' | 'logo_photo', file: File | null): Promise<void> {
  if (!shop) return;
  try {
    if (file) toast(t('e.uploading'));
    const path = file ? await uploadImage(file, column === 'cover_photo' ? 1600 : 400) : null;
    check(await sb.from('shops').update({ [column]: path }).eq('id', shop.id));
    shop[column] = path;
    toast(t('sh.saved'));
  } catch (e) { fail(e); }
  drawDash();
}

/** AI listing helper: suggests title, category and description from the first photo.
 *  It only fills empty fields (and the category); the seller always checks before saving. */
async function fillFromPhoto(btn: HTMLButtonElement): Promise<void> {
  if (!draft) return;
  readEditor();
  btn.disabled = true;
  btn.textContent = t('ai.wait');
  try {
    const token = (await sb.auth.getSession()).data.session?.access_token || '';
    const res = await fetch(`${BASE}api/ai/listing`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ photo: draft.photos[0] }),
    });
    const r = await res.json().catch(() => ({ error: 'ai_unavailable' }));
    if (!res.ok || r.error) throw new Error(r.error || 'ai_unavailable');
    if (!draft.title && r.title) draft.title = r.title;
    if (r.category) draft.category = r.category;
    if (!draft.description && (r.description || r.color)) draft.description = [r.description, r.color ? `${t('e.color')}: ${r.color}.` : ''].filter(Boolean).join(' ');
    drawEditor();
    toast(t('ai.done'));
  } catch (e) {
    const m = (e as Error).message;
    toast(t(m === 'not_clothing' ? 'ai.notcloth' : m === 'ai_limit' ? 'ai.limit' : 'ai.fail'));
    btn.disabled = false;
    btn.textContent = t('ai.btn');
  }
}

// ---------------- bulk upload ----------------
const catLabels = () => Object.fromEntries(CATEGORIES.map((c) => [c, t(`cat.${c}`)]));
const existing = (title: string) => products.find((p) => p.title.trim().toLowerCase() === title.toLowerCase());

function drawBulk(): void {
  if (!bulk) return;
  let sheet = $('#sheet');
  if (!sheet) { sheet = document.createElement('div'); sheet.id = 'sheet'; sheet.className = 'sheet'; document.body.appendChild(sheet); }
  const rows = bulk.rows;
  const bad = rows.filter((r) => r.errors.length).length;
  const fresh = rows.filter((r) => !r.errors.length && !existing(r.title)).length;
  const upd = rows.filter((r) => !r.errors.length && existing(r.title)).length;
  const tpl = `data:text/csv;charset=utf-8,${encodeURIComponent(templateCsv())}`;
  sheet.innerHTML = `<div class="sheet-head"><div class="wrap"><b>${esc(t('bk.h'))}</b>
      <button class="btn small ghost" id="bk-close" type="button">${esc(t('e.close'))}</button></div></div>
    <form class="sheet-body" id="bulkform" novalidate>
      <p class="muted">${esc(t('bk.p'))}</p>
      <ol class="small bk-steps"><li>${esc(t('bk.s1'))} <a href="${tpl}" download="taila-tovary.csv">${esc(t('bk.tpl'))}</a></li>
        <li>${esc(t('bk.s2'))}</li><li>${esc(t('bk.s3'))}</li></ol>
      ${field(t('bk.paste'), `<textarea class="input bk-text" id="bk-text" spellcheck="false" placeholder="${esc(t('bk.ph'))}">${esc(bulk.text)}</textarea>`)}
      <label class="btn small ghost" style="margin-top:8px">${esc(t('bk.file'))}<input type="file" id="bk-file" accept=".csv,.tsv,.txt,text/csv,text/plain,.xlsx,.xls" hidden></label>
      <button class="btn small" style="margin-top:8px" id="bk-check" type="button">${esc(t('bk.check'))}</button>
      ${rows.length ? `<div class="block-title">${esc(t('bk.preview'))}</div>
        <p class="small">${esc(t('bk.sum', { n: fresh, u: upd }))}${bad ? ` <b class="bk-bad">${esc(t('bk.sum.bad', { n: bad }))}</b>` : ''}</p>
        <div class="bk-list">${rows.map((r) => `<div class="bk-row${r.errors.length ? ' bad' : ''}">
          <div class="small muted">${esc(t('bk.line', { n: r.line }))} · ${esc(r.errors.length ? t('bk.st.bad') : existing(r.title) ? t('bk.st.upd') : t('bk.st.new'))}</div>
          <div><b>${esc(r.title || '—')}</b> · ${esc(t(`cat.${r.category}`))} · ${money(r.price)}</div>
          <div class="small">${r.sizes.map((x) => `${esc(x.size)}×${x.quantity}`).join('  ')}${r.color ? ` · ${esc(r.color)}` : ''}${r.collection ? ` · ${esc(r.collection)}` : ''}</div>
          ${r.errors.map((k) => `<div class="error">${esc(t(k))}</div>`).join('')}</div>`).join('')}</div>
        <label class="field" style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="bk-active" checked style="width:22px;height:22px"><span style="margin:0">${esc(t('bk.active'))}</span></label>
        <p class="hint">${esc(t('bk.photos'))}</p>
        <p class="error" id="bk-err" hidden></p>
        <button class="btn block" style="margin-top:12px" type="submit" ${bad || !(fresh + upd) ? 'disabled' : ''}>${esc(t('bk.save', { n: fresh + upd }))}</button>` : ''}
    </form>`;
}

function checkBulk(): void {
  if (!bulk) return;
  bulk.text = ($('#bk-text') as HTMLTextAreaElement).value;
  bulk.rows = parseTable(bulk.text, { categoryLabels: catLabels(), oneSize: t('e.one') });
  if (!bulk.rows.length) toast(t('bk.empty'));
  drawBulk();
  $('.bk-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function saveBulk(): Promise<void> {
  if (!bulk || !shop) return;
  const active = ($('#bk-active') as HTMLInputElement).checked;
  const items = bulk.rows.filter((r) => !r.errors.length).map((r) => {
    const old = existing(r.title);
    // Updating an existing product: new price and sizes, keep its photos and anything the table leaves empty.
    return {
      line: r.line, id: old?.id ?? null, title: r.title, category: r.category, price: r.price, old_price: r.old_price,
      description: r.description || old?.description || '', collection: r.collection || old?.collection || '',
      photos: old?.photos ?? [], is_active: old ? old.is_active : active,
      variants: r.sizes.map((x) => ({ size: x.size, color: r.color.includes(', ') ? '' : r.color, quantity: x.quantity })),
    };
  });
  const btn = $('#bulkform button[type=submit]') as HTMLButtonElement;
  const err = $('#bk-err');
  btn.disabled = true;
  try {
    const n = check(await sb.rpc('bulk_save_products', { p_shop_id: shop.id, p_products: items })) as number;
    bulk = null; $('#sheet')?.remove();
    toast(t('bk.saved', { n }));
    await loadProducts(); drawDash();
  } catch (e) {
    // Database says e.g. "bad_variants@5": which problem, on which row of the table.
    const [code, line] = String((e as Error).message).split('@');
    err.textContent = (line ? t('bk.line', { n: line }) + ': ' : '') + errText({ code });
    err.hidden = false; btn.disabled = false;
  }
}

async function saveDraft(): Promise<void> {
  if (!draft || !shop) return;
  readEditor();
  const err = $('#e-err');
  const show = (m: string) => { err.textContent = m; err.hidden = false; };
  const price = Number(draft.price.replace(/\s/g, ''));
  const old = draft.old_price ? Number(draft.old_price.replace(/\s/g, '')) : null;
  const variants = draft.variants.filter((v) => v.size);
  if (draft.title.length < 2) return show(t('e.err.title'));
  if (!Number.isInteger(price) || price < 0 || (old !== null && !Number.isInteger(old))) return show(t('e.err.price'));
  if (variants.length === 0) return show(t('err.bad_variants'));
  const btn = $('#editor button[type=submit]') as HTMLButtonElement;
  btn.disabled = true;
  try {
    check(await sb.rpc('save_product', { p_shop_id: shop.id, p_product: { id: draft.id, title: draft.title, description: draft.description, category: draft.category, price, old_price: old, photos: draft.photos, is_active: draft.is_active, collection: draft.collection, variants } }));
    closeEditor();
    toast(t('e.saved'));
    await loadProducts();
    drawDash();
  } catch (e) { show(errText(e)); btn.disabled = false; }
}

// ---------------- events ----------------
document.addEventListener('click', async (ev) => {
  const el = ev.target as HTMLElement;
  const hit = <T extends HTMLElement = HTMLElement>(sel: string) => el.closest<T>(sel);
  try {
    const mode = hit('[data-mode]');
    if (mode) { authMode = mode.dataset.mode as 'in' | 'up'; drawAuth(); return; }
    if (hit('#google')) { await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: here } }); return; }
    if (hit('#signout')) { rememberRole(null); await sb.auth.signOut(); return; }
    const tabBtn = hit('[data-tab]');
    if (tabBtn) { ev.preventDefault(); go(tabBtn.dataset.tab as Tab); return; }
    const goBtn = hit('[data-go]');
    if (goBtn) { if (goBtn.dataset.filter) prodFilter = goBtn.dataset.filter as ProdFilter; go(goBtn.dataset.go as Tab); return; }
    const pf = hit('[data-pf]');
    if (pf) { prodFilter = pf.dataset.pf as ProdFilter; drawDash(); return; }
    const period = hit('[data-days]');
    if (period) { days = Number(period.dataset.days); drawDash(); void refresh(); return; }
    const share = hit<HTMLButtonElement>('#share');
    if (share) {
      const url = share.dataset.link || '';
      if (navigator.share) { await navigator.share({ title: shop?.name, url }).catch(() => {}); }
      else { await navigator.clipboard.writeText(url); toast(t('d.link.copied')); }
      return;
    }
    const copy = hit('#copy');
    if (copy) { await navigator.clipboard.writeText(copy.dataset.link || ''); toast(t('d.link.copied')); return; }

    const res = hit('[data-res]');
    if (res) {
      (res as HTMLButtonElement).disabled = true;
      check(await sb.rpc('set_reservation_status', { p_id: res.dataset.res, p_status: res.dataset.to }));
      await loadReservations(); drawDash(); return;
    }
    const step = hit('[data-step]');
    if (step) {
      const v = products.flatMap((p) => p.variants).find((x) => x.id === step.dataset.variant);
      if (!v) return;
      const next = Math.max(0, Math.min(9999, v.quantity + Number(step.dataset.step)));
      if (next === v.quantity) return;
      v.quantity = next;
      (step.parentElement!.querySelector('output') as HTMLElement).textContent = String(next);
      check(await sb.from('stock').update({ quantity: next }).eq('variant_id', v.id));
      return;
    }
    if (hit('#confirm') && shop) { check(await sb.rpc('confirm_stock', { p_shop_id: shop.id })); toast(t('p.confirmed')); delete insights[7]; void refresh(); return; }
    if (hit('#add')) { openEditor(); return; }
    if (hit('#look-add')) { lookDraft = { id: null, photo: '', caption: '', product_ids: [], is_active: true }; drawLookEditor(); return; }
    const lk = hit('[data-look]');
    if (lk) { lookDraft = { ...looks[Number(lk.dataset.look)] }; lookDraft.product_ids = [...lookDraft.product_ids]; drawLookEditor(); return; }
    if (hit('#look-close')) { closeLook(); return; }
    const ldel = hit<HTMLButtonElement>('#look-del');
    if (ldel && lookDraft?.id) {
      if (!ldel.dataset.sure) { ldel.dataset.sure = '1'; ldel.textContent = t('lk.cab.del2'); return; }
      check(await sb.rpc('delete_look', { p_id: lookDraft.id }));
      closeLook(); await loadLooks(); drawDash(); return;
    }
    const rp = hit('[data-reply]');
    if (rp) { replyTo = rp.dataset.reply!; drawDash(); (document.querySelector('[data-replyform] textarea') as HTMLTextAreaElement | null)?.focus(); return; }
    if (hit('#bulk')) { bulk = { rows: [], text: '' }; drawBulk(); return; }
    if (hit('#bk-close')) { bulk = null; $('#sheet')?.remove(); return; }
    if (hit('#bk-check')) { checkBulk(); return; }
    const edit = hit('[data-edit]');
    if (edit) { openEditor(products.find((p) => p.id === edit.dataset.edit)); return; }

    // inside the editor
    if (hit('#e-close')) { closeEditor(); return; }
    const ai = hit<HTMLButtonElement>('#e-ai');
    if (ai && draft) { await fillFromPhoto(ai); return; }
    if (draft) {
      const quick = hit('[data-quick]');
      if (quick) { readEditor(); const s = quick.dataset.quick!; if (!draft.variants.some((v) => v.size === s && !v.color)) draft.variants.push({ size: s, color: '', quantity: 1 }); drawEditor(); return; }
      if (hit('#e-addvar')) { readEditor(); draft.variants.push({ size: '', color: '', quantity: 1 }); drawEditor(); return; }
      const rmv = hit('[data-rmvar]');
      if (rmv) { readEditor(); draft.variants.splice(Number(rmv.dataset.rmvar), 1); drawEditor(); return; }
      const rmp = hit('[data-rmphoto]');
      if (rmp) { readEditor(); draft.photos.splice(Number(rmp.dataset.rmphoto), 1); drawEditor(); return; }
      const vs = hit('[data-vstep]');
      if (vs) {
        const row = vs.closest<HTMLElement>('.vrow')!;
        const v = draft.variants[Number(row.dataset.i)];
        v.quantity = Math.max(0, Math.min(9999, v.quantity + Number(vs.dataset.vstep)));
        (row.querySelector('output') as HTMLElement).textContent = String(v.quantity);
        return;
      }
      const del = hit<HTMLButtonElement>('#e-del');
      if (del && draft.id) {
        if (!del.dataset.sure) { del.dataset.sure = '1'; del.textContent = t('e.delete2'); return; }
        check(await sb.from('products').delete().eq('id', draft.id));
        closeEditor(); toast(t('e.deleted')); await loadProducts(); drawDash(); return;
      }
    }
    const clear = hit('[data-clearimg]');
    if (clear && shop) { await setShopImage(clear.dataset.clearimg as 'cover_photo' | 'logo_photo', null); return; }
    if (hit('#inv') && shop) {
      const code = check(await sb.rpc('create_shop_invite', { p_shop_id: shop.id })) as string;
      inviteLink = `${here}?invite=${code}`;
      drawDash(); return;
    }
    if (hit('#inv-copy')) { await navigator.clipboard.writeText(inviteLink); toast(t('d.link.copied')); return; }
    const leave = hit<HTMLButtonElement>('#leave');
    if (leave && shop) {
      if (!leave.dataset.sure) { leave.dataset.sure = '1'; leave.textContent = t('inv.leave2'); return; }
      check(await sb.rpc('leave_shop', { p_shop_id: shop.id }));
      try { localStorage.removeItem('taila_shop'); } catch { /* ignore */ }
      toast(t('inv.left')); await route(); return;
    }
    if (hit('#tg') && shop) {
      const url = check(await sb.rpc('telegram_connect_link', { p_shop_id: shop.id })) as string | null;
      if (url) window.open(url, '_blank', 'noopener'); else $('#tg-note').textContent = t('sh.tg.soon');
    }
  } catch (e) { fail(e); void refresh(); }
});

document.addEventListener('submit', async (ev) => {
  const form = ev.target as HTMLFormElement;
  ev.preventDefault();
  try {
    if (form.id === 'auth') { await submitAuth(form); return; }
    if (form.id === 'editor') { await saveDraft(); return; }
    if (form.id === 'bulkform') { await saveBulk(); return; }
    if (form.id === 'lookform' && lookDraft && shop) {
      const err = $('#look-err');
      lookDraft.caption = val('#look-caption');
      lookDraft.is_active = ($('#look-active') as HTMLInputElement).checked;
      if (!lookDraft.photo) { err.textContent = t('lk.cab.err.photo'); err.hidden = false; return; }
      if (!lookDraft.product_ids.length || lookDraft.product_ids.length > 6) { err.textContent = t('lk.cab.err.items'); err.hidden = false; return; }
      check(await sb.rpc('save_look', { p_shop_id: shop.id, p_look: lookDraft }));
      closeLook(); toast(t('lk.cab.saved')); await loadLooks(); drawDash(); return;
    }
    if (form.dataset.replyform) {
      const text = String(new FormData(form).get('reply') || '');
      check(await sb.rpc('review_reply', { p_review_id: form.dataset.replyform, p_reply: text }));
      replyTo = null; await loadReviews(); drawDash(); toast(t('rv.reply.saved')); return;
    }
    if (form.id === 'onboard') {
      const err = $('#err');
      try {
        check(await sb.rpc('create_shop', { p_name: val('#o-name'), p_slug: val('#o-slug'), p_kind: val('#o-kind'), p_district: val('#o-district'), p_address: val('#o-address'), p_phone: val('#o-phone'), p_instagram: val('#o-ig') }));
        tab = 'prod';
        await route();
      } catch (e) { err.textContent = errText(e); err.hidden = false; }
      return;
    }
    if (form.id === 'shopform' && shop) {
      const patch = { name: val('#s-name'), description: val('#s-desc') || null, kind: val('#s-kind'), district: val('#s-district') || null, address: val('#s-address') || null, phone: val('#s-phone') || null, whatsapp: val('#s-wa') || null, instagram: val('#s-ig').replace(/^@/, '') || null, working_hours: val('#s-hours') || null, hold_hours: Number(val('#s-hold')), is_published: ($('#s-pub') as HTMLInputElement).checked, template: (document.querySelector<HTMLInputElement>('input[name=s-tpl]:checked')?.value || 'atelier'), brand_color: (document.querySelector<HTMLInputElement>('input[name=s-color]:checked')?.value || '#644c7d'), tagline: val('#s-tagline') || null,
        delivers: ($('#s-dlv') as HTMLInputElement).checked, delivery_zones: val('#s-dzones') || null, delivery_price: val('#s-dprice') || null, delivery_terms: val('#s-dterms') || null };
      check(await sb.from('shops').update(patch).eq('id', shop.id));
      Object.assign(shop, patch);
      toast(t('sh.saved'));
      drawDash();
    }
  } catch (e) { fail(e); }
});

document.addEventListener('input', (ev) => {
  const el = ev.target as HTMLInputElement;
  if (el.id === 'pq') {
    prodQuery = el.value; drawDash();
    const box = $('#pq') as HTMLInputElement; box.focus(); box.setSelectionRange(box.value.length, box.value.length);
    return;
  }
  if (el.id === 'o-name') { const s = $('#o-slug') as HTMLInputElement; if (!s.dataset.touched) s.value = slugify(el.value); $('#o-prev').textContent = s.value; }
  if (el.id === 'o-slug') { el.dataset.touched = '1'; el.value = el.value.toLowerCase().replace(/[^a-z0-9-]/g, ''); $('#o-prev').textContent = el.value; }
});
document.addEventListener('change', (ev) => {
  const el = ev.target as HTMLInputElement;
  if (el.id === 'e-file' && el.files?.length) void addPhotos(el.files);
  if (el.id === 'look-file' && el.files?.[0] && lookDraft) {
    const f = el.files[0];
    void uploadImage(f).then((path) => { if (lookDraft) { lookDraft.caption = val('#look-caption'); lookDraft.photo = path; drawLookEditor(); } }).catch(() => toast(t('e.err.photo')));
  }
  if (el.dataset.lookitem && lookDraft) {
    const id = el.dataset.lookitem;
    if (el.checked && lookDraft.product_ids.length >= 6) { el.checked = false; toast(t('lk.cab.err.items')); return; }
    lookDraft.product_ids = el.checked ? [...lookDraft.product_ids, id] : lookDraft.product_ids.filter((x) => x !== id);
    el.closest('.lp')?.classList.toggle('on', el.checked);
    const title = document.getElementById('look-items-h');
    if (title) title.textContent = t('lk.cab.items', { n: lookDraft.product_ids.length });
  }
  if (el.id === 'bk-file' && el.files?.[0] && bulk) {
    const f = el.files[0];
    if (/\.xlsx?$/i.test(f.name)) { toast(t('bk.xlsx')); el.value = ''; return; }
    void f.arrayBuffer().then((buf) => { ($('#bk-text') as HTMLTextAreaElement).value = decodeFile(buf); checkBulk(); });
  }
  if (el.id === 's-cover' && el.files?.[0]) void setShopImage('cover_photo', el.files[0]);
  if (el.id === 's-logo' && el.files?.[0]) void setShopImage('logo_photo', el.files[0]);
  if (el.name === 's-tpl') { const h = el.closest('.field')?.querySelector('.hint'); if (h) h.textContent = t(`tpl.${el.value}.p`); }
  if (el.id === 'switch') {
    shop = shops.find((s) => s.id === el.value) || shop;
    inviteLink = ''; members = 0; insights = {}; prodFilter = 'all'; prodQuery = ''; sellerReviews = null; looks = [];
    try { localStorage.setItem('taila_shop', shop!.id); } catch { /* ignore */ }
    void refresh(true);
  }
});

/** Switch screen; the address keeps the screen (#res, #stats…) so the back button and reloads work. */
function go(next: Tab): void {
  tab = next;
  if (location.hash.slice(1) !== next) history.replaceState(null, '', `#${next}`);
  drawDash(); scrollTo(0, 0); void refresh();
}
addEventListener('hashchange', () => { const h = location.hash.slice(1) as Tab; if (SELLER_TABS.some((m) => m.id === h) && h !== tab) go(h); });

/** Reload what the open tab shows. New reservations are checked every 30 seconds. */
async function refresh(force = false): Promise<void> {
  if (!shop || draft || bulk || lookDraft) return;
  if (DEMO) {
    if (tab === 'home' && !sellerReviews) await loadReviews();
    if (tab === 'prod' && !looks.length) await loadLooks();
    const d = tab === 'home' ? 7 : days;
    insights[d] = insights[d] || demoInsights(d, demoSource);
    drawDash(); return;
  }
  try {
    if (tab === 'res' || force) await loadReservations();
    if (tab === 'prod' || force) await loadProducts();
    if (tab === 'home') await loadReviews();
    if (tab === 'prod') await loadLooks();
    if (tab === 'home' || tab === 'stats') {
      const d = tab === 'home' ? 7 : days;
      insights[d] = check(await sb.rpc('shop_insights', { p_shop_id: shop.id, p_days: d })) as Insights;
    }
    if (tab === 'shop') {
      const row = check(await sb.from('shop_private').select('telegram_chat_id').eq('shop_id', shop.id).maybeSingle()) as { telegram_chat_id: number | null } | null;
      telegramOn = !!row?.telegram_chat_id;
      members = (check(await sb.rpc('shop_member_count', { p_shop_id: shop.id })) as number | null) || 1;
    }
    // Do not redraw while the seller is typing in the shop form.
    if (!(tab === 'shop' && document.activeElement && $('#shopform')?.contains(document.activeElement))) drawDash();
  } catch (e) { fail(e); }
}

async function acceptInvite(): Promise<void> {
  const code = pendingInvite();
  if (!code) return;
  try { localStorage.removeItem(INVITE_KEY); } catch { /* ignore */ }
  try {
    const got = check(await sb.rpc('accept_shop_invite', { p_code: code })) as { id: string; name: string };
    try { localStorage.setItem('taila_shop', got.id); } catch { /* ignore */ }
    toast(t('inv.joined', { s: got.name }));
  } catch (e) { toast(errText(e)); }
}

type DemoSource = Parameters<typeof demoInsights>[1];
let demoSource: DemoSource = [];

/** Example cabinet: products from the public demo shop, everything else generated. */
async function loadDemo(): Promise<void> {
  type Page = { shop: ShopRow; products: { id: string; title: string; price: number; old_price: number | null; category: string; collection: string | null; photos: string[]; variants: { id: string; size: string; color: string; qty: number }[] }[] };
  const page = await rpc<Page>('get_shop_page', { p_slug: 'demo-aiym' });
  shop = { ...page.shop, is_published: true };
  shops = [shop];
  products = page.products.map((p) => ({
    id: p.id, title: p.title, description: null, category: p.category, price: p.price, old_price: p.old_price,
    photos: p.photos, is_active: true, collection: p.collection,
    variants: p.variants.map((v, i) => ({ id: v.id, size: v.size, color: v.color, sort: i, quantity: v.qty })),
  }));
  demoSource = page.products.map((p) => ({ id: p.id, title: p.title, price: p.price, category: p.category, photos: p.photos, variants: p.variants }));
  reservations = demoReservations(demoSource);
  const start = location.hash.slice(1) as Tab;
  if (SELLER_TABS.some((m) => m.id === start)) tab = start;
  void refresh();
}

// In the example nothing can be changed: only moving around is allowed.
if (DEMO) {
  const allowed = '[data-tab],[data-go],[data-pf],[data-days],#share,#copy,a[href],#pq,#bk-close,#e-close,[data-look],#look-close,[data-reply],#bulk,#bk-check,#bk-file';
  document.addEventListener('click', (ev) => {
    const el = ev.target as HTMLElement;
    if (el.closest('button, [role=tab], input[type=checkbox], label') && !el.closest(allowed)) {
      ev.preventDefault(); ev.stopImmediatePropagation(); toast(t('demo.ro'));
    }
  }, true);
  document.addEventListener('submit', (ev) => { ev.preventDefault(); ev.stopImmediatePropagation(); toast(t('demo.ro')); }, true);
  document.addEventListener('change', (ev) => {
    if ((ev.target as HTMLElement).id !== 'pq') { ev.stopImmediatePropagation(); toast(t('demo.ro')); }
  }, true);
}

async function route(): Promise<void> {
  clearInterval(timer);
  if (DEMO) { await loadDemo().catch((e) => fail(e)); return; }
  const { data } = await sb.auth.getSession();
  if (!data.session) { shop = null; closeEditor(); drawAuth(pendingInvite() ? t('inv.signin') : ''); return; }
  try {
    await acceptInvite();
    await loadShops();
    if (!shop) { drawOnboard(); return; }
    const start = location.hash.slice(1) as Tab;
    if (SELLER_TABS.some((m) => m.id === start)) tab = start;
    await Promise.all([loadReservations(), loadProducts()]);
    drawDash();
    void refresh();
    timer = window.setInterval(() => { if ((tab === 'res' || tab === 'home') && !document.hidden) { delete insights[7]; void refresh(true); } }, 60000);
  } catch (e) {
    app.innerHTML = emptyBox(errText(e), '', `<button class="btn small" type="button" id="reload">${esc(t('retry'))}</button>`);
    $('#reload')?.addEventListener('click', () => location.reload());
  }
}

let lastUser: string | null | undefined;
sb.auth.onAuthStateChange((_event, session) => {
  // Only react when the signed-in person changes (not on every token refresh).
  const user = session?.user.id ?? null;
  if (user === lastUser) return;
  lastUser = user;
  setTimeout(() => void route(), 0);
});
