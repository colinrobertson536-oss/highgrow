# Agent notes: product invariants

These rules came from the hosted (Lovable) version. They describe behavior to keep while porting. Anything about organizations, workspaces or RLS turns into single-user behavior in the desktop version (see docs/PLAN.md, Phase 1).

Reply inbox answered/ignored markers live as organization-scoped activity log events, not lead stages or browser storage, so a check never removes a real reply and state follows the signed-in user across devices.

Dashboard stage tabs read the existing leads query; automatic outreach tasks are bounded per user and route tasks are created only after an explicit save in the map planner, so browsing does not imply a scheduled visit.

Dashboard next stops reuses the Tasks query and shared location/event data through a read-only component; scheduling remains explicit to avoid creating visits by browsing.

## Core invariants & improvement guidance
- Cold outreach sends through Mailgun/Resend when a key and active identity exist, otherwise through the chosen Gmail inbox (owner decision 2026-12-06); the send guard (5-min gap, daily/weekly caps) applies to both. Send health keeps provider/auth state separate from caps/pacing (`src/lib/send-health.ts`) and is "healthy" only when both are known-good; unknown or unauthorized provider blocks sending.
- Keep bulk-send safety: 5-minute spacing, provider 429/401/403 hard-stops the batch, unsent selections stay selected.
- Outreach audience filter (Retailers default / Creators / All) is view-only: it never changes lead stages, and selected or in-flight rows stay visible.
- Stocking fit (`src/lib/stocking-fit.ts`) ranks from on-file evidence with visible reasons; workflow stages/tags (interested, meeting, sample sent, negotiating) are only "interest recorded"; "confirmed" needs explicit buyer evidence (customer or a confirmation tag). Ratings, distance and contactability never imply willingness.
- Creator discovery keeps its follower floor (`MIN_CREATOR_FOLLOWERS`); do not lower it.
- New AI calls go through `src/server/ai-call.server.ts` so usage lands in org-scoped `activity_logs` (`ai_usage`). Missing provider token counts stay null. Draft reuse keys include org, user, lead, inputs, style, model and prompt version; bump the prompt version when a prompt changes; explicit regenerate bypasses reuse; cache hits are logged with `cache_hit: true` and no tokens; user-edited drafts always win over cached ones.
- Don't switch AI models or add paid services as a cost fix without the user's request; reduce cost via reuse and smaller prompts.
- Token discipline for agents: search before reading, read narrow ranges, don't re-read files already in context.
- Creator pitch boundaries live in a versioned, testable prompt builder; explicit sender/company/product facts override defaults so offers and relationships are never invented.
- Outreach edit dialogs hold generated and rewritten emails locally until explicit Save; close/cancel and late async results never persist an override or mutate a lead.

- Shared-inbox grouping (`src/lib/shared-inbox.ts`) is organization-scoped and uses only trimmed, case-insensitive exact addresses. Never infer aliases, common buyers or buying interest. Keep every lead/draft; selection and final batches choose one lead per inbox, including restored selections. Keep server suppression/dedupe and sending guards intact.

- Retailer focus (`src/lib/retailer-focus.ts`) is a read-only, organization-scoped shortlist capped at 10 unique inboxes. Recorded interest and due follow-ups precede fresh product-fit prospects; future follow-ups, creators, closed/bounced records and explicit opt-out tags stay out. Opening cards never sends, drafts, schedules or changes stages; keep this ranking deterministic with no AI calls.

- Sending checks fail closed on database errors: suppression, history, identities, cap/cooldown and provider status reads must succeed before sending. Auth, rate/cap limits and unverifiable checks stop the batch; keep pacing errors parseable by the shared wait helper.
- Bulk follow-ups never generate drafts while sending. Require approval tied to exact subject/body, recheck after pacing waits, preserve edits and unsent selections, scope to the active org, skip future follow-up dates and use one inbox per batch. Priority scores are heuristics, never reply probabilities.
- Follow-up/rewrite fact rules are versioned in src/lib/outreach-prompts.ts. Do not invent commercial offers or contact history. Rewrite calls use shared AI usage/reuse; exact days-since-contact belong in cache keys. AI completions must preserve edits made while a request is pending.
- Pipeline includes every current stage. Legacy waiting/interested/sample_sent values map for display only; never change records on render. Keep native stage menus and error/retry states alongside drag-and-drop.
- Reply batches stop on hard failures, preserve failed/unsent selections, deduplicate inboxes, and pause sending if answered/ignored markers cannot be read. Keep reply markers in activity events, never mutate stages to mark answered.

- Reply answers, referral asks and visit briefs use versioned field prompts and shared AI usage/reuse. Validate lead/workspace access before the AI request; include exact source facts in cache keys and preserve the existing model.
- Referral drafts stay separate per lead. Reopening reuses edited text; explicit regeneration may refresh it, but late requests, closed panels, workspace switches and ongoing edits must not replace a different/current draft. Reply edits and changed buyer-message text also invalidate pending output.
- Visit briefs label missing inventory and contacts unknown. Store category/rating is never evidence of products, buying authority or willingness; referral copy asks permission before using a customer's name.
- Sending counts deduplicate only matching Mailgun or Gmail provider message ids across events and marked activity. Keep unmarked legacy rows conservative, count activity-only sends, reject invalid timestamps, and preserve caps/pacing. Sent evidence is not delivery evidence.

- The shared AI wrapper verifies scoped lead/workspace access with the authenticated RLS client before cache reads or provider calls. Reject deleted/missing leads, mismatched organizations and unreadable access; resolve omitted organization from the accessible lead. Regeneration never skips access checks. Legacy requests with neither id remain uncached and unattributed.

- Browser drafts, personal notes, follow-up skips, referral dismissals, outreach selections and pacing timestamps use versioned user + org keys (`src/lib/browser-drafts.ts`). Never silently claim legacy global data: recovery requires ownership confirmation, copies only currently accessible org leads, preserves newer scoped edits and leaves sources intact. Never migrate send approvals or batch authorization. Reload restores selections/pacing but sending requires a click. Scope changes/unmount stop remaining sends and drafting; completed drafts persist and late responses must not overwrite another session or edits.

- Outreach UI keeps next actions, buyer-interest evidence and product-fit heuristics distinct. Navigation and lead-review controls have visible keyboard focus and at least 44px touch height. Sending status separates provider verification from capacity and never promises safe sending from a countdown alone.

- Email enrichment records `lead_email_observed` source URL, observation time and extraction method only after a successful scoped, version-checked lead update. Scans never overwrite intervening edits. Email scan timestamps do not verify delivery, buying authority or interest. Source history must match the saved email; missing, unreadable, invalid/future dates and mismatched contacts stay unknown. A named contact is not a verified decision-maker; do not retrofit evidence onto legacy records.

- Discovery requires a verified accessible workspace before provider requests/imports. Duplicate checks match Google place ids within that workspace only, retain existing archived-record handling and same-request deduplication, and reject failed or absent query results before inserting. Never treat a failed duplicate read as an empty result.

- Discovery result cards use server-supplied retrieval timestamps and validated HTTPS Google Maps listing links. Never assign retrieval dates to legacy results or present cached opening-hours status as current. Listing details do not establish buying authority or stocking interest. Result evidence is session-level until a separate verified import-provenance path is implemented.

- V2 review is read-only, up to five per lane, with separate creator and verification lanes. Qualification requires a manually confirmed buyer/creator, shared buying name, agreed action, date, and evidence. Do not count legacy v2-agreed tags, demo records, open rates, workflow stages or reminders as proof. Do not mutate lead stages, send mail, or create tasks from V2 review.
