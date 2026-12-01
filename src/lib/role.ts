// One TAILA account for shopping and for running a shop. This file remembers, on this
// phone only, whether the account has a shop, so the header can say "Мой магазин"
// instead of "Для магазинов" without asking the server on every page.
import { t } from '../i18n';

const SELLER = 'taila_seller';
const HAD = 'taila_had_account';

export function rememberRole(isSeller: boolean | null): void {
  try {
    if (isSeller === null) localStorage.removeItem(SELLER);
    else { localStorage.setItem(SELLER, isSeller ? '1' : '0'); localStorage.setItem(HAD, '1'); }
  } catch { /* private mode */ }
}
export function isKnownSeller(): boolean {
  try { return localStorage.getItem(SELLER) === '1'; } catch { return false; }
}
/** Has this phone ever been signed in? Then "Войти" is the likely choice, else "Создать". */
export function hadAccount(): boolean {
  try { return localStorage.getItem(HAD) === '1'; } catch { return false; }
}

/** Header link: "Для магазинов" for everyone, "Мой магазин" for people who run one. */
export function initRoleLink(): void {
  const a = document.getElementById('sellerlink');
  if (!a || !isKnownSeller()) return;
  a.dataset.t = 'nav.myshop';
  a.textContent = t('nav.myshop');
}
