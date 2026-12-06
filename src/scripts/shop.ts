// Shop page: one call loads the shop (with its branding) and all its products with sizes.
// Collections, size filter and sorting all run in the browser on that one answer.
import { rpc, esc, sortSizes, qs, waNumber, photoUrl, $, BASE } from '../lib/api';
import { t } from '../i18n';
import { card, emptyBox, errText, monogram, deliveryLine, TEMPLATES, type Shop, type Variant } from '../lib/ui';
import { wireFavs } from '../lib/favs';
import { lookCard, reviewsSection, stars, type Look, type ReviewSummary } from '../lib/looks';

wireFavs();

type Product = {
  id: string; title: string; price: number; old_price: number | null; category: string; photos: string[];
  collection: string | null; is_new: boolean; variants: Variant[];
};
type Page = { shop: Shop; products: Product[] } | null;
type Sort = 'new' | 'cheap' | 'dear';

const app = $('#app');
// The address comes from ?s=... (and later from a short path like /aiym).
const slug = qs('s') || decodeURIComponent(location.pathname.replace(BASE, '').replace(/^shop\/?/, '').replace(/\/$/, ''));
let data: Page = null;
let size = '';
let col = '';            // '' = all, '~new', '~sale', or a collection name
let sort: Sort = 'new';
/** Looks and reviews: loaded after the products, so the page shows without waiting for them. */
let extras: { looks: Look[]; reviews: ReviewSummary } | null = null;
let allReviews = false;

const SIZE_KEY = 'taila_size';
const inStock = (p: Product) => p.variants.filter((v) => v.qty > 0).map((v) => v.size);
const onSale = (p: Product) => !!p.old_price && p.old_price > p.price;

/** Collections shown as tabs: All, New, Sale, then the seller's own, each with a count. */
function collections(list: Product[]): { id: string; label: string; n: number }[] {
  const tabs = [{ id: '', label: t('all'), n: list.length }];
  const fresh = list.filter((p) => p.is_new).length;
  const sale = list.filter(onSale).length;
  if (fresh && fresh < list.length) tabs.push({ id: '~new', label: t('col.new'), n: fresh });
  if (sale) tabs.push({ id: '~sale', label: t('col.sale'), n: sale });
  const own = new Map<string, number>();
  list.forEach((p) => { if (p.collection) own.set(p.collection, (own.get(p.collection) || 0) + 1); });
  own.forEach((n, name) => tabs.push({ id: name, label: name, n }));
  return tabs;
}

function visible(list: Product[]): Product[] {
  const out = list.filter((p) =>
    (col === '' || (col === '~new' ? p.is_new : col === '~sale' ? onSale(p) : p.collection === col)) &&
    (size === '' || inStock(p).includes(size)));
  if (sort === 'cheap') out.sort((a, b) => a.price - b.price);
  if (sort === 'dear') out.sort((a, b) => b.price - a.price);
  return out;
}

function draw(): void {
  if (!data) return;
  const s = data.shop;
  const products = data.products;
  const template = TEMPLATES.includes(s.template as never) ? s.template : 'atelier';
  const brand = /^#[0-9a-f]{6}$/.test(s.brand_color || '') ? s.brand_color : '#644c7d';
  const wa = waNumber(s.whatsapp || s.phone);
  const sizes = sortSizes(products.flatMap(inStock));
  const tabs = collections(products);
  const list = visible(products);
  const where = [t(`kind.${s.kind}`), s.district].filter(Boolean).join(', ');

  app.className = `shop t-${template}`;
  app.style.setProperty('--brand', brand as string);
  document.title = `${s.name} — TAILA`;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', brand as string);

  app.innerHTML = `
    <header class="cover${s.cover_photo ? '' : ' plain'}">
      ${s.cover_photo ? `<img src="${esc(photoUrl(s.cover_photo, 'l'))}" alt="" fetchpriority="high">` : ''}
      <div class="wrap">
        ${monogram(s.name, s.logo_photo)}
        <div class="head">
          <h1>${esc(s.name)}</h1>
          ${s.tagline ? `<p class="tagline">${esc(s.tagline)}</p>` : ''}
          ${extras?.reviews.count ? `<a class="rating" href="#reviews">${stars(Math.round(extras.reviews.avg || 0))} ${esc(String(extras.reviews.avg))} · ${esc(t('rv.count', { n: extras.reviews.count }))}</a>` : ''}
          <p class="meta">${esc(where)}${s.working_hours ? `, ${esc(s.working_hours)}` : ''}</p>
        </div>
        <div class="shop-actions">
          ${wa ? `<a class="btn small" href="https://wa.me/${wa}" target="_blank" rel="noopener">${esc(t('shop.wa'))}</a>` : ''}
          ${s.instagram ? `<a class="btn small ghost" href="https://instagram.com/${encodeURIComponent(s.instagram)}" target="_blank" rel="noopener">Instagram</a>` : ''}
          ${s.address ? `<a class="btn small ghost" href="https://2gis.kg/bishkek/search/${encodeURIComponent(s.address)}" target="_blank" rel="noopener">${esc(t('slip.map'))}</a>` : ''}
          ${s.phone ? `<a class="btn small ghost" href="tel:${esc(s.phone)}">${esc(t('shop.call'))}</a>` : ''}
        </div>
      </div>
    </header>
    ${tabs.length > 1 ? `<nav class="colbar" aria-label="${esc(t('col.label'))}"><div class="wrap scroller">
      ${tabs.map((c) => `<button type="button" class="chip" data-col="${esc(c.id)}" aria-pressed="${c.id === col}">${esc(c.label)}<span class="n">${c.n}</span></button>`).join('')}
    </div></nav>` : ''}
    <div class="wrap">
      ${s.is_demo ? `<p class="notice" style="margin-top:14px">${esc(t('demo.note'))}</p>` : ''}
      ${products.length ? `<div class="shop-tools">
        ${sizes.length > 1 ? `<div class="scroller" role="group" aria-label="${esc(t('item.size'))}">
          <button type="button" class="chip" data-size="" aria-pressed="${size === ''}">${esc(t('shop.allsizes'))}</button>
          ${sizes.map((x) => `<button type="button" class="tag" data-size="${esc(x)}" aria-pressed="${x === size}">${esc(x)}</button>`).join('')}
        </div>` : '<div style="flex:1"></div>'}
        <label class="sr" for="sort">${esc(t('sort.label'))}</label>
        <select id="sort">
          <option value="new"${sort === 'new' ? ' selected' : ''}>${esc(t('sort.new'))}</option>
          <option value="cheap"${sort === 'cheap' ? ' selected' : ''}>${esc(t('sort.cheap'))}</option>
          <option value="dear"${sort === 'dear' ? ' selected' : ''}>${esc(t('sort.dear'))}</option>
        </select>
      </div>` : ''}
      ${products.length === 0 ? emptyBox(t('shop.empty'), '') : ''}
      ${products.length > 0 && list.length === 0 ? emptyBox(t('home.empty.h'), t('shop.nomatch'), `<button class="btn ghost small" type="button" data-reset>${esc(t('home.reset'))}</button>`) : ''}
      <div class="grid">${list.map((p) => card({
        id: p.id, title: p.title, price: p.price, old_price: p.old_price, photo: p.photos[0], photo2: p.photos[1],
        sizes: inStock(p), isNew: p.is_new && products.some((q) => !q.is_new),
      })).join('')}</div>
      ${extras?.looks.length ? `<section class="looks-strip"><h2>${esc(t('lk.h2'))}</h2>
        <div class="scroller looks-row">${extras.looks.map((l) => lookCard(l, { shop: false })).join('')}</div></section>` : ''}
      <section class="about" aria-label="${esc(t('about.h'))}">
        <div>
          <h2 style="font-size:1.2rem">${esc(t('about.h'))}</h2>
          <p style="margin-top:8px;max-width:60ch">${esc(s.description || t('about.none'))}</p>
          <p class="small muted" style="margin-top:10px">${esc(t('about.hold', { h: s.hold_hours }))}</p>
          ${s.delivers ? `<p class="small" style="margin-top:6px"><b>${esc(t('dl.badge'))}</b>${deliveryLine(s) ? ` ${esc(deliveryLine(s))}` : ''}</p>` : ''}
        </div>
        <dl>
          ${s.address ? `<dt>${esc(t('slip.where'))}</dt><dd>${esc(s.address)}</dd>` : ''}
          ${s.working_hours ? `<dt>${esc(t('slip.hours'))}</dt><dd>${esc(s.working_hours)}</dd>` : ''}
          ${s.phone ? `<dt>${esc(t('form.phone'))}</dt><dd><a href="tel:${esc(s.phone)}">${esc(s.phone)}</a></dd>` : ''}
          ${s.instagram ? `<dt>Instagram</dt><dd><a href="https://instagram.com/${encodeURIComponent(s.instagram)}" target="_blank" rel="noopener">@${esc(s.instagram)}</a></dd>` : ''}
        </dl>
      </section>
      ${extras ? reviewsSection(extras.reviews, allReviews) : ''}
    </div>`;
}

app.addEventListener('click', (ev) => {
  const el = ev.target as HTMLElement;
  const b = el.closest<HTMLElement>('[data-size]');
  if (b) {
    size = b.dataset.size || '';
    try { if (size) localStorage.setItem(SIZE_KEY, size); else localStorage.removeItem(SIZE_KEY); } catch { /* private mode */ }
    draw(); return;
  }
  const c = el.closest<HTMLElement>('[data-col]');
  if (c) { col = c.dataset.col || ''; draw(); return; }
  if (el.closest('[data-reset]')) { size = ''; col = ''; draw(); return; }
  if (el.closest('[data-allreviews]')) { allReviews = true; draw(); return; }
  if (el.closest('#retry')) void load();
});
app.addEventListener('change', (ev) => {
  const el = ev.target as HTMLSelectElement;
  if (el.id === 'sort') { sort = el.value as Sort; draw(); }
});

async function load(): Promise<void> {
  try {
    data = slug ? await rpc<Page>('get_shop_page', { p_slug: slug }) : null;
    if (!data) {
      app.innerHTML = `<div class="wrap">${emptyBox(t('shop.notfound.h'), t('shop.notfound.p'), `<a class="btn small" href="${BASE}shops/">${esc(t('nav.shops'))}</a>`)}</div>`;
      return;
    }
    // Remember the shopper's size between shops, if this shop has it.
    let saved = '';
    try { saved = localStorage.getItem(SIZE_KEY) || ''; } catch { /* private mode */ }
    if (saved && data.products.some((p) => inStock(p).includes(saved))) size = saved;
    draw();
    rpc('track_view', { p_shop_id: data.shop.id }).catch(() => { /* counting must never disturb the page */ });
    rpc<{ looks: Look[]; reviews: ReviewSummary } | null>('shop_extras', { p_shop_id: data.shop.id })
      .then((x) => { if (x && (x.looks.length || x.reviews.count)) { extras = x; draw(); } }).catch(() => { /* optional */ });
  } catch (e) {
    app.innerHTML = `<div class="wrap">${emptyBox(errText(e), '', `<button class="btn small" id="retry" type="button">${esc(t('retry'))}</button>`)}</div>`;
  }
}
void load();
