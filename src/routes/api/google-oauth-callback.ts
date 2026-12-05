import { createFileRoute } from "@tanstack/react-router";

const page = (title: string, body: string) =>
  new Response(
    `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;background:#0b1210;color:#e5f2ec;display:grid;place-items:center;height:100vh;margin:0}
main{max-width:440px;padding:32px;border:1px solid #1f3a30;border-radius:16px;background:#0f1a16}h1{font-size:20px;margin:0 0 8px}p{color:#9fb8ad;line-height:1.5}</style>
</head><body><main><h1>${title}</h1><p>${body}</p></main></body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// Google redirects here (in the user's normal browser) after Gmail sign-in.
export const Route = createFileRoute("/api/google-oauth-callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { completeSignIn } = await import("@/server/gmail-oauth.server");
        try {
          const email = await completeSignIn(new URL(request.url));
          return page(
            "Gmail connected",
            `${esc(email)} is now connected to Highgrow. You can close this tab and go back to the app.`,
          );
        } catch (e) {
          return page(
            "Gmail wasn't connected",
            `${esc(e instanceof Error ? e.message : "Something went wrong.")} You can close this tab.`,
          );
        }
      },
    },
  },
});
