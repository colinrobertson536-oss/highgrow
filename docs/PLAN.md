# Highgrow Desktop — Migration Plan

Turn the Lovable-hosted **highgrow-connect** CRM into a free, open-source desktop app that anyone in the cannabis industry can download from GitHub and run on their own computer. Their data stays on their machine and they use their own API keys.

_Written 2026-12-04. The source was the private Lovable repo; this repo is its clean public fork._

---

## Where the code stands today

- **Size:** about 33,000 lines of TypeScript, not counting the stock UI kit. 13 app screens, about 140 tests.
- **Stack:** TanStack Start (React 19 + server functions on Node), Tailwind, shadcn/ui, React Query.
- **Database:** Supabase Postgres. 21 tables, 65 row-level security policies, 7 SQL functions, and **258 Supabase queries** spread over about 40 files. The heaviest are `crm.functions.ts` (42), `social.functions.ts` (25), `gmail.functions.ts` (23), `mailgun.functions.ts` (17) and `tasks.functions.ts` (15).
- **The `drizzle/schema.ts` file is empty.** Drizzle is installed, but nothing uses it yet.
- **File storage:** Supabase Storage, for lead attachments.

### Lovable-only pieces that must be replaced

| Piece                                                                  | Today                                        | Replacement                                                                                                                  |
| ---------------------------------------------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| AI drafts (about 12 call sites; Gemini 2.5 Flash and GPT models)       | `ai.gateway.lovable.dev` + `LOVABLE_API_KEY` | One AI module that takes the user's own key: Anthropic, OpenAI or an OpenAI-compatible URL (covers Ollama for free local AI) |
| Store discovery (Google Places)                                        | `connector-gateway.lovable.dev/google_maps`  | Direct Google Places API (New) with the user's own key                                                                       |
| Map display                                                            | Lovable connector browser key                | The user's own Maps JavaScript key, or the free OpenStreetMap tiles (Leaflet)                                                |
| Gmail connect (read/send/modify)                                       | Lovable app-user connector                   | The user's own Google OAuth client, **or** an SMTP + IMAP app password (see Phase 4)                                         |
| Auth (login, orgs, roles)                                              | Supabase Auth + `@lovable.dev/cloud-auth-js` | **Removed.** One user per install. An optional app lock (password or Touch ID) comes later                                   |
| Error reporting                                                        | `lovable-error-reporting.ts`                 | Local log file plus a "copy diagnostics" button                                                                              |
| Build config                                                           | `@lovable.dev/vite-tanstack-config`          | Plain Vite + TanStack config                                                                                                 |
| Public endpoints (Mailgun webhook, unsubscribe, weekly scorecard cron) | Hosted routes                                | See Phase 4: polling, reply-based unsubscribe, a scheduler inside the app                                                    |
| TikTok/social lookups                                                  | `TIKTOK_API_KEY` server secret               | The user's own key, or the feature is off until one is added                                                                 |

---

## Decisions (settled 2026-12-04)

1. **Name and repo:** `highgrow`, a new public repo with no Lovable history. The old `highgrow-connect` repo stays private and its committed Google Maps key should be restricted or rotated.
2. **License:** MIT.
3. **Lovable version:** kept running as the reference until the desktop build has the same features, then frozen.
4. **Desktop shell:** Electron. Releases must ship **Mac (.dmg) and Windows (.exe)** installers, built by GitHub Actions on macOS and Windows runners. A Windows PC can't build the Mac app locally.
5. **Single user per install:** no logins, organizations or row-level security.
6. **Development continues on Windows** after Phase 0. Commands in the README must work in PowerShell, and any native module must have Windows prebuilds.
7. **Database: PGlite, not SQLite** (decided in Phase 1). PGlite is real Postgres compiled to WebAssembly, so the original 20 migrations, arrays, JSON columns and triggers run unchanged, and there are no native modules to build per platform.

**Status (2026-12-06):** Phases 0–2 done. Phase 3: Mac (Apple Silicon and Intel) and Windows x64 installers build on GitHub Actions and are published to Releases on `v*` tags (Windows not yet tried on a real PC; unsigned). Phase 4 done: Gmail via your own OAuth client, outreach through Gmail with the send guard when no Mailgun/Resend is set up, mailto unsubscribe honored by reply sync. Phase 5 import/export done. 227 tests pass. The app updates itself from GitHub Releases.

---

## Phases

Each phase ends with something that runs, so you can stop after any of them.

### Phase 0 — Clean fork (small)

- Create the new public repo and copy `src/`, tests and config without history or `.env`.
- Add `LICENSE`, `.env.example`, a README with screenshots, and `CONTRIBUTING.md`.
- Remove the `@lovable.dev/*` packages, `.lovable/`, `AGENTS.md` Lovable notes, `lovable-error-reporting.ts` and the sitemap route.
- Replace the build config with plain Vite + TanStack Start.
- **Done when** `npm install && npm run build` works with no Lovable packages and the tests run. Some will fail until the database swap.

### Phase 1 — Local database ✅ done 2026-12-04

What was built instead of the original SQLite rewrite:

- **Embedded Postgres (PGlite)** in `src/server/db/pglite.server.ts`. On first open it creates stand-ins for Supabase's `auth`/`storage` schemas (`supabase-prelude.sql`), applies `supabase/migrations/*.sql` in order (tracked in `_highgrow_migrations`), and creates the single local user, whose existing trigger seeds the workspace, pipeline stages, templates and demo leads.
- **A local drop-in for the Supabase client** (`src/integrations/local-db/client.ts`), so the 258 existing queries didn't need rewriting. `src/server/db/execute.server.ts` turns each query into parameterized SQL with PostgREST behaviour (JSON results, `single()` errors, `or()`/`not()` filter strings, embedded relations, upserts, JSON-path filters).
- Server code runs queries directly; browser code sends them to `POST /api/local-db`, which only accepts requests carrying the app's own header.
- **Attachments** are files in `<data dir>/files/<bucket>/`, served by `/api/local-storage`.
- **No sign-in:** `/auth` redirects to the dashboard and every server function runs as the local user.
- **Per-install secret** (`<data dir>/install-secret`) for encrypting stored keys and signing unsubscribe links, so no `.env` is needed.
- Data folder: macOS `~/Library/Application Support/Highgrow`, Windows `%APPDATA%\Highgrow`, Linux `~/.local/share/highgrow`; override with `HIGHGROW_DATA_DIR` (dev uses `.data/`).
- Known issue carried over from the hosted version: `/leads/<id>` shows the Leads list, because the Leads page has no slot for the detail page. Fix in a later pass.

### Phase 2 — Bring-your-own keys and settings (medium)

- Add a **Settings → Connections** screen for the AI provider and key, the Google Places key, the email provider and the optional TikTok key, each with a "Test" button.
- Store keys encrypted at rest. The app already has `connectionKeyCrypto.server.ts`; in Electron, use the OS keychain through `safeStorage`.
- Write a single `ai.ts` module with provider adapters (Anthropic / OpenAI / OpenAI-compatible) and point the existing call sites at it. Keep the existing prompt files and AI usage logging.
- Call Google Places directly. Keep the field mask in `discovery.functions.ts` and add a cost note in the UI, since searches cost money.
- Features with no key show a "Connect X to use this" empty state instead of an error.
- **Done when** a fresh install with no keys opens cleanly, and adding keys turns on discovery and AI drafts.

### Phase 3 — Desktop packaging (medium)

- Wrap the app in Electron. The main process starts the TanStack server on a random localhost port and the window loads it.
- Build installers with `electron-builder`: `.dmg` (Mac, Apple Silicon and Intel), `.exe` (Windows) and an AppImage (Linux).
- A GitHub Actions workflow builds all three when a version tag is pushed and attaches them to a GitHub Release.
- Turn on auto-update from GitHub Releases (`electron-updater`).
- **Code signing:** ship unsigned at first, with install instructions for getting past the security warnings. Later, buy an Apple Developer account ($99/yr) to sign and notarize, and optionally a Windows signing certificate.
- **Done when** someone downloads a release, installs it and gets to the dashboard without a terminal.

### Phase 4 — Email without a server (medium–hard)

A desktop app has no public address, so the parts that depend on incoming web requests change:

- **Sending:** offer (a) **SMTP with an app password**, which works for Gmail, Outlook and most hosts with no Google review; (b) **Mailgun or Resend** with the user's own key; (c) **Gmail OAuth** with the user's own Google Cloud client, as an advanced option.
- **Replies and bounces:** check the inbox over IMAP (or the Gmail API) on a timer instead of using the Mailgun webhook. Mailgun users can poll Mailgun's events API.
- **Unsubscribe (required by US anti-spam law, CAN-SPAM):** add a `List-Unsubscribe: mailto:` header plus a footer line asking people to reply "unsubscribe". The reply checker adds those senders to the suppression list automatically. Optionally document a tiny free hosted unsubscribe page for people who want a clickable link.
- **Send-guard, pacing and limits:** these already run on your side and keep working unchanged against the local database.
- **Weekly scorecard:** run it from a scheduler inside the app when it's open, and show it as a notification or screen instead of an email.
- **Done when** sending, reply detection and unsubscribes work end to end with an SMTP/IMAP account.

### Phase 5 — Moving your data and onboarding (small–medium)

- Write a **Supabase export script** for your own use that dumps every table and attachment to a JSON/ZIP bundle. Because the local schema is the same as the hosted one, the import can insert rows table by table.
- Add **Settings → Import** to read that bundle, plus a general **CSV import** for leads and contacts.
- Add **backup and restore**: one-click export of the database and attachments, plus automatic local backups.
- Build a first-run walkthrough: choose your role (brand / distributor / retailer), choose your states, connect keys, and optionally load the demo data.
- **Done when** your real Lovable data opens in the desktop app.

### Phase 6 — Public launch (small)

- Polish the README: what it is, screenshots, a "What you'll need" list (API keys and their rough costs), and a privacy statement that data never leaves your computer except to the services you connect.
- Add issue templates and a public roadmap.
- **Cannabis-specific notes:** keep store discovery to public business listings, add no age or sales features, and tell users to follow their state's marketing rules.
- Seed the event calendar data, which is already in `cannabis-events.ts`, and accept community pull requests for events.
- Announce it in cannabis industry business communities and on LinkedIn, with Pinch Products as an example user.

---

## Later, optional

- An optional **sync server** (Docker, Postgres) for small teams that want to share one CRM.
- **Plugin points** for state license-database lookups (for example importing a state's public dispensary license list).
- A mobile companion for logging store visits.

---

## Risks

| Risk                                          | Mitigation                                                                                   |
| --------------------------------------------- | -------------------------------------------------------------------------------------------- |
| The Supabase → SQLite rewrite breaks behavior | Do it file by file behind one data layer; the existing tests guard each step                 |
| Google won't approve a public Gmail app       | Default to SMTP/IMAP; Gmail OAuth only with the user's own Google client                     |
| Users run up Places or AI bills               | Show estimated costs, add monthly caps in settings, and support free local AI through Ollama |
| Unsigned installers scare users               | Clear install instructions now; signing once there's traction                                |
| Two codebases drift apart                     | Freeze the Lovable version once Phase 5 is done                                              |

## Rough size

Phase 1 is about half of all the work. Phases 2–4 are about equal to each other. Phases 0, 5 and 6 are short. Done with Claude Code in a local repo, Phases 0–3 make a usable, installable app; Phase 4 completes email, and Phase 5 brings over your existing data.
