# Highgrow: notes for Claude Code sessions

Read this first. Development is currently on a **Mac** (Apple Silicon); Windows support still matters.

## What this is
An open-source desktop CRM for the cannabis industry. It's a clean public fork of the owner's private Lovable app (`highgrow-connect`, which stays private: never copy its git history, `.env` or `.lovable/` folder here). The goal is a GitHub repo whose Releases ship **Mac (.dmg) and Windows (.exe)** installers.

## Where things stand
- **Desktop shell:** `electron/main.mjs` starts the built server (`.output/server`) inside Electron on a random 127.0.0.1 port; data goes to Electron's userData folder. Quitting closes the database through `globalThis.__highgrowCloseDb`.
- **Roadmap:** `docs/PLAN.md`, Phases 0–6. **Phases 0 and 1 are done.** **Next: Phase 2**, bring-your-own API keys in Settings (AI, Google Places, email).
- **Product rules to keep while porting:** `AGENTS.md`. These are send safety, AI draft reuse and evidence rules. Where they mention orgs, workspaces or RLS, translate them to single-user behavior.
- **Database:** embedded Postgres (PGlite) in `src/server/db/`. `supabase/migrations/*.sql` is still the live schema: add new migrations there (they run in filename order on next launch). Code keeps using the Supabase-style client (`supabase`, `supabaseAdmin`, `context.supabase`); it's a local stand-in (`src/integrations/local-db/client.ts`). If a query uses a builder method the stand-in lacks, add it there and cover it in `src/server/db/local-db.test.ts`.
- **Data folder:** `HIGHGROW_DATA_DIR` or the OS default (see `dataDir()`); `npm run dev` should use `HIGHGROW_DATA_DIR=.data`.
- **No Lovable services at runtime.** Keys live in Settings → Connections (`app_settings` table, secrets encrypted): AI via `src/server/ai-provider.server.ts` (OpenAI-compatible or Anthropic), Google Places/Geocoding via `src/server/google.server.ts`, Gmail via the user's own OAuth client (`src/server/gmail-oauth.server.ts`), Mailgun/Resend via the user's keys. TikTok account stats are off (needs TikTok app approval).
- **Data moves:** Settings → Your data imports/exports a `highgrow-export` JSON (`src/server/import/`); `scripts/export-from-hosted.js` exports from the hosted app.

## Commands (PowerShell-friendly)
`npm install` · `npm run desktop` (build + open in Electron) · `npm run dist:mac` · `npm run dev` (PowerShell: `$env:HIGHGROW_DATA_DIR=".data"; npm run dev`) · `npm test` · `npm run typecheck` · `npm run build` · `npm start`

## Rules
- Keep the tests passing (207 now) and the type check clean before each commit.
- Windows and Mac both matter. Use `path.join` instead of hard-coded `/` paths. Avoid native modules where possible (PGlite was chosen for that); any that are added need prebuilt binaries for Windows, macOS arm64 and macOS x64. The Mac app can be built locally with `npm run dist:mac` (unsigned arm64 `.dmg`/`.zip` in `release/`); Windows installers need a Windows machine or GitHub Actions.
- Never commit `.env`, API keys or `*.db` files.
- One user per install: don't add logins or multi-tenant code back.
