# Unrot

A public archive at **https://unrot.abhi.now** paired with a cross-platform browser extension (`extension/`, built with [WXT](https://wxt.dev)) for saving Instagram posts and reels directly to your archive. Built with Astro, vanilla TypeScript, Tailwind, Better Auth, Cloudflare D1, and R2.

## Architecture

- **Public archive & inline admin** (`src/`): Astro SSR on Cloudflare Workers backed by D1 and R2. Visitors browse the public feed; signing in via Google OAuth at `/login` (restricted by `ADMIN_EMAIL`) unlocks inline **Edit**, **Delete** (soft-delete), and **Manage tags** controls directly on the site.
- **Browser extension** (`extension/`): Configured Linkding-style with your instance URL and `API_KEY`.
  - Shows a **bookmark-check** icon on Instagram posts and reels that are already saved.
  - Adds an **Unrot** button next to Instagram's native Save button on opened posts/reels (and works from the toolbar popup), letting you tag (with autocomplete + inline tag creation), add Markdown notes, and upload media directly in-browser.

## Local development

Use Node 22.12+ and pnpm.

```sh
pnpm install
cp .dev.vars.example .dev.vars   # fill in Google OAuth, ADMIN_EMAIL, API_KEY
pnpm db:init
pnpm dev --background
```

Manage background development with `pnpm astro dev status`, `pnpm astro dev logs`, and `pnpm astro dev stop`.

`wrangler.jsonc` is the single Cloudflare configuration for both local dev and production. [`astro.config.mjs`](astro.config.mjs) sets `remoteBindings: false`, so `pnpm dev` and `pnpm build` stay strictly local against `.wrangler/state/v3`.

## Browser extension (Chrome & Firefox)

```sh
pnpm ext:build          # outputs extension/.output/chrome-mv3
pnpm ext:build:firefox  # outputs extension/.output/firefox-mv2
```

- **Chrome / Chromium:** open `chrome://extensions`, enable Developer mode, and **Load unpacked** → `extension/.output/chrome-mv3`.
- **Firefox:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** → `extension/.output/firefox-mv2/manifest.json` (or run `pnpm ext:dev:firefox`).
- Click the Unrot toolbar icon and enter your instance URL (e.g. `https://unrot.abhi.now` or `http://127.0.0.1:4321`) and `API_KEY`.

## Deploy to Cloudflare

1. Apply D1 migrations (public archive + Better Auth tables):
   ```sh
   pnpm wrangler d1 migrations apply unrot --remote
   ```
2. Configure production secrets:
   ```sh
   pnpm wrangler secret put BETTER_AUTH_SECRET
   pnpm wrangler secret put BETTER_AUTH_URL        # https://unrot.abhi.now
   pnpm wrangler secret put GOOGLE_CLIENT_ID
   pnpm wrangler secret put GOOGLE_CLIENT_SECRET
   pnpm wrangler secret put ADMIN_EMAIL            # allowed Google email(s), comma-separated
   pnpm wrangler secret put API_KEY                # bearer token for the browser extension
   ```
   Add `https://unrot.abhi.now/api/auth/callback/google` (and `http://127.0.0.1:4321/api/auth/callback/google` for dev) as authorized redirect URIs in Google Cloud Console.
3. Optional Cobalt fallback secrets (used only if direct Instagram media download fails):
   ```sh
   pnpm wrangler secret put COBALT_URL             # defaults to https://download.abhi.now
   pnpm wrangler secret put COBALT_API_KEY
   ```
4. Deploy:
   ```sh
   pnpm cloudflare:check
   pnpm deploy
   ```

## Validation

```sh
pnpm check
pnpm test
pnpm build
pnpm test:browser
pnpm ext:check && pnpm ext:build && pnpm ext:build:firefox
```
