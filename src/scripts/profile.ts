// Profile: optional account (email + password, Google when switched on), reservations,
// favourites and size alerts. Guests still see reservations and favourites kept in this phone.
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY, GOOGLE_SIGN_IN } from '../config';
import { rpc, esc, savedTokens, saveToken, toast, $, BASE } from '../lib/api';
import { t } from '../i18n';
import { slip, card, emptyBox, errText, type Reservation } from '../lib/ui';
import { favs, setFavs, wireFavs } from '../lib/favs';
import { canInstall, install, onInstallChange } from '../lib/pwa';
import { rememberRole, hadAccount } from '../lib/role';

type Card = { id: string; title: string; price: number; old_price: number | null; photo: string | null; photo2: string | null; shop_name: string; sizes: string[] };
type Alert = { variant_id: string; product_id: string; title: string; size: string; color: string; shop_name: string; in_stock: boolean; notified_at: string | null };

const sb = createClient(SUPABASE_URL, SUPABASE_KEY);
const here = `${location.origin}${BASE}my/`;
let email = '';
let signUp = !hadAccount();
/** Guests first see two buttons; the form opens when they pick one. */
let formOpen = false;
wireFavs();

// ---------- account ----------
function drawAccount(note = ''): void {
  const box = $('#account');
  if (email) {
    box.innerHTML = `<div style="display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap">
      <div><b>${esc(email)}</b><div class="small muted">${esc(t('pf.synced'))}</div></div>
      <button class="btn small ghost" id="out" type="button">${esc(t('sh.out'))}</button></div>
      <div id="tg" style="margin-top:12px"></div>
      <div id="role" class="rolecard"></div>`;
    void drawTelegram();
    void drawRole();
    return;
  }
  if (!formOpen && !note) {
    box.innerHTML = `<h3>${esc(t('pf.why.h'))}</h3><p class="small muted" style="margin-top:4px">${esc(t('pf.why.p'))}</p>
      <div class="actions" style="margin-top:14px">
        <button class="btn" type="button" data-open="in">${esc(t('s.signin'))}</button>
        <button class="btn ghost" type="button" data-open="up">${esc(t('s.signup'))}</button></div>
      <p class="hint" style="margin-top:12px">${esc(t('pf.one'))}</p>`;
    return;
  }
  box.innerHTML = `<div class="seg wide" role="tablist" aria-label="${esc(t('s.mode'))}">
      <button type="button" role="tab" data-open="in" aria-selected="${!signUp}">${esc(t('s.signin'))}</button>
      <button type="button" role="tab" data-open="up" aria-selected="${signUp}">${esc(t('s.signup'))}</button></div>
    ${note ? `<p class="notice" style="margin-top:12px">${esc(note)}</p>` : ''}
    <form id="auth" novalidate>
      <label class="field"><span>${esc(t('s.email'))}</span><input class="input" name="email" type="email" autocomplete="email" required></label>
      <label class="field"><span>${esc(t('s.pass'))}</span><input class="input" name="password" type="password" minlength="8" autocomplete="${signUp ? 'new-password' : 'current-password'}" required></label>
      <p class="error" id="err" hidden></p>
      <button class="btn block" style="margin-top:14px" type="submit">${esc(t(signUp ? 's.signup' : 's.signin'))}</button>
    </form>
    ${!signUp ? `<a class="small" style="display:block;margin-top:10px;text-align:center" href="${esc(BASE)}reset/">${esc(t('pw.link'))}</a>` : ''}
    ${GOOGLE_SIGN_IN ? `<button class="btn ghost block" style="margin-top:10px" id="google" type="button">${esc(t('s.google'))}</button>` : ''}
    <p class="hint" style="margin-top:12px">${esc(t('pf.one'))}</p>`;
}

/** Same account can run a shop: show the way to the cabinet, or how to open one. */
async function drawRole(): Promise<void> {
  const box = $('#role');
  if (!box) return;
  try {
    const { data } = await sb.from('shop_members').select('shops(name)');
    const names = (data || []).flatMap((r: { shops: { name: string } | { name: string }[] | null }) =>
      Array.isArray(r.shops) ? r.shops.map((x) => x.name) : r.shops ? [r.shops.name] : []);
    rememberRole(names.length > 0);
    box.innerHTML = names.length
      ? `<div><b>${esc(t('pf.role.seller', { s: names.join(', ') }))}</b><div class="small muted">${esc(t('pf.role.seller.p'))}</div></div>
         <a class="btn small" href="${esc(BASE)}seller/">${esc(t('pf.role.open'))}</a>`
      : `<div><b>${esc(t('pf.role.new'))}</b><div class="small muted">${esc(t('pf.role.new.p'))}</div></div>
         <a class="btn small ghost" href="${esc(BASE)}seller/">${esc(t('pf.role.start'))}</a>`;
  } catch { /* optional */ }
}

async function drawTelegram(): Promise<void> {
  try {
    const p = await rpc<{ telegram: boolean; telegram_link: string | null }>('my_profile');
    const box = $('#tg');
    if (!box) return;
    box.innerHTML = p.telegram
      ? `<span class="badge ok">${esc(t('pf.tg.on'))}</span>`
      : p.telegram_link ? `<a class="btn small ghost" href="${esc(p.telegram_link)}" target="_blank" rel="noopener">${esc(t('pf.tg.btn'))}</a>
        <p class="hint">${esc(t('pf.tg.hint'))}</p>` : '';
  } catch { /* optional */ }
}

// ---------- sections ----------
async function drawReservations(): Promise<void> {
  const app = $('#app');
  try {
    const list = email
      ? await rpc<Reservation[]>('my_account_reservations')
      : savedTokens().length ? await rpc<Reservation[]>('my_reservations', { p_tokens: savedTokens() }) : [];
    list.forEach((r) => { if (!savedTokens().includes(r.token)) saveToken(r.token); }); // lets this phone cancel them
    app.innerHTML = list.length ? list.map((r) => slip(r)).join('')
      : emptyBox(t('my.empty.h'), t('my.empty.p'), `<a class="btn small" href="${BASE}">${esc(t('home.link'))}</a>`);
  } catch (e) { app.innerHTML = emptyBox(errText(e), ''); }
}

async function drawFavs(): Promise<void> {
  const box = $('#favs');
  const ids = favs();
  if (!ids.length) { box.innerHTML = emptyBox(t('fav.empty.h'), t('fav.empty.p')); return; }
  try {
    const list = await rpc<Card[]>('products_by_ids', { p_ids: ids });
    box.innerHTML = `<div class="grid">${list.map((p) => card({ ...p, sub: p.shop_name })).join('')}</div>`;
  } catch (e) { box.innerHTML = emptyBox(errText(e), ''); }
}

async function drawAlerts(): Promise<void> {
  const wrap = $('#alerts-box');
  if (!email) { wrap.hidden = true; return; }
  try {
    const list = await rpc<Alert[]>('my_alerts');
    wrap.hidden = list.length === 0;
    $('#alerts').innerHTML = list.map((a) => `<div class="row"><div class="grow">
        <a href="${BASE}item/?id=${esc(a.product_id)}"><b>${esc(a.title)}</b></a>
        <div class="small muted">${esc(a.shop_name)}, ${esc(t('item.size').toLowerCase())} ${esc(a.size)}${a.color ? `, ${esc(a.color)}` : ''}</div>
        <div style="margin-top:6px">${a.in_stock ? `<span class="badge ok">${esc(t('alert.back'))}</span>` : `<span class="badge">${esc(t('alert.waiting'))}</span>`}</div>
      </div><button class="btn small ghost" type="button" data-unalert="${esc(a.variant_id)}">${esc(t('alert.stop'))}</button></div>`).join('');
  } catch { wrap.hidden = true; }
}

/** After sign-in: guest reservations and phone favourites move into the account. */
async function syncAccount(): Promise<void> {
  try { if (savedTokens().length) await rpc('claim_reservations', { p_tokens: savedTokens() }); } catch { /* not critical */ }
  try {
    const server = await rpc<{ id: string }[]>('my_favorites');
    const serverIds = server.map((p) => p.id);
    const local = favs();
    await Promise.all(local.filter((id) => !serverIds.includes(id)).map((id) => rpc('fav_set', { p_product_id: id, p_on: true }).catch(() => null)));
    setFavs([...local, ...serverIds]);
  } catch { /* not critical */ }
}

async function render(): Promise<void> {
  drawAccount();
  if (email) await syncAccount();
  await Promise.all([drawReservations(), drawFavs(), drawAlerts()]);
}

// ---------- events ----------
document.addEventListener('submit', async (ev) => {
  const form = ev.target as HTMLFormElement;
  if (form.id !== 'auth') return;
  ev.preventDefault();
  const fd = new FormData(form);
  const em = String(fd.get('email') || '').trim();
  const password = String(fd.get('password') || '');
  const err = $('#err');
  if (!em || password.length < 8) { err.textContent = t(password.length < 8 ? 's.err.weak' : 's.err.bad'); err.hidden = false; return; }
  const res = signUp
    ? await sb.auth.signUp({ email: em, password, options: { emailRedirectTo: here } })
    : await sb.auth.signInWithPassword({ email: em, password });
  if (res.error) { err.textContent = res.error.message.toLowerCase().includes('invalid') ? t('s.err.bad') : res.error.message; err.hidden = false; return; }
  if (!res.data.session) { signUp = false; drawAccount(t('s.sent', { e: em })); }
});

document.addEventListener('click', async (ev) => {
  const el = ev.target as HTMLElement;
  const open = el.closest<HTMLElement>('[data-open]');
  if (open) { signUp = open.dataset.open === 'up'; formOpen = true; drawAccount(); ($('#auth input') as HTMLInputElement | null)?.focus(); return; }
  if (el.closest('#google')) { await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: here } }); return; }
  if (el.closest('#out')) { rememberRole(null); await sb.auth.signOut(); return; }
  const un = el.closest<HTMLElement>('[data-unalert]');
  if (un) { try { await rpc('alert_set', { p_variant_id: un.dataset.unalert, p_on: false }); void drawAlerts(); } catch (e) { toast(errText(e)); } return; }
  const b = el.closest<HTMLButtonElement>('[data-cancel]');
  if (b) {
    // Two taps instead of a pop-up: the first tap asks, the second cancels.
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = t('slip.cancel2'); return; }
    b.disabled = true;
    try { await rpc('cancel_reservation', { p_token: b.dataset.cancel }); toast(t('slip.cancelled')); void drawReservations(); }
    catch (e) { toast(errText(e)); b.disabled = false; }
  }
});

let lastUser: string | null | undefined;
sb.auth.onAuthStateChange((_event, session) => {
  const user = session?.user.id ?? null;
  if (user === lastUser) return;
  lastUser = user;
  email = session?.user.email ?? '';
  setTimeout(() => void render(), 0);
});

// ---------- install as an app ----------
const installBtn = document.querySelector<HTMLButtonElement>('#install');
if (installBtn) {
  onInstallChange(() => { installBtn.hidden = !canInstall(); });
  installBtn.addEventListener('click', async () => {
    if (!(await install())) toast(t('pwa.ios'), 8000);
  });
}
