# Highgrow

**A free, open-source CRM for the cannabis industry that runs on your own computer.**

Highgrow helps brands, distributors and sales reps find dispensaries, track leads, plan store visits, and write and send outreach, with help from AI if you want it. Your retailer lists and contacts stay on your machine. You connect your own API keys, so there's no subscription.

![Highgrow dashboard](docs/screenshots/dashboard.png)

## Install

Download the latest version from the [Releases page](https://github.com/colinrobertson536-oss/highgrow/releases/latest).

**Mac**

1. Download the `.dmg` for your Mac: `mac-arm64` for Apple Silicon (M1 and later), `mac-x64` for older Intel Macs. To check, open → About This Mac and look at "Chip".
2. Open the `.dmg` and drag Highgrow into Applications.
3. Open Highgrow. The first time, macOS says it can't check the app, because Highgrow isn't signed with a paid Apple certificate. Click **Done**, open **System Settings → Privacy & Security**, scroll down and click **Open Anyway** next to Highgrow. You only do this once.

**Windows**

1. Download `Highgrow-Setup-<version>.exe`.
2. Run it. If Windows shows "Windows protected your PC", click **More info → Run anyway** (the installer isn't signed yet).
3. Pick where to install it. You'll get a Start menu and desktop shortcut.

**Updates:** Highgrow checks for new versions on its own (and from **Help → Check for Updates**). Click **Update now** and it downloads the new version, restarts and keeps your data. On a Mac this works once Highgrow is in your Applications folder.

Your data stays in your user folder (Mac `~/Library/Application Support/Highgrow`, Windows `%APPDATA%\Highgrow`), so updating or reinstalling keeps it. **Help → Open Data Folder** shows where it is.

**First steps:** open **Settings**, add your keys under Connections (see the table below), connect a Gmail inbox, and set a home base address so distance features work even when location is off.

## Screenshots

|                                                                                                              |                                                                                                         |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| ![Leads](docs/screenshots/leads.png) **Leads:** every store, sortable by distance from you                   | ![Discover](docs/screenshots/discover.png) **Discover:** search Google for dispensaries and smoke shops |
| ![Pipeline](docs/screenshots/pipeline.png) **Pipeline:** drag stores between stages                          | ![Map](docs/screenshots/map.png) **Map:** all your leads, plus day routes for store visits              |
| ![Outreach](docs/screenshots/outreach.png) **Outreach:** AI drafts, sent through your Gmail with send limits | ![Events](docs/screenshots/events.png) **Events:** cannabis trade shows and expos                       |

## Features

- **Discover:** find dispensaries and smoke shops by area using Google Places, then save them as leads.
- **Leads and pipeline:** a drag-and-drop pipeline, contacts, notes, attachments, tags and duplicate cleanup.
- **Outreach:** AI-drafted cold emails and follow-ups with safety rails: at least 5 minutes between sends, daily and weekly caps, a suppression list, unsubscribe links, and approval of the exact draft before a bulk send.
- **Reply inbox:** see who answered and draft replies.
- **Map and day routes:** see every lead on a map and plan a day of store visits from where you are.
- **Events:** a calendar of cannabis trade shows and conferences.
- **Tasks and dashboard:** follow-ups due, replies waiting, nearest uncontacted stores and your weekly momentum.
- **Social:** industry leaders and creators worth reaching out to.

## What you'll need

| For                                | You bring                                                                                                        | Rough cost                                   |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| AI drafting                        | A Google Gemini, OpenAI, Anthropic or OpenRouter key, or a free local model through [Ollama](https://ollama.com) | Usually cents a day, or free                 |
| Store discovery, map and home base | A Google Maps Platform key (Places API (New), Geocoding, Maps JavaScript)                                        | Google's free monthly usage covers light use |
| Sending email                      | Gmail through your own Google OAuth client (setup steps are in Settings), or a Mailgun or Resend key             | Free to low                                  |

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
