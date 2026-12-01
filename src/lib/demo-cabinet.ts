// "Посмотреть пример кабинета": the seller cabinet filled with made-up numbers, so a
// seller can see what they get before signing up. Products come from the public demo
// shop; reservations and analytics are generated here and labelled as an example.
import type { Insights } from './insights-view';

/** Same random numbers on every visit, so the example looks stable. */
function rng(seed: number): () => number {
  return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
}

type DemoProduct = { id: string; title: string; price: number; category: string; photos: string[]; variants: { size: string; qty: number }[] };

export function demoInsights(days: number, products: DemoProduct[]): Insights {
  const r = rng(42);
  const today = new Date();
  const n = days * 2;
  const series = Array.from({ length: n }, (_, i) => {
    const d = new Date(today.getTime() - (n - 1 - i) * 864e5);
    const wd = (d.getDay() + 6) % 7;                   // 0 = Monday
    const growth = 14 + i * (26 / n);                  // the shop slowly gets more visitors
    const weekend = wd >= 5 ? 1.45 : wd === 4 ? 1.2 : 1;
    const views = Math.round(growth * weekend * (0.75 + r() * 0.5));
    const res = Math.round(views * (0.06 + r() * 0.05));
    const picked = Math.round(res * (0.65 + r() * 0.25));
    return { day: d.toISOString().slice(0, 10), views, res, picked };
  });
  const cur = series.slice(-days), prev = series.slice(0, days);
  const sum = (a: typeof series, k: 'views' | 'res' | 'picked') => a.reduce((p, q) => p + q[k], 0);
  const avgPrice = products.length ? products.reduce((p, q) => p + q.price, 0) / products.length : 2500;
  const items = products.map((p, i) => {
    const views = Math.round(sum(cur, 'views') * [0.22, 0.16, 0.12, 0.08, 0.05, 0.03][i % 6]);
    const res = i === 4 ? 0 : Math.round(views * [0.12, 0.09, 0.07, 0.1, 0, 0.04][i % 6]);
    return {
      id: p.id, title: p.title, category: p.category, price: p.price, photo: p.photos[0] ?? null,
      views, res, picked: Math.round(res * 0.8), stock: p.variants.reduce((a, v) => a + v.qty, 0),
      created_at: new Date(Date.now() - 40 * 864e5).toISOString(),
    };
  });
  const cats = new Map<string, { res: number; items: number }>();
  items.forEach((i) => { const c = cats.get(i.category) ?? { res: 0, items: 0 }; c.res += i.res; c.items += 1; cats.set(i.category, c); });
  return {
    days, from: cur[0].day, to: cur[cur.length - 1].day, series,
    now: { views: sum(cur, 'views'), item_views: Math.round(sum(cur, 'views') * 0.7), res: sum(cur, 'res'), picked: sum(cur, 'picked'),
      expired: Math.round(sum(cur, 'res') * 0.12), cancelled: Math.round(sum(cur, 'res') * 0.05), revenue: Math.round(sum(cur, 'picked') * avgPrice / 100) * 100 },
    prev: { views: sum(prev, 'views'), res: sum(prev, 'res'), picked: sum(prev, 'picked'), revenue: Math.round(sum(prev, 'picked') * avgPrice / 100) * 100 },
    weekday: [4, 3, 4, 5, 7, 11, 9].map((res, i) => ({ d: i + 1, res, views: res * 9 })),
    hours: [0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 4, 3, 4, 5, 7, 9, 10, 8, 5, 2, 1],
    items, categories: [...cats].map(([category, c]) => ({ category, ...c })).sort((a, b) => b.res - a.res),
    city_sizes: [
      { group: 'clothes', size: 'M', n: 41, your_items: 4 }, { group: 'clothes', size: 'S', n: 33, your_items: 3 },
      { group: 'clothes', size: 'XL', n: 19, your_items: 0 }, { group: 'clothes', size: 'L', n: 17, your_items: 2 },
      { group: 'clothes', size: '48', n: 12, your_items: 0 }, { group: 'shoes', size: '38', n: 9, your_items: 0 },
    ],
    stock: { products: products.length, active: products.length, no_photo: 1, sizes_in_stock: 12, last_one: 3, sold_out: 2,
      checked_at: new Date(Date.now() - 4 * 864e5).toISOString() },
    todo: { pending: 2, confirmed: 1, expiring: 1 },
    setup: { logo: false, cover: true, about: true, contacts: true, instagram: true, telegram: true, published: true, products5: true },
    reviews: { count: 7, avg: 4.7, unanswered: 1 },
  };
}

export function demoReservations(products: DemoProduct[]) {
  const p = (i: number) => products[i % Math.max(1, products.length)];
  const at = (h: number) => new Date(Date.now() - h * 36e5).toISOString();
  const until = (h: number) => new Date(Date.now() + h * 36e5).toISOString();
  const row = (code: string, status: string, i: number, size: string, name: string, h: number) => ({
    id: `demo-${code}`, code, status, product_title: p(i)?.title ?? 'Платье', size, color: '', price: p(i)?.price ?? 3000,
    customer_name: name, customer_phone: '+996 555 00 00 00', note: null, expires_at: until(24 - h), created_at: at(h),
  });
  return [
    row('A-1204', 'pending', 0, 'M', 'Айгерим (пример)', 1),
    row('A-1203', 'pending', 2, 'S', 'Нурлан (пример)', 3),
    row('A-1201', 'confirmed', 1, 'L', 'Мээрим (пример)', 21),
    row('A-1198', 'picked_up', 3, 'M', 'Асель (пример)', 30),
    row('A-1195', 'expired', 0, 'XS', 'Бекзат (пример)', 52),
  ];
}
