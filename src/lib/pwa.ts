// Install TAILA like an app (home-screen icon, opens full screen).
// Android/Chrome: the browser offers a prompt we keep and show on the Profile button.
// iPhone: there is no prompt, so the button explains "Share -> Add to Home Screen".
import { BASE } from './api';

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();

export const isInstalled = (): boolean =>
  matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
export const isIOS = (): boolean => /iphone|ipad|ipod/i.test(navigator.userAgent);
export const canInstall = (): boolean => !isInstalled() && (deferred !== null || isIOS());

/** Run fn now and whenever installing becomes possible or done. */
export function onInstallChange(fn: () => void): void {
  listeners.add(fn);
  fn();
}

/** Shows the browser prompt. Returns false when the caller should explain the iPhone steps. */
export async function install(): Promise<boolean> {
  if (!deferred) return false;
  await deferred.prompt();
  await deferred.userChoice.catch(() => null);
  deferred = null;
  listeners.forEach((f) => f());
  return true;
}

export function initPwa(): void {
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // keep it for our own button instead of a surprise banner
    deferred = e as InstallPrompt;
    listeners.forEach((f) => f());
  });
  addEventListener('appinstalled', () => { deferred = null; listeners.forEach((f) => f()); });
  if ('serviceWorker' in navigator) {
    // After the page has loaded, so it never slows down the first visit.
    addEventListener('load', () => { navigator.serviceWorker.register(`${BASE}sw.js`).catch(() => {}); });
  }
}
