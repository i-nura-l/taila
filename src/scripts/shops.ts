// "Shops" page: one call returns every published shop with a few product photos.
import { rpc, esc, photoUrl, $ } from '../lib/api';
import { t } from '../i18n';
import { emptyBox, errText, shopUrl, monogram, KINDS } from '../lib/ui';

type ShopCard = {
  slug: string; name: string; kind: string; district: string | null; tagline: string | null;
  brand_color: string; logo_photo: string | null; is_demo: boolean; count: number; photos: string[];
};

const app = $('#app');
const kinds = $('#kinds');
let shops: ShopCard[] = [];
let kind = '';

function draw(): void {
  const present = KINDS.filter((k) => shops.some((s) => s.kind === k));
  kinds.innerHTML = present.length > 1
    ? [`<button type="button" class="chip" data-kind="" aria-pressed="${kind === ''}">${esc(t('all'))}</button>`,
       ...present.map((k) => `<button type="button" class="chip" data-kind="${k}" aria-pressed="${kind === k}">${esc(t(`kind.${k}`))}</button>`)].join('')
    : '';
  const list = shops.filter((s) => !kind || s.kind === kind);
  if (list.length === 0) { app.innerHTML = emptyBox(t('shops.empty'), ''); return; }
  app.innerHTML = list.map((s) => {
    const thumbs = [0, 1, 2].map((i) => s.photos[i]
      ? `<img src="${esc(photoUrl(s.photos[i], 's'))}" alt="" width="120" height="160" loading="lazy" decoding="async">`
      : '<span></span>').join('');
    return `<a class="shopcard" href="${shopUrl(s.slug)}" style="--brand:${esc(s.brand_color)}">
      <div class="band2">${monogram(s.name, s.logo_photo)}
        <div><h3>${esc(s.name)}</h3><div class="sub">${esc(s.tagline || [t(`kind.${s.kind}`), s.district].filter(Boolean).join(', '))}</div></div>
      </div>
      <div class="thumbs">${thumbs}</div>
      <div class="foot2"><span>${esc([s.district, s.is_demo ? t('demo') : ''].filter(Boolean).join(', '))}</span><span>${esc(t('home.items', { n: s.count }))}</span></div>
    </a>`;
  }).join('');
}

kinds.addEventListener('click', (ev) => {
  const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-kind]');
  if (b) { kind = b.dataset.kind || ''; draw(); }
});
app.addEventListener('click', (ev) => { if ((ev.target as HTMLElement).closest('#retry')) void load(); });

async function load(): Promise<void> {
  try {
    shops = await rpc<ShopCard[]>('list_shops');
    draw();
  } catch (e) {
    app.innerHTML = emptyBox(errText(e), '', `<button class="btn small" id="retry" type="button">${esc(t('retry'))}</button>`);
  }
}
void load();
