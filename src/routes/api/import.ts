import { createFileRoute } from "@tanstack/react-router";

// Settings → Import: replace this install's workspace with an export file.
export const Route = createFileRoute("/api/import")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { isLocalAppRequest, forbidden } = await import("@/server/db/local-request.server");
        if (!isLocalAppRequest(request)) return forbidden();
        const { importBundle, parseBundle } = await import("@/server/import/import.server");
        try {
          const bundle = parseBundle(await request.json());
          return Response.json({ ok: true, summary: await importBundle(bundle) });
        } catch (e) {
          const message =
            e instanceof SyntaxError
              ? "That file isn't valid JSON."
              : e instanceof Error
                ? e.message
                : "Import failed.";
          return Response.json({ ok: false, error: message }, { status: 400 });
        }
      },
    },
  },
});
