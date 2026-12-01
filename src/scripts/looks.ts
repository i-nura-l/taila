// Looks page: newest looks from all shops, 12 at a time.
import { rpc, esc, $, BASE } from '../lib/api';
import { t } from '../i18n';
import { emptyBox, errText } from '../lib/ui';
import { lookCard, type Look } from '../lib/looks';

const feed = $('#feed');
const more = $('#more') as HTMLButtonElement;
let last: string | null = null;
let first = true;

async function load(): Promise<void> {
  more.disabled = true;
  try {
    const list = await rpc<Look[]>('looks_feed', { p_before: last, p_limit: 12 });
    if (first) feed.innerHTML = '';
    first = false;
    if (!list.length && !last) {
      feed.innerHTML = emptyBox(t('lk.empty.h'), t('lk.empty.p'), `<a class="btn small" href="${BASE}shops/">${esc(t('lk.cta'))}</a>`);
    }
    feed.insertAdjacentHTML('beforeend', list.map((l, i) => lookCard(l, { eager: !last && i < 2 })).join(''));
    last = list.length ? list[list.length - 1].created_at : last;
    more.hidden = list.length < 12;
  } catch (e) {
    feed.innerHTML = emptyBox(errText(e), '');
  } finally { more.disabled = false; }
}

more.addEventListener('click', () => void load());
void load();
