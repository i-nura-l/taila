// Profile: optional account (email + password, Google when switched on), reservations,
// favourites and size alerts. Guests still see reservations and favourites kept in this phone.
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY } from '../config';
import { rpc, esc, savedTokens, saveToken, toast, $, BASE, money, photoUrl } from '../lib/api';
import { t } from '../i18n';
import { slip, card, emptyBox, errText, statusBadge, itemUrl, type Reservation } from '../lib/ui';
import { favs, setFavs, wireFavs } from '../lib/favs';
import { canInstall, install, onInstallChange } from '../lib/pwa';
import { rememberRole, hadAccount } from '../lib/role';
import { stars } from '../lib/looks';
import { googleReady } from '../lib/google';

type Profile = { telegram: boolean; telegram_link: string | null; name: string | null; sizes: Record<string, string>; styles: string[] };
let profile: Profile | null = null;
let styleEdit = false;
const STYLES = ['Классика', 'Минимализм', 'Повседневный', 'Офис', 'Вечерний', 'Спорт', 'Оверсайз', 'Романтичный', 'Национальный', 'Яркие цвета'];
const CLOTHES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '42', '44', '46', '48', '50', '52', '54'];
const SHOES = ['35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '45'];
/** Reviews already left, by reservation token. */
let myReviews: Record<string, { rating: number; body: string | null; reply: string | null }> = {};
let rating: { token: string; stars: number } | null = null;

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
      <div id="role" class="rolecard"></div>
      <div id="style"></div>`;
    void drawTelegram();
    void drawRole();
    return;
  }
  if (!formOpen && !note) {
    box.innerHTML = `<h3>${esc(t('pf.why.h'))}</h3><p class="small muted" style="margin-top:4px">${esc(t('pf.why.p'))}</p>
      <div class="actions" style="margin-top:14px">
        <button class="btn" type="button" data-open="in">${esc(t('s.signin'))}</button>
        <button class="btn ghost" type="button" data-open="up">${esc(t('s.signup'))}</button></div>
      <button class="btn ghost block google" style="margin-top:10px" id="google" type="button" hidden>${esc(t('s.google'))}</button>
      <p class="hint" style="margin-top:12px">${esc(t('pf.one'))}</p>`;
    void showGoogle();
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
    <button class="btn ghost block google" style="margin-top:10px" id="google" type="button" hidden>${esc(t('s.google'))}</button>
    <p class="hint" style="margin-top:12px">${esc(t('pf.one'))}</p>`;
  void showGoogle();
}

/** The Google button appears only once Google sign-in is switched on in Supabase. */
async function showGoogle(): Promise<void> {
  if (await googleReady()) document.querySelectorAll<HTMLElement>('#google').forEach((b) => { b.hidden = false; });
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
    const p = await rpc<Profile>('my_profile');
    profile = p;
    drawStyle();
    const box = $('#tg');
    if (!box) return;
    box.innerHTML = p.telegram
      ? `<span class="badge ok">${esc(t('pf.tg.on'))}</span>`
      : p.telegram_link ? `<a class="btn small ghost" href="${esc(p.telegram_link)}" target="_blank" rel="noopener">${esc(t('pf.tg.btn'))}</a>
        <p class="hint">${esc(t('pf.tg.hint'))}</p>` : '';
  } catch { /* optional */ }
}

/** "Мой стиль": name, usual sizes and style words. Sizes also preselect the size on shop pages. */
function drawStyle(): void {
  const box = $('#style');
  if (!box || !profile) return;
  const p = profile;
  const sel = (id: string, list: string[], cur = '') => `<select class="input" id="${id}"><option value="">—</option>${list.map((x) => `<option${x === cur ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
  if (styleEdit) {
    box.innerHTML = `<form id="styleform" class="stylebox">
      <h3>${esc(t('st2.h'))}</h3>
      <label class="field"><span>${esc(t('st2.name'))}</span><input class="input" id="sf-name" maxlength="40" value="${esc(p.name || '')}"></label>
      <div class="two-in"><label class="field"><span>${esc(t('st2.clothes'))}</span>${sel('sf-clothes', CLOTHES, p.sizes.clothes)}</label>
        <label class="field"><span>${esc(t('st2.shoes'))}</span>${sel('sf-shoes', SHOES, p.sizes.shoes)}</label></div>
      <div class="field"><span>${esc(t('st2.styles'))}</span><div class="tags">${STYLES.map((x) => `<button type="button" class="chip" data-style="${esc(x)}" aria-pressed="${p.styles.includes(x)}">${esc(x)}</button>`).join('')}</div></div>
      <button class="btn block" type="submit" style="margin-top:14px">${esc(t('st2.save'))}</button>
    </form>`;
    return;
  }
  const has = p.name || Object.keys(p.sizes).length || p.styles.length;
  box.innerHTML = `<div class="stylebox">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><h3>${esc(p.name ? t('st2.hi', { n: p.name }) : t('st2.h'))}</h3>
      <button class="btn small ghost" type="button" id="style-edit">${esc(t(has ? 'st2.edit' : 'st2.fill'))}</button></div>
    ${has ? `<p class="small" style="margin-top:6px">${p.sizes.clothes ? `${esc(t('st2.clothes'))}: <b>${esc(p.sizes.clothes)}</b>` : ''}${p.sizes.shoes ? ` · ${esc(t('st2.shoes'))}: <b>${esc(p.sizes.shoes)}</b>` : ''}</p>
      <div class="tags" style="margin-top:8px">${p.styles.map((x) => `<span class="chip" aria-pressed="true">${esc(x)}</span>`).join('')}</div>`
      : `<p class="small muted" style="margin-top:4px">${esc(t('st2.why'))}</p>`}
  </div>`;
}

/** Under a picked-up reservation: rate the shop, or show the rating already given. */
function rateBox(token: string): string {
  const mine = myReviews[token];
  if (rating?.token === token) {
    return `<form class="ratebox" data-rateform="${esc(token)}">
      <div class="starpick" role="radiogroup" aria-label="${esc(t('rv.pick'))}">${[1, 2, 3, 4, 5].map((n) => `<button type="button" role="radio" aria-checked="${rating!.stars === n}" data-star="${n}" aria-label="${n}">★</button>`).join('')}</div>
      <textarea class="input" name="body" maxlength="500" placeholder="${esc(t('rv.ph'))}">${esc(mine?.body || '')}</textarea>
      <p class="hint">${esc(t('rv.public'))}</p>
      <button class="btn small" type="submit">${esc(t('rv.send'))}</button></form>`;
  }
  if (mine) {
    return `<div class="ratebox done">${stars(mine.rating)} <span class="small">${esc(t('rv.yours'))}</span>
      <button class="linkbtn small" type="button" data-rate="${esc(token)}" data-stars="${mine.rating}">${esc(t('rv.change'))}</button>
      ${mine.reply ? `<div class="rv-reply small"><b>${esc(t('rv.shop'))}</b> ${esc(mine.reply)}</div>` : ''}</div>`;
  }
  return `<div class="ratebox"><button class="btn small" type="button" data-rate="${esc(token)}" data-stars="5">${esc(t('rv.rate'))}</button>
    <span class="small muted">${esc(t('rv.why'))}</span></div>`;
}

let lastList: Reservation[] = [];
function paintReservations(): void {
  const app = $('#app');
  // Active reservations get the full slip (code, address, hours); finished ones are a short history list.
  const active = lastList.filter((r) => r.status === 'pending' || r.status === 'confirmed');
  const past = lastList.filter((r) => !active.includes(r));
  const pastRow = (r: Reservation) => `<div class="hist">
      <a class="hist-main" href="${r.product_id ? itemUrl(r.product_id) : '#'}">
        ${r.photo ? `<img src="${esc(photoUrl(r.photo, 's'))}" alt="" width="48" height="64" loading="lazy">` : '<span class="ph0"></span>'}
        <span class="grow"><b>${esc(r.title)}, ${esc(r.size)}</b><span class="small muted">${esc(r.shop.name)} · ${money(r.price)}</span></span>
        ${statusBadge(r.status, 'rs')}
      </a>${r.status === 'picked_up' ? rateBox(r.token) : ''}</div>`;
  app.innerHTML = lastList.length
    ? active.map((r) => `<div class="slipwrap">${slip(r)}</div>`).join('')
      + (past.length ? `<h3 class="hist-h">${esc(t('my.history'))}</h3><div class="hist-list">${past.map(pastRow).join('')}</div>` : '')
    : emptyBox(t('my.empty.h'), t('my.empty.p'), `<a class="btn small" href="${BASE}catalog/">${esc(t('home.link'))}</a>`);
}

// ---------- sections ----------
async function drawReservations(): Promise<void> {
  const app = $('#app');
  try {
    const list = email
      ? await rpc<Reservation[]>('my_account_reservations')
      : savedTokens().length ? await rpc<Reservation[]>('my_reservations', { p_tokens: savedTokens() }) : [];
    list.forEach((r) => { if (!savedTokens().includes(r.token)) saveToken(r.token); }); // lets this phone cancel them
    lastList = list;
    const picked = list.filter((r) => r.status === 'picked_up').map((r) => r.token);
    if (picked.length) {
      const got = await rpc<{ token: string; rating: number; body: string | null; reply: string | null }[]>('my_reviews', { p_tokens: picked }).catch(() => []);
      myReviews = Object.fromEntries(got.map((g) => [g.token, g]));
    }
    paintReservations();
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
  if (form.id === 'styleform') {
    ev.preventDefault();
    const styles = [...form.querySelectorAll<HTMLElement>('[data-style][aria-pressed="true"]')].map((b) => b.dataset.style!);
    const sizes = { clothes: ($('#sf-clothes') as HTMLSelectElement).value, shoes: ($('#sf-shoes') as HTMLSelectElement).value };
    try {
      await rpc('profile_set', { p_name: ($('#sf-name') as HTMLInputElement).value, p_sizes: sizes, p_styles: styles });
      try { if (sizes.clothes) localStorage.setItem('taila_size', sizes.clothes); } catch { /* private mode */ }
      profile = await rpc<Profile>('my_profile');
      styleEdit = false; drawStyle(); toast(t('st2.saved'));
    } catch (e) { toast(errText(e)); }
    return;
  }
  if (form.dataset.rateform && rating) {
    ev.preventDefault();
    const body = String(new FormData(form).get('body') || '');
    try {
      await rpc('review_submit', { p_token: form.dataset.rateform, p_rating: rating.stars, p_body: body });
      myReviews[form.dataset.rateform] = { rating: rating.stars, body: body || null, reply: myReviews[form.dataset.rateform]?.reply ?? null };
      rating = null; paintReservations(); toast(t('rv.thanks'));
    } catch (e) { toast(errText(e)); }
    return;
  }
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
  if (el.closest('#style-edit')) { styleEdit = true; drawStyle(); return; }
  const st = el.closest<HTMLElement>('[data-style]');
  if (st) { st.setAttribute('aria-pressed', String(st.getAttribute('aria-pressed') !== 'true')); return; }
  const rate = el.closest<HTMLElement>('[data-rate]');
  if (rate) { rating = { token: rate.dataset.rate!, stars: Number(rate.dataset.stars) || 5 }; paintReservations(); return; }
  const star = el.closest<HTMLElement>('[data-star]');
  if (star && rating) {
    rating.stars = Number(star.dataset.star);
    star.parentElement!.querySelectorAll('[data-star]').forEach((b) => b.setAttribute('aria-checked', String(Number((b as HTMLElement).dataset.star) === rating!.stars)));
    return;
  }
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
