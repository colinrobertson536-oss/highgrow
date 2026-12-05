import { createFileRoute } from "@tanstack/react-router";

// Settings → Export: download this workspace as a Highgrow export file.
export const Route = createFileRoute("/api/export")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { isLocalAppRequest, forbidden } = await import("@/server/db/local-request.server");
        if (!isLocalAppRequest(request)) return forbidden();
        const { exportBundle } = await import("@/server/import/import.server");
        const bundle = await exportBundle();
        const day = new Date().toISOString().slice(0, 10);
        return new Response(JSON.stringify(bundle), {
          headers: {
            "content-type": "application/json",
            "content-disposition": `attachment; filename="highgrow-export-${day}.json"`,
            "cache-control": "no-store",
          },
        });
      },
    },
  },
});
