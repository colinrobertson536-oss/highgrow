# Highgrow

**A free, open-source CRM for the cannabis industry that runs on your own computer.**

Highgrow helps brands, distributors and sales reps find dispensaries, track leads, plan store visits, and write and send outreach, with help from AI if you want it. Your retailer lists and contacts stay on your machine. You connect your own API keys, so there's no subscription.

> **Status: early, in the middle of a rebuild.** Highgrow started as a hosted web app and is being turned into a desktop app for Mac and Windows. See [docs/PLAN.md](docs/PLAN.md) for the roadmap. It now runs entirely on your computer with a built-in database. Search, AI drafting and email sending still need their API key setup (Phase 2), so for now it's mainly for developers. Installers will appear on the [Releases](../../releases) page once Phase 3 is done.

## Features

- **Discover:** find dispensaries and smoke shops by area using Google Places, then import them as leads.
- **Leads and pipeline:** a drag-and-drop pipeline, contacts, notes, attachments, tags and duplicate cleanup.
- **Outreach:** AI-drafted cold emails and follow-ups with safety rails, including send pacing, daily caps, a suppression list, and approval of the exact draft before a bulk send.
- **Reply inbox:** see who answered and draft replies.
- **Map and day routes:** plan store visits and see your next stops.
- **Events:** a calendar of cannabis trade shows and conferences.
- **Tasks and dashboard:** follow-up lanes, deals to close and a weekly scorecard.
- **Creators:** find and pitch social media creators.

## What you'll need

| For | You bring | Rough cost |
|---|---|---|
| AI drafting | A Google Gemini, OpenAI, Anthropic or OpenRouter key, or a free local model through [Ollama](https://ollama.com) | Usually cents a day, or free |
| Store discovery and map | A Google Maps Platform key (Places API (New), Geocoding, Maps JavaScript) | Google's free monthly usage covers light use |
| Sending email | Gmail through your own Google OAuth client (setup steps are in Settings), or a Mailgun or Resend key | Free to low |

## Developing

Requires [Node.js](https://nodejs.org) 22 or newer. These commands work the same in PowerShell, macOS Terminal and Linux shells.

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # unit tests (vitest)
npm run typecheck
npm run build      # builds a standalone Node server into .output/
npm start          # runs the built server
```

No `.env` is needed. On first start Highgrow creates its database, a demo workspace and 12 sample leads in your data folder (macOS `~/Library/Application Support/Highgrow`, Windows `%APPDATA%\Highgrow`, Linux `~/.local/share/highgrow`). To keep development data inside the project, set `HIGHGROW_DATA_DIR=.data` (PowerShell: `$env:HIGHGROW_DATA_DIR=".data"`). See `.env.example` for the optional settings.

## Project layout

- `src/routes/`: pages (TanStack Start file-based routing)
- `src/lib/`: business logic and server functions (`*.functions.ts`)
- `src/server/`: server-only code (AI calls, email transports, send guard)
- `src/components/app/`: app components; `src/components/ui/`: shadcn/ui kit
- `src/server/db/`: the embedded database (PGlite), query translation and file storage
- `supabase/migrations/`: the database schema, applied in order on startup
- `docs/PLAN.md`: the roadmap · `AGENTS.md`: product rules to keep while porting

## Contributing

Issues and pull requests are welcome. Please run `npm test` and `npm run typecheck` before opening a PR.

## A note on use

Highgrow is a business tool for licensed cannabis businesses and their suppliers. You're responsible for following your state's marketing rules and anti-spam law (CAN-SPAM in the US) when you send outreach.

## License

[MIT](LICENSE)
