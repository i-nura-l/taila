// Looks (outfit photos with tagged items) and shop reviews: shared by the Looks page,
// the shop page and the cabinet.
import { esc, money, photoUrl, BASE } from './api';
import { t } from '../i18n';
import { shopUrl } from './ui';

export type LookItem = { id: string; title: string; price: number; old_price: number | null; photo: string | null; sizes: string[] };
export type Look = { id: string; photo: string; caption: string | null; created_at: string; shop: { id: string; slug: string; name: string; brand_color: string }; items: LookItem[] };
export type Review = { id: string; author: string; rating: number; body: string | null; reply: string | null; product_title: string; created_at: string; hidden?: boolean };
export type ReviewSummary = { count: number; avg: number | null; items: Review[] };

export const stars = (n: number) => `<span class="stars" aria-label="${esc(t('rv.stars', { n }))}">${'★'.repeat(n)}<i>${'★'.repeat(5 - n)}</i></span>`;
const date = (iso: string) => new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });

/** One look: the outfit picture and the tagged items, each with its sizes in stock today. */
export function lookCard(l: Look, opts: { shop?: boolean; eager?: boolean } = {}): string {
  return `<article class="look">
    <img class="look-ph" src="${esc(photoUrl(l.photo, 'l'))}" alt="${esc(l.caption || t('lk.alt'))}" width="300" height="400" loading="${opts.eager ? 'eager' : 'lazy'}">
    <div class="look-body">
      ${opts.shop !== false ? `<a class="look-shop" href="${esc(shopUrl(l.shop.slug))}" style="--brand:${esc(l.shop.brand_color)}">${esc(l.shop.name)}</a>` : ''}
      ${l.caption ? `<p>${esc(l.caption)}</p>` : ''}
      <div class="look-items">${l.items.map((i) => `<a class="look-item" href="${BASE}item/?id=${esc(i.id)}">
          <img src="${esc(photoUrl(i.photo, 's'))}" alt="" width="48" height="64" loading="lazy">
          <span class="li-t">${esc(i.title)}</span>
          <span class="li-p">${money(i.price)}</span>
          <span class="li-s">${i.sizes.length ? esc(i.sizes.join(' · ')) : esc(t('lk.soldout'))}</span></a>`).join('')}</div>
    </div>
  </article>`;
}

/** Reviews on the shop page: average, count, the latest ones; the rest behind a button. */
export function reviewsSection(r: ReviewSummary, showAll = false): string {
  if (!r.count) return '';
  const list = showAll ? r.items : r.items.slice(0, 4);
  return `<section class="reviews" id="reviews">
    <h2>${esc(t('rv.h'))} <span class="rv-avg">${stars(Math.round(r.avg || 0))} ${esc(String(r.avg ?? ''))} · ${esc(t('rv.count', { n: r.count }))}</span></h2>
    <p class="hint">${esc(t('rv.only'))}</p>
    ${list.map((v) => reviewHtml(v)).join('')}
    ${!showAll && r.items.length > 4 ? `<button class="btn small ghost" type="button" data-allreviews>${esc(t('rv.more', { n: r.items.length - 4 }))}</button>` : ''}
  </section>`;
}

export function reviewHtml(v: Review, reply = ''): string {
  return `<div class="review">
    <div class="rv-top">${stars(v.rating)} <b>${esc(v.author)}</b> <span class="muted small">· ${esc(date(v.created_at))}</span></div>
    <div class="small muted">${esc(v.product_title)}</div>
    ${v.body ? `<p>${esc(v.body)}</p>` : ''}
    ${v.reply ? `<div class="rv-reply"><b>${esc(t('rv.shop'))}</b> ${esc(v.reply)}</div>` : ''}
    ${reply}
  </div>`;
}
