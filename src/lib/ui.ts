// Pieces of interface shared by several pages.
import { BASE, esc, money, photoUrl, sortSizes, waNumber } from './api';
import { t } from '../i18n';
import { isFav } from './favs';

export const CATEGORIES = ['dress', 'outerwear', 'top', 'bottom', 'shoes', 'kids', 'national', 'accessory', 'other'];
export const KINDS = ['shop', 'stall', 'sewing'];
// Assumption to check with sellers: do shoppers think in markets or in city districts?
export const DISTRICTS = ['Центр', 'Дордой', 'Ош базары', 'Аламедин', 'Мадина', 'Орто-Сай', 'Джал', 'Асанбай', 'Восток-5', 'Другое'];

export type Shop = {
  id: string; slug: string; name: string; kind: string; description: string | null;
  city: string; district: string | null; address: string | null; phone: string | null;
  whatsapp: string | null; instagram: string | null; working_hours: string | null;
  hold_hours: number; is_demo: boolean;
  template?: 'atelier' | 'boutique' | 'bazaar'; brand_color?: string; tagline?: string | null;
  cover_photo?: string | null; logo_photo?: string | null;
  // Delivery (migration 0021): free text written by the seller; TAILA does no logistics.
  delivers?: boolean; delivery_zones?: string | null; delivery_price?: string | null; delivery_terms?: string | null;
};

/** Colours a seller can pick for their shop. All are dark enough for white text on them. */
export const BRAND_COLORS = ['#644c7d', '#7a4b8c', '#8c2f39', '#a3472a', '#8a5a1c', '#2f5d3a', '#1f5c6b', '#2b3a67', '#3d3d45'];
export const TEMPLATES = ['atelier', 'boutique', 'bazaar'] as const;

/** A shop's logo, or its first letter in a stitched circle when there is no logo. */
export function monogram(name: string, logo?: string | null): string {
  return logo
    ? `<span class="mono"><img src="${esc(photoUrl(logo, 's'))}" alt="" width="64" height="64"></span>`
    : `<span class="mono" aria-hidden="true">${esc((name.trim()[0] || 'T').toUpperCase())}</span>`;
}
export type Variant = { id: string; size: string; color: string; qty: number; confirmed_at: string };
export type Reservation = {
  token: string; code: string; status: string; title: string; size: string; color: string;
  price: number; expires_at: string; created_at: string; product_id: string | null;
  photo?: string | null; shop: Shop;
  fulfilment?: 'pickup' | 'delivery'; delivery_address?: string | null; delivery_pay?: 'cash' | 'seller' | null;
};

/** The shop's own delivery terms in one line: "Весь Бишкек · 200 сом · ...". Empty when it does not deliver. */
export function deliveryLine(s: Shop): string {
  return s.delivers ? [s.delivery_zones, s.delivery_price, s.delivery_terms].filter(Boolean).join(' · ') : '';
}

/** Short shop link: taila.page/aiym (served by the worker). */
export const shopUrl = (slug: string) => `${BASE}${encodeURIComponent(slug)}`;
export const itemUrl = (id: string) => `${BASE}item/?id=${encodeURIComponent(id)}`;

/** One product tile. Fixed box so the page does not jump while photos load.
 *  A second photo shows on hover (mouse only); "New" and "−20%" flags sit on the photo. */
export function card(p: { id: string; title: string; price: number; old_price?: number | null; photo?: string | null; photo2?: string | null; sizes: string[]; sub?: string; isNew?: boolean }): string {
  const sizes = sortSizes(p.sizes);
  const shown = sizes.slice(0, 5).map((s) => `<span class="tag mini">${esc(s)}</span>`).join('');
  const more = sizes.length > 5 ? `<span class="tag mini">+${sizes.length - 5}</span>` : '';
  const off = p.old_price && p.old_price > p.price ? Math.round((1 - p.price / p.old_price) * 100) : 0;
  const flags = [p.isNew ? `<span class="flag">${esc(t('flag.new'))}</span>` : '', off >= 5 ? `<span class="flag sale">−${off}%</span>` : ''].join('');
  return `<div class="card"><a class="card-link" href="${itemUrl(p.id)}">
    <div class="ph"><img src="${esc(photoUrl(p.photo, 's'))}" alt="" width="300" height="400" loading="lazy" decoding="async">${p.photo2 ? `<img class="alt" src="${esc(photoUrl(p.photo2, 's'))}" alt="" width="300" height="400" loading="lazy" decoding="async">` : ''}${flags ? `<div class="flags">${flags}</div>` : ''}</div>
    <div class="t">${esc(p.title)}</div>
    <div class="p">${money(p.price)}${p.old_price ? `<s>${money(p.old_price)}</s>` : ''}</div>
    ${p.sub ? `<div class="s">${esc(p.sub)}</div>` : ''}
    <div class="tags">${shown}${more}</div>
  </a>${favButton(p.id)}</div>`;
}

/** Heart button: saves the item to favourites (in this phone, and in the account when signed in). */
export function favButton(id: string, big = false): string {
  return `<button type="button" class="fav${big ? ' big' : ''}" data-fav="${esc(id)}" aria-pressed="${isFav(id)}" aria-label="${esc(t('fav.label'))}">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg></button>`;
}

export function skeleton(n = 6): string {
  return Array.from({ length: n }, () => '<div class="card skeleton"><div class="ph"></div></div>').join('');
}

export function emptyBox(title: string, text: string, action = ''): string {
  return `<div class="empty"><h3>${esc(title)}</h3><p class="muted">${esc(text)}</p>${action ? `<div style="margin-top:14px">${action}</div>` : ''}</div>`;
}

/** Turn an error code from the database into a sentence the person can act on. */
export function errText(e: unknown): string {
  const code = (e as { code?: string; message?: string })?.code || (e as Error)?.message || 'server';
  const key = `err.${code}`;
  const text = t(key);
  return text === key ? t('err.server') : text;
}

export function when(iso: string): string {
  return new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
}

/** "Stock confirmed today / N days ago". Older than a week is shown as a warning. */
export function freshness(iso: string | undefined): { text: string; cls: string } {
  if (!iso) return { text: '', cls: '' };
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (days <= 0) return { text: t('fresh.today'), cls: 'ok' };
  if (days === 1) return { text: t('fresh.yesterday'), cls: 'ok' };
  if (days <= 7) return { text: t('fresh.days', { n: days }), cls: '' };
  return { text: t('fresh.old'), cls: 'warn' };
}

const STATUS_CLS: Record<string, string> = { pending: 'warn', confirmed: 'ok', picked_up: '', cancelled: 'bad', expired: 'bad' };
export function statusBadge(status: string, prefix: 'st' | 'rs' = 'st'): string {
  return `<span class="badge ${STATUS_CLS[status] || ''}">${esc(t(`${prefix}.${status}`))}</span>`;
}

/** The reservation slip a shopper shows in the shop. */
export function slip(r: Reservation, opts: { heading?: boolean } = {}): string {
  const s = r.shop;
  const active = r.status === 'pending' || r.status === 'confirmed';
  const dlv = r.fulfilment === 'delivery';
  const wa = waNumber(s.whatsapp || s.phone);
  const msg = encodeURIComponent(`Здравствуйте! Бронь ${r.code} на TAILA: ${r.title}, размер ${r.size}.${dlv ? ' Доставка.' : ''}`);
  // Skip the district when the address already starts with it ("Дордой, 3-й проход").
  const where = s.address && s.district && s.address.toLowerCase().startsWith(s.district.toLowerCase())
    ? s.address : [s.district, s.address].filter(Boolean).join(', ');
  return `<div class="slip" data-token="${esc(r.token)}">
    ${opts.heading ? `<h2>${esc(t('slip.title'))}</h2><p class="muted small" style="margin-top:4px">${esc(t(dlv ? 'slip.say.d' : 'slip.say'))}</p>` : ''}
    ${opts.heading && active && wa ? `<p class="notice" style="margin-top:10px">${esc(t('slip.next'))}</p>` : ''}
    <div class="code">${esc(r.code)}</div>
    <div>${statusBadge(r.status)}</div>
    <dl>
      <dt>${esc(t('slip.item'))}</dt><dd>${esc(r.title)}, ${esc(r.size)}${r.color ? `, ${esc(r.color)}` : ''}</dd>
      <dt>${esc(t('slip.price'))}</dt><dd>${money(r.price)}</dd>
      ${active ? `<dt>${esc(t('slip.until'))}</dt><dd>${esc(when(r.expires_at))}</dd>` : ''}
      <dt>${esc(t('slip.shop'))}</dt><dd><a href="${shopUrl(s.slug)}">${esc(s.name)}</a></dd>
      ${dlv ? `<dt>${esc(t('dl.how'))}</dt><dd>${esc(t('dl.delivery'))}${r.delivery_address ? `: ${esc(r.delivery_address)}` : ''}</dd>
      <dt>${esc(t('dl.pay'))}</dt><dd>${esc(t(r.delivery_pay === 'seller' ? 'dl.pay.seller' : 'dl.pay.cash'))}</dd>
      ${deliveryLine(s) ? `<dt>${esc(t('dl.terms'))}</dt><dd>${esc(deliveryLine(s))}</dd>` : ''}` : `
      ${where ? `<dt>${esc(t('slip.where'))}</dt><dd>${esc(where)}</dd>` : ''}
      ${s.working_hours ? `<dt>${esc(t('slip.hours'))}</dt><dd>${esc(s.working_hours)}</dd>` : ''}`}
    </dl>
    ${active ? `<div class="actions">
      ${wa ? `<a class="btn small" href="https://wa.me/${wa}?text=${msg}" target="_blank" rel="noopener">${esc(t('slip.wa'))}</a>` : ''}
      ${s.address && !dlv ? `<a class="btn small ghost" href="https://2gis.kg/bishkek/search/${encodeURIComponent(s.address)}" target="_blank" rel="noopener">${esc(t('slip.map'))}</a>` : ''}
      <button class="btn small danger" data-cancel="${esc(r.token)}">${esc(t('slip.cancel'))}</button>
    </div>` : ''}
  </div>`;
}
