# V2 prelaunch review

Dashboard → Your next five separates retailers with source evidence, records that still need verification, and creators. A listing is not buyer interest or permission to contact someone. A lead counts after the operator saves a name, buying organization, action, confirmation date, and evidence on its lead page. Use the same buying organization name across branches. The old "hot" banner now describes recent conversations, not qualified leads. Demo records remain in Leads for reference, but are excluded from operational dashboard and outreach views.

## Audit fixes in this change

- Workspace restore rejects missing, invalid, or unrelated lead sections before replacing records. An empty snapshot cannot replace a workspace with real leads. The backup UI labels its exclusions.
- Lead CSV imports check all pages of the target workspace and stop if duplicate checks fail.
- Direct Gmail and batch outreach reject demo/missing leads; direct Gmail now checks suppressions and fails closed on history errors. The desktop worker blocks concurrent outbound attempts in the same workspace.
- Reply sync excludes demo leads, avoids progressing cursors before classification and writes, and does not log a successful unsubscribe if it could not save one.
- Auto-install verifies the GitHub release asset SHA-256 and repository URL. Without verifiable metadata it offers the GitHub releases page instead of auto-install.

## What is not proven

This is not a claim that the app is bug-free. Unit tests and the disposable browser workflow do not constitute an end-to-end Gmail/Mailgun/Resend delivery test, a real provider outage, or a signed Windows/macOS update exercise. Priority follow-ups: test provider responses and partial logging against fakes; use a durable send reservation if the server ever runs in multiple processes; design a restore workflow with true backup coverage for attachment files; and add a draft review queue with an explicit approved send limit. Never use a live recipient or live CRM backups as test fixtures.
