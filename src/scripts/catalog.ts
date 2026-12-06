// Catalogue page: one database call returns the items and the filter choices.
import { rpc, esc, sortSizes, qs, $ } from '../lib/api';
import { t } from '../i18n';
import { card, skeleton, emptyBox, errText, CATEGORIES, shopUrl } from '../lib/ui';
import { wireFavs } from '../lib/favs';

wireFavs();

type Item = { id: string; title: string; price: number; old_price: number | null; photo: string | null; shop_name: string; shop_slug: string; district: string | null; sizes: string[] };
type Facets = { sizes: string[]; size_groups?: Record<string, string[]>; categories?: string[]; districts: string[]; shops: { slug: string; name: string; district: string | null; kind: string; count: number }[] };
type Result = { items: Item[]; facets: Facets | null };

const PAGE = 24;
const state = { q: qs('q'), size: qs('size'), sg: qs('sg'), district: qs('district'), category: qs('cat'), offset: 0 };
// Shoe 40 and dress 40 are different sizes, so the picker shows them in separate rows.
const GROUPS = ['clothes', 'shoes', 'kids'];
const grid = $('#grid');
const summary = $('#summary');
const moreWrap = $('#more-wrap');
let facetsDrawn = false;
/** Which size type the picker shows (clothes / shoes / kids); picking a tab does not filter. */
let activeGroup = state.sg || 'clothes';
let lastFacets: Facets | null = null;
const ONE_SIZE = new Set(['ЕДИНЫЙ', 'ONE', 'ONE SIZE', 'ОДИН РАЗМЕР']);
let requestNo = 0;

function chip(label: string, value: string, group: string, current: string, cls = 'chip'): string {
  return `<button type="button" class="${cls}" data-group="${group}" data-value="${esc(value)}" aria-pressed="${value === current}">${esc(label)}</button>`;
}

function drawFacets(f: Facets): void {
  const groups = f.size_groups || {};
  const present = GROUPS.filter((g) => groups[g]?.length);
  if (!present.includes(activeGroup)) activeGroup = present[0] || 'clothes';
  lastFacets = f;
  // "One size" fits everyone, so it is not something to pick.
  const pickable = (list: string[]) => sortSizes(list).filter((s) => !ONE_SIZE.has(s.toUpperCase()));
  const current = `${state.sg}|${state.size}`;
  $('#sg-tabs').innerHTML = present.length > 1
    ? present.map((g) => `<button type="button" role="tab" data-sg="${g}" aria-selected="${g === activeGroup}">${esc(t(`sg.${g}`))}</button>`).join('')
    : '';
  $('#sizes').innerHTML = (present.length
    ? pickable(groups[activeGroup]).map((s) => chip(s, `${activeGroup}|${s}`, 'size', current, 'tag'))
    : pickable(f.sizes).map((s) => chip(s, `|${s}`, 'size', current, 'tag'))).join(''); // database without groups
  // Only categories that have something in stock (all of them if the database does not say).
  const cats = f.categories ? CATEGORIES.filter((c) => f.categories!.includes(c)) : CATEGORIES;
  $('#cats').innerHTML = cats.length > 1
    ? chip(t('all'), '', 'category', state.category) + cats.map((c) => chip(t(`cat.${c}`), c, 'category', state.category)).join('')
    : '';
  $('#districts').innerHTML = f.districts.length > 1
    ? chip(t('home.alld'), '', 'district', state.district, 'tag') + f.districts.map((d) => chip(d, d, 'district', state.district, 'tag')).join('')
    : `<span class="small muted">${esc(t('ct.onedistrict'))}</span>`;
  facetsDrawn = true;
}

function syncUrl(): void {
  const p = new URLSearchParams();
  if (state.q) p.set('q', state.q);
  if (state.size) p.set('size', state.size);
  if (state.sg) p.set('sg', state.sg);
  if (state.district) p.set('district', state.district);
  if (state.category) p.set('cat', state.category);
  const s = p.toString();
  history.replaceState(null, '', s ? `?${s}` : location.pathname);
}

/** The filter button says what is chosen ("M · Дордой"), or just "Размер и район". */
function filterLabel(): void {
  const parts = [state.size, state.district].filter(Boolean);
  $('#fbtn-label').textContent = parts.length ? parts.join(' · ') : t('ct.filter');
  $('#fbtn').classList.toggle('on', parts.length > 0);
}

function markPressed(): void {
  filterLabel();
  document.querySelectorAll<HTMLElement>('[data-group]').forEach((b) => {
    const key = b.dataset.group as 'size' | 'district' | 'category';
    const now = key === 'size' ? `${state.sg}|${state.size}` : state[key];
    b.setAttribute('aria-pressed', String(b.dataset.value === now));
  });
}

async function load(reset: boolean): Promise<void> {
  const mine = ++requestNo;
  if (reset) { state.offset = 0; grid.innerHTML = skeleton(); }
  try {
    const args: Record<string, unknown> = {
      p_q: state.q, p_size: state.size, p_district: state.district, p_category: state.category,
      p_limit: PAGE, p_offset: state.offset,
    };
    if (state.sg) args.p_size_group = state.sg;
    const r = await rpc<Result>('search_items', args);
    if (mine !== requestNo) return; // a newer search has started
    if (r.facets && !facetsDrawn) drawFacets(r.facets);
    const html = r.items.map((i) => card({ ...i, sub: [i.shop_name, i.district].filter(Boolean).join(', ') })).join('');
    if (reset) grid.innerHTML = html; else grid.insertAdjacentHTML('beforeend', html);
    const filtered = !!(state.q || state.size || state.district || state.category);
    if (reset && r.items.length === 0) {
      grid.innerHTML = '';
      summary.innerHTML = emptyBox(t('home.empty.h'), t('home.empty.p'),
        `<button class="btn ghost small" id="reset" type="button">${esc(t('home.reset'))}</button>`);
    } else {
      summary.textContent = filtered && reset ? t('home.count', { n: r.items.length + (r.items.length === PAGE ? '+' : '') }) : (reset ? '' : summary.textContent);
    }
    moreWrap.hidden = r.items.length < PAGE;
  } catch (e) {
    if (mine !== requestNo) return;
    grid.innerHTML = '';
    summary.innerHTML = emptyBox(errText(e), '', `<button class="btn small" id="retry" type="button">${esc(t('retry'))}</button>`);
    moreWrap.hidden = true;
  }
}

function openPanel(open: boolean): void {
  $('#fpanel').hidden = !open;
  $('#fbtn').setAttribute('aria-expanded', String(open));
}

document.addEventListener('click', (ev) => {
  const target = ev.target as HTMLElement;
  if (target.closest('#fbtn')) { openPanel(!!$('#fpanel').hidden); return; }
  if (target.closest('#fclose')) { openPanel(false); $('#grid').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  const tab = (ev.target as HTMLElement).closest<HTMLElement>('[data-sg]');
  if (tab && lastFacets) { activeGroup = tab.dataset.sg!; drawFacets(lastFacets); return; }
  const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-group], #reset, #freset, #retry, #more');
  if (!el) return;
  if (el.id === 'more') {
    // Ignore taps while the next page loads: a second tap used to skip a whole page.
    const more = el as HTMLButtonElement;
    if (more.disabled) return;
    more.disabled = true;
    state.offset += PAGE;
    void load(false).finally(() => { more.disabled = false; });
    return;
  }
  if (el.id === 'reset' || el.id === 'freset') { state.q = state.size = state.sg = state.district = state.category = ''; ($('#q') as HTMLInputElement).value = ''; }
  else if (el.dataset.group === 'size') {
    const [g, s] = (el.dataset.value || '|').split('|');
    const same = g === state.sg && s === state.size; // tapping the chosen size again clears it
    state.sg = same ? '' : g; state.size = same ? '' : s;
    // Remember the size so shop pages open already filtered to it.
    try { if (state.size) localStorage.setItem('taila_size', state.size); else localStorage.removeItem('taila_size'); } catch { /* private mode */ }
    // City-wide size demand for sellers' dashboards (no personal data).
    if (state.size) rpc('track_size', { p_size: state.size, p_group: state.sg || 'clothes' }).catch(() => { /* ignore */ });
  } else if (el.dataset.group) {
    const key = el.dataset.group as 'district' | 'category';
    const v = el.dataset.value || '';
    state[key] = state[key] === v ? '' : v;
  }
  markPressed(); syncUrl(); filterLabel();
void load(true);
});

let typing = 0;
const input = $('#q') as HTMLInputElement;
input.value = state.q;
input.addEventListener('input', () => {
  clearTimeout(typing);
  typing = window.setTimeout(() => { state.q = input.value.trim(); syncUrl(); void load(true); }, 350);
});
$('#search').addEventListener('submit', (ev) => {
  ev.preventDefault();
  clearTimeout(typing);
  state.q = input.value.trim(); syncUrl(); filterLabel();
void load(true);
  input.blur();
});

filterLabel();
void load(true);
