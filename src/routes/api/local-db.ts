import { createFileRoute } from "@tanstack/react-router";

// Runs a database query from the app's own pages on the embedded database.
export const Route = createFileRoute("/api/local-db")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { isLocalAppRequest, forbidden } = await import("@/server/db/local-request.server");
        if (!isLocalAppRequest(request)) return forbidden();
        const { executeQuery } = await import("@/server/db/execute.server");
        let spec: unknown;
        try {
          spec = await request.json();
        } catch {
          return Response.json(
            {
              data: null,
              error: { message: "Invalid JSON", code: "PGRST100", details: null, hint: null },
              count: null,
              status: 400,
              statusText: "Bad Request",
            },
            { status: 400 },
          );
        }
        const result = await executeQuery(spec as Parameters<typeof executeQuery>[0]);
        return Response.json(result);
      },
    },
  },
});
