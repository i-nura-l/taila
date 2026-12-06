// Front page: Kyrgyz text, plus a short live strip of items in stock (proof the product works).
import { rpc } from '../lib/api';
import { card } from '../lib/ui';
import { wireFavs } from '../lib/favs';
import { lang } from '../i18n';

// Kyrgyz page text (~21 KB) is downloaded only by people who chose Kyrgyz.
if (lang === 'ky') void import('../lib/ky-pages').then((m) => m.applyKy(m.kyLanding));
wireFavs();

type Item = { id: string; title: string; price: number; old_price: number | null; photo: string | null; shop_name: string; district: string | null; sizes: string[] };

async function strip(): Promise<void> {
  const box = document.getElementById('strip')!;
  try {
    const r = await rpc<{ items: Item[] }>('search_items', { p_q: '', p_size: '', p_district: '', p_category: '', p_limit: 8, p_offset: 0 });
    box.innerHTML = r.items.map((i) => card({ ...i, sub: [i.shop_name, i.district].filter(Boolean).join(', ') })).join('');
    if (!r.items.length) box.closest('section')!.hidden = true;
  } catch {
    box.closest('section')!.hidden = true; // the rest of the page still works
  }
}
void strip();
