# Highgrow: notes for Claude Code sessions

Read this first. Earlier sessions ran on a Mac; development now continues on **Windows**.

## What this is
An open-source desktop CRM for the cannabis industry. It's a clean public fork of the owner's private Lovable app (`highgrow-connect`, which stays private: never copy its git history, `.env` or `.lovable/` folder here). The goal is a GitHub repo whose Releases ship **Mac (.dmg) and Windows (.exe)** installers.

## Where things stand
- **Roadmap:** `docs/PLAN.md`, Phases 0–6. **Phase 0 is done.** **Next: Phase 1**, replacing Supabase with local SQLite through Drizzle.
- **Product rules to keep while porting:** `AGENTS.md`. These are send safety, AI draft reuse and evidence rules. Where they mention orgs, workspaces or RLS, translate them to single-user behavior.
- **Old schema reference:** `supabase/migrations/*.sql` (21 tables). There are 258 Supabase calls in about 40 files; the heaviest are `src/lib/crm.functions.ts`, `social.functions.ts`, `gmail.functions.ts`, `mailgun.functions.ts` and `tasks.functions.ts`.
- **Still Lovable-dependent at runtime:** `src/server/ai-call.server.ts` (AI gateway), `src/lib/discovery.functions.ts` (Maps gateway) and `src/integrations/lovable/appUserConnector*.ts` (Gmail connect). They are replaced in Phases 2 and 4.

## Commands (PowerShell-friendly)
`npm install` · `npm run dev` · `npm test` · `npm run typecheck` · `npm run build` · `npm start`

## Rules
- Keep the tests passing (190 at the end of Phase 0) and the type check clean before each commit.
- Windows and Mac both matter. Use `path.join` instead of hard-coded `/` paths. Pick native modules with prebuilt binaries for Windows, macOS arm64 and macOS x64. Build installers in GitHub Actions, not locally.
- Never commit `.env`, API keys or `*.db` files.
- One user per install: don't add logins or multi-tenant code back.
