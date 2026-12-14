# Highgrow: notes for Claude Code sessions

Read this first. Development is currently on a **Mac** (Apple Silicon); Windows support still matters.

## What this is

An open-source desktop CRM for the cannabis industry. It's a clean public fork of the owner's private Lovable app (`highgrow-connect`, which stays private: never copy its git history, `.env` or `.lovable/` folder here). The goal is a GitHub repo whose Releases ship **Mac (.dmg) and Windows (.exe)** installers.

## Where things stand

- **Desktop shell:** `electron/main.mjs` starts the built server (`.output/server`) inside Electron on 127.0.0.1:47820 (any free port if that's taken; a fixed port keeps localStorage between launches). It grants only geolocation, only to the app's own pages; the Mac build's Info.plist explains location use; data goes to Electron's userData folder. Quitting closes the database through `globalThis.__highgrowCloseDb`.
- **Roadmap:** `docs/PLAN.md`, Phases 0–6. Phases 0–2 and 5 are done; Phase 3 builds run on GitHub Actions (`.github/workflows/build.yml`: Windows .exe + Mac .dmg/.zip for Apple Silicon and Intel on every push to main, attached to a Release on `v*` tags). README has install steps and screenshots (`docs/screenshots/`, taken from the sample-data workspace, not real leads). The Windows installer hasn't been tried on a real PC yet.
- **Updates:** `electron/updater.mjs` checks GitHub's latest release (15 s after launch, every 6 h, Help → Check for Updates). Windows runs the new `Highgrow-Setup-*.exe` silently; Mac downloads the `-mac-<arch>.zip`, swaps the `.app` after quitting and reopens it (no signing needed; falls back to the release page if the app can't be replaced, e.g. run from the disk image). Asset names come from `artifactName` in package.json: keep them in step with `pickAsset` in `electron/update-utils.mjs`. To ship an update: bump `version` in package.json, push, then push a `v<version>` tag. `HIGHGROW_FAKE_VERSION=0.0.1` makes a build think it's old, for testing.
- **Product rules to keep while porting:** `AGENTS.md`. These are send safety, AI draft reuse and evidence rules. Where they mention orgs, workspaces or RLS, translate them to single-user behavior.
- **Database:** embedded Postgres (PGlite) in `src/server/db/`. `supabase/migrations/*.sql` is still the live schema: add new migrations there (they run in filename order on next launch). Code keeps using the Supabase-style client (`supabase`, `supabaseAdmin`, `context.supabase`); it's a local stand-in (`src/integrations/local-db/client.ts`). If a query uses a builder method the stand-in lacks, add it there and cover it in `src/server/db/local-db.test.ts`.
- **Data folder:** `HIGHGROW_DATA_DIR` or the OS default (see `dataDir()`); `npm run dev` should use `HIGHGROW_DATA_DIR=.data`.
- **No Lovable services at runtime.** Keys live in Settings → Connections (`app_settings` table, secrets encrypted): AI via `src/server/ai-provider.server.ts` (OpenAI-compatible or Anthropic), Google Places/Geocoding via `src/server/google.server.ts`, Gmail via the user's own OAuth client (`src/server/gmail-oauth.server.ts`), Mailgun/Resend via the user's keys. Cold outreach goes through Mailgun/Resend when set up, otherwise through the chosen Gmail inbox (`src/server/gmail-send.server.ts`); the send guard (5-min gap, daily/weekly caps) covers every path. TikTok features were removed (they needed a Lovable service).
- **Gmail quota:** background jobs run once per open window. Reply scan and sent-mail sync keep per-inbox cursors in `app_settings` (`gmail.reply_scan_after.*`, `gmail.sent_scan_after.*`) so they read only new mail; keep new Gmail jobs incremental.
- **Location:** `src/lib/geo-store.ts`. The computer's location first (with our own 8 s cut-off: `getCurrentPosition` can stay silent while macOS waits for permission), else the home base address from Settings (`location.home_base`, geocoded by `src/lib/home-base.functions.ts`). There is no built-in fallback address; with neither, distance features say so.
- **Signed-in pages render client-only** (`ssr: false` on `_authenticated`); long lists (Dashboard, Pipeline) are capped with a link or "Show more".
- **Data moves:** Settings → Your data imports/exports a `highgrow-export` JSON (`src/server/import/`); `scripts/export-from-hosted.js` exports from the hosted app.

## Commands (PowerShell-friendly)

`npm install` · `npm run desktop` (build + open in Electron) · `npm run dist:mac` · `npm run dev` (PowerShell: `$env:HIGHGROW_DATA_DIR=".data"; npm run dev`) · `npm test` · `npm run test:e2e` (Playwright, throwaway data; once: `npx playwright install chromium`) · `npm run typecheck` · `npm run build` · `npm start`

## Rules

- Keep the tests passing (242 now) and the type check clean before each commit.
- If the project folder's path contains a colon (Finder shows it as `/`), vitest can't load test files; run tests from a copy at a path without one.
- Windows and Mac both matter. Use `path.join` instead of hard-coded `/` paths. Avoid native modules where possible (PGlite was chosen for that); any that are added need prebuilt binaries for Windows, macOS arm64 and macOS x64. The Mac app can be built locally with `npm run dist:mac` (unsigned `.dmg`/`.zip` in `release/`; `electron-builder --mac dir --arm64` for a quick local `.app`); Windows installers need a Windows machine or GitHub Actions.
- Never commit `.env`, API keys or `*.db` files.
- One user per install: don't add logins or multi-tenant code back.
