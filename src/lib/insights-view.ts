// Seller cabinet screens built from shop_insights(): "Сводка" (home) and "Аналитика".
// Pure functions: data in, HTML out. Buttons carry data-* attributes that seller.ts handles.
import { esc, money, photoUrl } from './api';
import { t } from '../i18n';
import { sparkline, lineChart, barChart, funnel, forecast, change } from './charts';

export type Insights = {
  days: number; from: string; to: string;
  series: { day: string; views: number; res: number; picked: number }[];
  now: { views: number; item_views: number; res: number; picked: number; expired: number; cancelled: number; revenue: number };
  prev: { views: number; res: number; picked: number; revenue: number };
  weekday: { d: number; res: number; views: number }[];
  hours: number[];
  items: { id: string; title: string; category: string; price: number; photo: string | null; views: number; res: number; picked: number; stock: number; created_at: string }[];
  categories: { category: string; res: number; items: number }[];
  city_sizes: { group: string; size: string; n: number; your_items: number }[];
  stock: { products: number; active: number; no_photo: number; sizes_in_stock: number; last_one: number; sold_out: number; checked_at: string | null };
  todo: { pending: number; confirmed: number; expiring: number };
  setup: Record<'logo' | 'cover' | 'about' | 'contacts' | 'instagram' | 'telegram' | 'published' | 'products5', boolean>;
  reviews: { count: number; avg: number | null; unanswered: number };
};

const WEEKDAYS = () => [t('wd.1'), t('wd.2'), t('wd.3'), t('wd.4'), t('wd.5'), t('wd.6'), t('wd.7')];

/** "+12%" / "−8%" chip; for counts too small to mean anything, nothing. */
function delta(now: number, before: number): string {
  const c = change(now, before);
  if (c === null || (now < 5 && before < 5)) return '';
  const cls = c > 0 ? 'up' : c < 0 ? 'down' : '';
  return `<span class="delta ${cls}" title="${esc(t('in.vsprev'))}">${c > 0 ? '▲' : c < 0 ? '▼' : '•'} ${Math.abs(c)}%</span>`;
}

function kpi(value: string, label: string, d: string, spark: string): string {
  return `<div class="kpi"><span>${esc(label)}</span><b>${esc(value)}</b>${d}${spark}</div>`;
}

const daysAgo = (iso: string | null) => iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 864e5) : 999;

// ---------------- Сводка ----------------
export function homeHtml(x: Insights, shop: { name: string; link: string }): string {
  const cur = x.series.slice(-x.days);
  const todo: string[] = [];
  const row = (icon: string, text: string, btn: string) =>
    `<div class="todo"><span class="todo-i" aria-hidden="true">${icon}</span><div class="grow">${text}</div>${btn}</div>`;
  if (x.todo.pending) todo.push(row('🔔', esc(t('in.todo.pending', { n: x.todo.pending })), `<button class="btn small" data-go="res">${esc(t('in.open'))}</button>`));
  if (x.todo.expiring) todo.push(row('⏳', esc(t('in.todo.expiring', { n: x.todo.expiring })), `<button class="btn small ghost" data-go="res">${esc(t('in.open'))}</button>`));
  const stale = daysAgo(x.stock.checked_at);
  if (x.stock.active && stale >= 3) todo.push(row('📦', esc(t('in.todo.stale', { n: stale })), `<button class="btn small" id="confirm">${esc(t('in.allright'))}</button>`));
  if (x.stock.no_photo) todo.push(row('📷', esc(t('in.todo.nophoto', { n: x.stock.no_photo })), `<button class="btn small ghost" data-go="prod" data-filter="nophoto">${esc(t('in.show'))}</button>`));
  if (x.stock.last_one) todo.push(row('⚠️', esc(t('in.todo.lastone', { n: x.stock.last_one })), `<button class="btn small ghost" data-go="prod" data-filter="low">${esc(t('in.show'))}</button>`));
  const gap = x.city_sizes.find((z) => z.your_items === 0 && z.n >= 3);
  if (gap) todo.push(row('📈', esc(t('in.todo.gap', { s: gap.size, n: gap.n })), `<button class="btn small ghost" data-go="stats">${esc(t('in.more'))}</button>`));
  if (x.reviews.unanswered) todo.push(row('💬', esc(t('in.todo.reviews', { n: x.reviews.unanswered })), ''));

  const setupKeys = ['products5', 'logo', 'cover', 'about', 'contacts', 'instagram', 'telegram', 'published'] as const;
  const done = setupKeys.filter((k) => x.setup[k]).length;
  const setup = done < setupKeys.length ? `<div class="panel">
      <h3>${esc(t('in.setup.h', { n: done, m: setupKeys.length }))}</h3>
      <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${setupKeys.length}" aria-valuenow="${done}"><i style="width:${(done / setupKeys.length) * 100}%"></i></div>
      <p class="hint">${esc(t('in.setup.p'))}</p>
      <ul class="checklist">${setupKeys.map((k) => `<li class="${x.setup[k] ? 'done' : ''}"><span aria-hidden="true">${x.setup[k] ? '✓' : '○'}</span>
        ${x.setup[k] ? esc(t(`in.setup.${k}`)) : `<button class="linkbtn" data-go="${k === 'products5' ? 'prod' : 'shop'}">${esc(t(`in.setup.${k}`))}</button>`}</li>`).join('')}</ul>
    </div>` : '';

  const last = (k: 'views' | 'res' | 'picked') => cur.map((d) => d[k]);
  return `<div class="hello"><h2>${esc(t('in.hello', { s: shop.name }))}</h2>
      <p class="muted small">${esc(t('in.hello.p', { n: x.days }))}</p></div>
    <div class="panel"><h3>${esc(t('in.todo.h'))}</h3>
      ${todo.length ? todo.join('') : `<p class="allgood">✓ ${esc(t('in.todo.none'))}</p>`}
    </div>
    <div class="kpis">
      ${kpi(String(x.now.views), t('in.k.views'), delta(x.now.views, x.prev.views), sparkline(last('views'), t('in.k.views')))}
      ${kpi(String(x.now.res), t('in.k.res'), delta(x.now.res, x.prev.res), sparkline(last('res'), t('in.k.res')))}
      ${kpi(String(x.now.picked), t('in.k.picked'), delta(x.now.picked, x.prev.picked), sparkline(last('picked'), t('in.k.picked')))}
      ${kpi(money(x.now.revenue), t('in.k.revenue'), delta(x.now.revenue, x.prev.revenue), '')}
    </div>
    <p class="hint">${esc(t('in.k.hint', { n: x.days }))} <button class="linkbtn" data-go="stats">${esc(t('in.toanalytics'))}</button></p>
    ${setup}
    <div class="panel"><h3>${esc(t('in.share.h'))}</h3>
      <div class="linkbox"><code>${esc(shop.link.replace(/^https?:\/\//, ''))}</code>
        <button class="btn small" id="copy" type="button" data-link="${esc(shop.link)}">${esc(t('d.link.copy'))}</button></div>
      <div class="actions" style="margin-top:10px">
        <button class="btn small ghost" id="share" type="button" data-link="${esc(shop.link)}">${esc(t('in.share.btn'))}</button>
        <a class="btn small ghost" href="${esc(shop.link)}" target="_blank" rel="noopener">${esc(t('d.link.open'))}</a></div>
      <p class="hint">${esc(t('in.share.p'))}</p>
    </div>`;
}

// ---------------- Аналитика ----------------
export function analyticsHtml(x: Insights): string {
  const n = x.days;
  const all = x.series;              // previous period + current period
  const cur = all.slice(-n);
  const prev = all.slice(0, all.length - n);
  const labels = cur.map((d) => d.day);
  const tiny = x.now.views + x.now.res < 10;

  // Forecast from everything we have (both periods), next 7 days.
  const fv = forecast(all.map((d) => d.views), all[0].day);
  const fr = forecast(all.map((d) => d.res), all[0].day);
  const ahead = 7;
  const fLabels = [...labels, ...Array.from({ length: fv ? ahead : 0 }, (_, i) => new Date(new Date(x.to + 'T00:00:00Z').getTime() + (i + 1) * 864e5).toISOString().slice(0, 10))];
  const pad = (a: (number | null)[], k: number) => [...a, ...Array(k).fill(null)];
  const viewsChart = lineChart(
    fLabels,
    [
      { values: pad(prev.map((d) => d.views), fv ? ahead : 0), kind: 'prev', name: t('in.prevperiod') },
      { values: pad(cur.map((d) => d.views), fv ? ahead : 0), kind: 'main', name: t('in.k.views') },
      ...(fv ? [{ values: [...Array(n - 1).fill(null), cur[n - 1].views, ...fv.values], kind: 'forecast' as const, name: t('in.fc') }] : []),
    ],
    fv ? { low: [...Array(n).fill(null), ...fv.low], high: [...Array(n).fill(null), ...fv.high] } : undefined,
    t('in.c.views'));
  const resChart = lineChart(labels, [
    { values: prev.map((d) => d.res), kind: 'prev', name: t('in.prevperiod') },
    { values: cur.map((d) => d.res), kind: 'main', name: t('in.k.res') },
  ], undefined, t('in.c.res'));

  const sum = (a: number[]) => Math.round(a.reduce((p, q) => p + q, 0));
  const fcText = fv
    ? t('in.fc.text', { v: sum(fv.values), vl: sum(fv.low), vh: sum(fv.high), r: fr ? sum(fr.values) : '—' })
    : t('in.fc.wait', { n: Math.max(0, 14 - (all.length - Math.max(0, all.findIndex((d) => d.views > 0)))) });

  const wd = x.weekday.some((d) => d.res > 0) ? x.weekday.map((d) => d.res) : x.weekday.map((d) => d.views);
  const bestDay = wd.some((v) => v > 0) ? WEEKDAYS()[wd.indexOf(Math.max(...wd))] : '';
  const hrs = x.hours;
  const hrBlocks = Array.from({ length: 8 }, (_, i) => hrs.slice(i * 3, i * 3 + 3).reduce((p, q) => p + q, 0));
  const hrLabels = Array.from({ length: 8 }, (_, i) => `${i * 3}`);
  const bestHr = hrBlocks.some((v) => v > 0) ? hrBlocks.indexOf(Math.max(...hrBlocks)) * 3 : -1;

  const noShowBase = x.now.picked + x.now.expired;
  const noShow = noShowBase ? Math.round((x.now.expired / noShowBase) * 100) : null;

  const items = x.items;
  const top = [...items].filter((i) => i.views || i.res).sort((a, b) => b.res - a.res || b.views - a.views).slice(0, 8);
  const weekOld = (i: { created_at: string }) => daysAgo(i.created_at) >= 7;
  const slow = items.filter((i) => i.stock > 0 && i.views >= 5 && i.res === 0 && weekOld(i)).slice(0, 5);
  const unseen = items.filter((i) => i.stock > 0 && i.views === 0 && i.res === 0 && weekOld(i)).slice(0, 5);
  const restock = items.filter((i) => i.res > 0 && i.stock <= 1).slice(0, 5);

  const itemRow = (i: Insights['items'][number], note = '') => `<div class="row irow">
      <img class="thumb" src="${esc(photoUrl(i.photo, 's'))}" alt="" width="44" height="58" loading="lazy">
      <div class="grow"><b>${esc(i.title)}</b><div class="small muted">${money(i.price)} · ${esc(t('in.instock', { n: i.stock }))}</div>${note ? `<div class="small">${note}</div>` : ''}</div>
      <div class="small nums"><span>${i.views} ${esc(t('in.u.views'))}</span><span>${i.res} ${esc(t('in.u.res'))}</span>${i.views ? `<span class="muted">${Math.round((i.res / i.views) * 100)}%</span>` : ''}</div></div>`;

  return `<div class="seg" role="tablist" aria-label="${esc(t('in.period'))}">
      ${[7, 30, 90].map((d) => `<button role="tab" data-days="${d}" aria-selected="${d === n}">${esc(t('in.days', { n: d }))}</button>`).join('')}
    </div>
    ${tiny ? `<p class="notice" style="margin-top:12px">${esc(t('in.tiny'))}</p>` : ''}
    <div class="kpis">
      ${kpi(String(x.now.views), t('in.k.views'), delta(x.now.views, x.prev.views), '')}
      ${kpi(String(x.now.res), t('in.k.res'), delta(x.now.res, x.prev.res), '')}
      ${kpi(x.now.views ? `${((x.now.res / Math.max(1, x.now.views)) * 100).toFixed(1)}%` : '—', t('in.k.conv'), '', '')}
      ${kpi(money(x.now.revenue), t('in.k.revenue'), delta(x.now.revenue, x.prev.revenue), '')}
    </div>
    <div class="panel"><h3>${esc(t('in.c.views'))}</h3>
      <div class="legend"><span class="lg main">${esc(t('in.thisperiod'))}</span><span class="lg prev">${esc(t('in.prevperiod'))}</span>${fv ? `<span class="lg fc">${esc(t('in.fc'))}</span>` : ''}</div>
      ${viewsChart}
      <p class="fc-text">${esc(fcText)}</p>
      <p class="hint">${esc(t('in.fc.how'))}</p>
    </div>
    <div class="panel"><h3>${esc(t('in.c.res'))}</h3>
      <div class="legend"><span class="lg main">${esc(t('in.thisperiod'))}</span><span class="lg prev">${esc(t('in.prevperiod'))}</span></div>
      ${resChart}
    </div>
    <div class="panel"><h3>${esc(t('in.funnel.h'))}</h3>
      ${funnel([{ label: t('in.f.views'), n: Math.max(x.now.views, x.now.res) }, { label: t('in.f.res'), n: x.now.res }, { label: t('in.f.picked'), n: x.now.picked }])}
      <p class="hint">${esc(noShow === null ? t('in.f.hint') : t('in.f.noshow', { n: noShow }))}</p>
    </div>
    <div class="two">
      <div class="panel"><h3>${esc(t('in.wd.h'))}</h3>${barChart(wd, WEEKDAYS(), t('in.wd.h'))}
        <p class="hint">${esc(bestDay ? t('in.wd.best', { d: bestDay }) : t('in.nodata'))}</p></div>
      <div class="panel"><h3>${esc(t('in.hr.h'))}</h3>${barChart(hrBlocks, hrLabels, t('in.hr.h'))}
        <p class="hint">${esc(bestHr >= 0 ? t('in.hr.best', { a: bestHr, b: bestHr + 3 }) : t('in.nodata'))}</p></div>
    </div>
    <div class="panel"><h3>${esc(t('in.top.h'))}</h3>
      ${top.length ? top.map((i) => itemRow(i)).join('') : `<p class="muted small">${esc(t('in.nodata'))}</p>`}
    </div>
    ${restock.length || slow.length || unseen.length ? `<div class="panel"><h3>${esc(t('in.advice.h'))}</h3>
      ${restock.map((i) => itemRow(i, `<b class="ok-t">${esc(t('in.advice.restock'))}</b>`)).join('')}
      ${slow.map((i) => itemRow(i, `<b class="warn-t">${esc(t('in.advice.slow'))}</b>`)).join('')}
      ${unseen.map((i) => itemRow(i, `<span class="muted">${esc(t('in.advice.unseen'))}</span>`)).join('')}
    </div>` : ''}
    <div class="panel"><h3>${esc(t('st.sizes'))}</h3><p class="hint">${esc(t('st.sizes.p'))}</p>
      ${x.city_sizes.length ? x.city_sizes.map((z) => `<div class="row"><div class="grow"><span class="tag mini">${esc(z.size)}</span> <span class="small muted">${esc(t(`sg.${z.group}`))}</span></div>
        <div class="small" style="text-align:right">${esc(t('st.demand', { n: z.n }))}<br>${z.your_items ? `<span class="muted">${esc(t('st.yours', { n: z.your_items }))}</span>` : `<b class="warn-t">${esc(t('st.gap'))}</b>`}</div></div>`).join('') : `<p class="muted small">${esc(t('in.nodata'))}</p>`}
    </div>
    ${x.categories.length > 1 ? `<div class="panel"><h3>${esc(t('in.cat.h'))}</h3>
      ${x.categories.map((c) => `<div class="catrow"><span>${esc(t(`cat.${c.category}`))}</span>
        <span class="catbar"><i style="width:${Math.max(2, (c.res / Math.max(1, ...x.categories.map((q) => q.res))) * 100)}%"></i></span>
        <span class="small muted">${esc(t('in.cat.n', { r: c.res, i: c.items }))}</span></div>`).join('')}
    </div>` : ''}
    <p class="hint" style="margin:14px 0 0">${esc(t('in.privacy'))}</p>`;
}
