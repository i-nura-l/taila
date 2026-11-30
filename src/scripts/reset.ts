// Password reset. Two states on one page:
// - ask:  email field -> Supabase emails a one-time link back to this page
// - set:  opened from that link (Supabase signs the person in for recovery) -> new password
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY } from '../config';
import { esc, $, BASE } from '../lib/api';
import { t } from '../i18n';

const sb = createClient(SUPABASE_URL, SUPABASE_KEY);
const here = `${location.origin}${BASE}reset/`;
const app = $('#app');

// Supabase puts errors in the address after "#", e.g. an expired link.
const hash = new URLSearchParams(location.hash.slice(1));
const linkError = hash.get('error_code') || hash.get('error');
let recovering = hash.get('type') === 'recovery';

function errorText(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('rate limit') || m.includes('security purposes')) return t('s.err.rate');
  if (m.includes('different from the old')) return t('pw.same');
  if (m.includes('password')) return t('s.err.weak');
  if (m.includes('not authorized') || m.includes('sending')) return t('s.err.mail');
  return message;
}

function drawAsk(note = ''): void {
  const email = new URLSearchParams(location.search).get('email') || '';
  app.innerHTML = `
    <p class="muted">${esc(t('pw.p'))}</p>
    ${note ? `<p class="notice" style="margin-top:12px">${esc(note)}</p>` : ''}
    <form id="ask" novalidate>
      <label class="field"><span>${esc(t('s.email'))}</span>
        <input class="input" name="email" type="email" autocomplete="email" value="${esc(email)}" required></label>
      <p class="error" id="err" hidden></p>
      <button class="btn block" style="margin-top:14px" type="submit">${esc(t('pw.send'))}</button>
    </form>`;
}

function drawSet(): void {
  app.innerHTML = `
    <p class="muted">${esc(t('pw.new.p'))}</p>
    <form id="set" novalidate>
      <label class="field"><span>${esc(t('pw.new'))}</span>
        <input class="input" name="password" type="password" minlength="8" autocomplete="new-password" required></label>
      <p class="error" id="err" hidden></p>
      <button class="btn block" style="margin-top:14px" type="submit">${esc(t('pw.save'))}</button>
    </form>`;
}

function drawDone(): void {
  app.innerHTML = `
    <p><b>${esc(t('pw.done'))}</b></p>
    <a class="btn block" style="margin-top:14px" href="${esc(BASE)}my/">${esc(t('pw.to.my'))}</a>
    <a class="btn ghost block" style="margin-top:10px" href="${esc(BASE)}seller/">${esc(t('pw.to.seller'))}</a>`;
}

function showErr(text: string): void {
  const err = $('#err');
  err.textContent = text;
  err.hidden = false;
}

app.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target as HTMLFormElement;
  const btn = form.querySelector('button[type=submit]') as HTMLButtonElement;
  const fd = new FormData(form);
  btn.disabled = true;
  try {
    if (form.id === 'ask') {
      const email = String(fd.get('email') || '').trim();
      if (!email.includes('@')) return showErr(t('pw.bad.email'));
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: here });
      if (error) return showErr(errorText(error.message));
      // Same answer whether or not the account exists, so nobody can probe emails.
      drawAsk(t('pw.sent', { e: email }));
    } else if (form.id === 'set') {
      const password = String(fd.get('password') || '');
      if (password.length < 8) return showErr(t('s.err.weak'));
      const { error } = await sb.auth.updateUser({ password });
      if (error) return showErr(errorText(error.message));
      drawDone();
    }
  } finally {
    btn.disabled = false;
  }
});

sb.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') { recovering = true; drawSet(); }
});

void (async () => {
  if (linkError) { drawAsk(t('pw.expired')); return; }
  const { data } = await sb.auth.getSession();
  if (recovering && data.session) drawSet();
  else if (!recovering) drawAsk();
  // Recovering without a session yet: the PASSWORD_RECOVERY event will draw the form.
  // If it never comes (link already used), offer a new link.
  else setTimeout(() => { if (!app.querySelector('form')) drawAsk(t('pw.expired')); }, 5000);
})();
