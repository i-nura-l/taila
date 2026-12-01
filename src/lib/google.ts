// Is "Sign in with Google" switched on in Supabase (Authentication > Sign In / Providers > Google)?
// Asked once per visit from Supabase's public settings, so the button appears by itself
// as soon as the founder turns Google on, with no code change.
import { SUPABASE_URL, SUPABASE_KEY } from '../config';

let cached: Promise<boolean> | null = null;
export function googleReady(): Promise<boolean> {
  if (cached) return cached;
  try {
    const s = sessionStorage.getItem('taila_google');
    if (s) return (cached = Promise.resolve(s === '1'));
  } catch { /* private mode */ }
  cached = fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_KEY } })
    .then((r) => r.json())
    .then((j: { external?: { google?: boolean } }) => {
      const on = !!j.external?.google;
      try { sessionStorage.setItem('taila_google', on ? '1' : '0'); } catch { /* ignore */ }
      return on;
    })
    .catch(() => false);
  return cached;
}
