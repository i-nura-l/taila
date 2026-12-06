import { defineConfig } from 'astro/config';

// SITE_BASE is only set for the GitHub Pages test build (/taila/).
// On Cloudflare Pages with taila.page the site lives at "/".
export default defineConfig({
  site: process.env.SITE_URL || 'https://taila.page',
  base: process.env.SITE_BASE || '/',
  output: 'static',
  build: { inlineStylesheets: 'always' },
  // es2022 allows top-level await (i18n.ts loads Kyrgyz only when chosen).
  // Supported since Safari/iOS 15 and Chrome 89 (2021).
  vite: { build: { target: 'es2022' } },
});
