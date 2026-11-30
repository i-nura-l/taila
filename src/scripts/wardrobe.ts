// Wardrobe: the signed-in shopper's clothes. Read and changed directly in the table;
// row-level security lets each person see and change only their own items.
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY, PHOTO_BUCKET } from '../config';
import { esc, photoUrl, toast, $ } from '../lib/api';
import { t } from '../i18n';
import { CATEGORIES, emptyBox, errText } from '../lib/ui';

type Item = { id: string; title: string; category: string; size: string | null; color: string | null; photo: string | null; shop_name: string | null; shop_id: string | null; source: string; created_at: string };

const sb = createClient(SUPABASE_URL, SUPABASE_KEY);
const app = $('#app');
let uid = '';
let items: Item[] = [];
let cat = '';
let adding = false;
let photo = '';

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw Object.assign(new Error(res.error.message), { code: res.error.message });
  return res.data;
}

function draw(): void {
  const cats = CATEGORIES.filter((c) => items.some((i) => i.category === c));
  const list = items.filter((i) => !cat || i.category === cat);
  app.innerHTML = `
    <div class="toolbar" style="margin-top:4px">
      <button class="btn" id="add" type="button">${esc(t('wr.add'))}</button>
      <span class="small muted">${esc(t('wr.count', { n: items.length }))}</span>
    </div>
    ${adding ? `<form id="wform" class="panel" novalidate>
      <div class="imgpick"><img class="prev" style="width:72px;height:96px" src="${esc(photoUrl(photo || null, 's'))}" alt="" width="72" height="96">
        <label class="btn small ghost">${esc(t(photo ? 'br.change' : 'wr.photo'))}<input type="file" id="wfile" accept="image/*" hidden></label></div>
      <label class="field"><span>${esc(t('e.title'))}</span><input class="input" name="title" maxlength="80" required placeholder="${esc(t('wr.title.ph'))}"></label>
      <label class="field"><span>${esc(t('e.cat'))}</span><select class="input" name="category">${CATEGORIES.map((c) => `<option value="${c}">${esc(t(`cat.${c}`))}</option>`).join('')}</select></label>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <label class="field"><span>${esc(t('e.size'))}</span><input class="input" name="size" maxlength="12"></label>
        <label class="field"><span>${esc(t('e.color'))}</span><input class="input" name="color" maxlength="30"></label>
      </div>
      <p class="error" id="werr" hidden></p>
      <div class="toolbar"><button class="btn" type="submit">${esc(t('wr.save'))}</button><button class="btn ghost" type="button" id="cancel">${esc(t('e.close'))}</button></div>
    </form>` : ''}
    ${cats.length > 1 ? `<div class="scroller" style="padding-top:14px">
      <button type="button" class="chip" data-cat="" aria-pressed="${cat === ''}">${esc(t('all'))}</button>
      ${cats.map((c) => `<button type="button" class="chip" data-cat="${c}" aria-pressed="${cat === c}">${esc(t(`cat.${c}`))}</button>`).join('')}
    </div>` : ''}
    ${items.length === 0 ? emptyBox(t('wr.empty.h'), t('wr.empty.p')) : ''}
    <div class="grid">${list.map((i) => `<div class="card">
      <div class="ph"><img src="${esc(photoUrl(i.photo, 's'))}" alt="" width="300" height="400" loading="lazy" decoding="async">
        ${i.source === 'taila' ? `<div class="flags"><span class="flag">TAILA</span></div>` : ''}</div>
      <div class="t">${esc(i.title)}</div>
      <div class="s">${esc([i.size, i.color].filter(Boolean).join(', '))}</div>
      ${i.shop_name ? `<div class="s">${esc(t('wr.from', { s: i.shop_name }))}</div>` : ''}
      <button class="btn small ghost" style="margin-top:8px;min-height:34px" type="button" data-del="${esc(i.id)}">${esc(t('wr.del'))}</button>
    </div>`).join('')}</div>`;
}

async function load(): Promise<void> {
  try {
    items = check(await sb.from('wardrobe_items').select('id,title,category,size,color,photo,shop_name,shop_id,source,created_at').order('created_at', { ascending: false })) as Item[];
    draw();
  } catch (e) { app.innerHTML = emptyBox(errText(e), ''); }
}

/** Shrink in the phone, then upload a large and a small copy into u/<user id>/. */
async function upload(file: File): Promise<string> {
  const shrink = async (max: number) => {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/webp', 0.8));
    if (!blob) throw new Error('photo');
    return blob;
  };
  const key = crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
  const path = `u/${uid}/${key}_l.webp`;
  const store = sb.storage.from(PHOTO_BUCKET);
  const a = await store.upload(path, await shrink(1200), { contentType: 'image/webp', cacheControl: '31536000' });
  const b = await store.upload(path.replace('_l.', '_s.'), await shrink(400), { contentType: 'image/webp', cacheControl: '31536000' });
  if (a.error || b.error) throw a.error || b.error;
  return path;
}

app.addEventListener('click', async (ev) => {
  const el = ev.target as HTMLElement;
  if (el.closest('#add')) { adding = true; photo = ''; draw(); ($('#wform input[name=title]') as HTMLInputElement)?.focus(); return; }
  if (el.closest('#cancel')) { adding = false; draw(); return; }
  const c = el.closest<HTMLElement>('[data-cat]');
  if (c) { cat = c.dataset.cat || ''; draw(); return; }
  const d = el.closest<HTMLButtonElement>('[data-del]');
  if (d) {
    if (!d.dataset.sure) { d.dataset.sure = '1'; d.textContent = t('wr.del2'); return; }
    try { check(await sb.from('wardrobe_items').delete().eq('id', d.dataset.del)); items = items.filter((i) => i.id !== d.dataset.del); draw(); }
    catch (e) { toast(errText(e)); }
  }
});
app.addEventListener('change', async (ev) => {
  const el = ev.target as HTMLInputElement;
  if (el.id !== 'wfile' || !el.files?.[0]) return;
  const form = $('#wform') as HTMLFormElement;
  const keep = Object.fromEntries(new FormData(form));
  toast(t('e.uploading'));
  try { photo = await upload(el.files[0]); } catch { toast(t('e.err.photo')); }
  draw();
  const f2 = $('#wform') as HTMLFormElement;
  Object.entries(keep).forEach(([k, v]) => { const inp = f2.elements.namedItem(k) as HTMLInputElement | null; if (inp) inp.value = String(v); });
});
app.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const fd = new FormData(ev.target as HTMLFormElement);
  const title = String(fd.get('title') || '').trim();
  const err = $('#werr');
  if (!title) { err.textContent = t('e.err.title'); err.hidden = false; return; }
  try {
    check(await sb.from('wardrobe_items').insert({
      title, category: String(fd.get('category') || 'other'),
      size: String(fd.get('size') || '').trim().toUpperCase() || null,
      color: String(fd.get('color') || '').trim() || null, photo: photo || null,
    }));
    adding = false; photo = '';
    toast(t('wr.saved'));
    await load();
  } catch (e) { err.textContent = errText(e); err.hidden = false; }
});

sb.auth.getSession().then(({ data }) => {
  uid = data.session?.user.id || '';
  if (!uid) { app.innerHTML = ''; $('#intro').hidden = false; return; }
  void load();
});
