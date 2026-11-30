# TAILA

Free, phone-first shop pages for Bishkek clothing sellers: real sizes in stock, the date
stock was last confirmed, and a reserve button.

## What is here

| Path | What it is |
| --- | --- |
| `src/pages/index.astro` | Home: choose a size, search across shops |
| `src/pages/shop.astro` | Public shop page, `/shop/?s=<address>` |
| `src/pages/item.astro` | Product page with the reserve form, `/item/?id=<id>` |
| `src/pages/my.astro` | A shopper's reservations (kept in their phone, no account) |
| `src/pages/seller.astro` | Seller cabinet: sign in, products, stock, reservations |
| `src/pages/privacy.astro` | Privacy notice (fill `CONTACT` in `src/config.ts` before real shoppers) |
| `src/scripts/` | The code behind each page |
| `src/lib/api.ts`, `src/lib/ui.ts` | Shared helpers (database calls, product card, reservation slip) |
| `src/i18n.ts` | All interface text, Russian and Kyrgyz |
| `supabase/migrations/` | The database: tables, row-level security, functions |
| `supabase/functions/telegram-webhook/` | Telegram bot webhook (deployed 30 Nov 2026, verify_jwt off) |

## Run it on your computer

```bash
npm install        # also creates package-lock.json: commit that file
npm run dev        # http://localhost:4321
```

## How it fits together

- No server of our own. Pages are plain HTML from a CDN; the browser calls database
  functions in Supabase. Public pages make one call per screen and load no libraries.
- Shoppers never read tables. Only functions such as `search_items`, `get_shop_page`
  and `reserve_item` are open to them.
- `reserve_item` takes a piece out of stock and writes the reservation in one atomic
  step, so two people cannot reserve the last piece.
- Sellers read and change only their own shop (row-level security on every table).
- Shoppers see "in stock / last one", not exact counts.
- Founder-led onboarding: set up a shop, then Shop settings > Invite owner sends a one-time
  link (7 days). The owner signs in through it; then you can leave the shop.

## Deploy

- Production: Cloudflare Workers (static assets), Worker `taila`, connected to this repo.
  Every push to `main` is built (`npm run build`) and deployed (`npx wrangler deploy`,
  settings in `wrangler.jsonc`). Custom domains: taila.page and www.taila.page.
- GitHub Actions only checks that the site builds and reports page sizes.

## Known temporary choices

- Photos are in Supabase Storage for now; move to Cloudflare R2 before real traffic
  (`photoUrl` in `src/lib/api.ts` and `addPhotos` in `src/scripts/seller.ts` are the only places to change).
- Shop links use `?s=`; pretty links (`taila.page/<shop>`) are possible now that Cloudflare serves the site.
- Demo shops are marked `is_demo`. Remove them with `delete from shops where is_demo;`.
