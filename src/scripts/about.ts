// About page: Kyrgyz text, plus live pilot numbers (real shops only; demo shops excluded in the database).
import { rpc, esc } from '../lib/api';
import { lang } from '../i18n';

// Kyrgyz page text (~21 KB) is downloaded only by people who chose Kyrgyz.
if (lang === 'ky') void import('../lib/ky-pages').then((m) => m.applyKy({ ...m.kyLanding, ...m.kyAbout }));

type Stats = { shops: number; items: number; reservations: number; res_30d: number; picked_up: number; finished: number; since: string | null };

const L = lang === 'ky'
  ? { shops: 'дүкөн', items: 'буюм', res: 'брон', rate: 'алып кетишти', goal: 'максат', since: 'Пилот башталган күн' }
  : { shops: 'магазинов', items: 'вещей в наличии', res: 'броней', rate: 'броней забрали', goal: 'цель', since: 'Пилот идёт с' };

/** One number with its gate target, so a reader sees progress, not just a count. */
const cell = (n: string, label: string, goal?: string) =>
  `<div class="pilot-cell"><b>${esc(n)}</b><span>${esc(label)}</span>${goal ? `<i>${esc(L.goal)}: ${esc(goal)}</i>` : ''}</div>`;

async function pilot(): Promise<void> {
  try {
    const s = await rpc<Stats>('pilot_stats', {});
    if (!s.shops) return; // keep the "pilot starts in December" text
    const rate = s.finished ? `${Math.round((s.picked_up / s.finished) * 100)}%` : '—';
    document.getElementById('pilot')!.innerHTML = `<div class="pilot-grid">
      ${cell(String(s.shops), L.shops, '5 → 20')}
      ${cell(String(s.items), L.items, '100 → 1 000')}
      ${cell(String(s.reservations), L.res, '10')}
      ${cell(rate, L.rate, '60%')}
    </div>${s.since ? `<p class="small muted">${esc(L.since)} ${esc(new Date(s.since).toLocaleDateString(lang === 'ky' ? 'ky-KG' : 'ru-RU'))}</p>` : ''}`;
  } catch {
    /* the explanatory text stays */
  }
}
void pilot();
