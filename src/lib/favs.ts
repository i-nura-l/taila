// Favourites: kept in this phone for everyone, and copied to the account when signed in.
import { rpc, accessToken, toast } from './api';
import { t } from '../i18n';

const KEY = 'taila_favs';

export function favs(): string[] {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}
export function setFavs(ids: string[]): void {
  try { localStorage.setItem(KEY, JSON.stringify([...new Set(ids)].slice(0, 60))); } catch { /* private mode */ }
}
export const isFav = (id: string) => favs().includes(id);

export async function toggleFav(id: string): Promise<boolean> {
  const on = !isFav(id);
  setFavs(on ? [id, ...favs()] : favs().filter((x) => x !== id));
  document.querySelectorAll<HTMLElement>(`[data-fav="${CSS.escape(id)}"]`).forEach((b) => b.setAttribute('aria-pressed', String(on)));
  toast(t(on ? 'fav.added' : 'fav.removed'));
  if (accessToken()) rpc('fav_set', { p_product_id: id, p_on: on }).catch(() => { /* synced on Profile */ });
  return on;
}

/** One listener for every heart on the page (cards are redrawn often). */
export function wireFavs(): void {
  document.addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-fav]');
    if (!b) return;
    ev.preventDefault();
    ev.stopPropagation();
    void toggleFav(b.dataset.fav as string);
  }, true);
}
