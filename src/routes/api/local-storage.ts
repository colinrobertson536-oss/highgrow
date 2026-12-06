import { createFileRoute } from "@tanstack/react-router";

const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  txt: "text/plain; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

// Attachment files on disk: GET serves one, POST uploads, DELETE removes.
export const Route = createFileRoute("/api/local-storage")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { resolveStoragePath } = await import("@/server/db/storage.server");
        const fs = await import("node:fs/promises");
        const url = new URL(request.url);
        try {
          const full = resolveStoragePath(
            url.searchParams.get("bucket") ?? "",
            url.searchParams.get("path") ?? "",
          );
          const body = await fs.readFile(full);
          const ext = full.split(".").pop()?.toLowerCase() ?? "";
          const type = TYPES[ext] ?? "application/octet-stream";
          return new Response(body, {
            headers: {
              "content-type": type,
              "x-content-type-options": "nosniff",
              // SVGs and unknown types download instead of rendering in the app's origin.
              "content-disposition":
                type.startsWith("image/svg") || type === "application/octet-stream"
                  ? "attachment"
                  : "inline",
              // Deleted attachments must disappear right away.
              "cache-control": "no-store",
            },
          });
        } catch {
          return new Response("Not found", { status: 404 });
        }
      },
      POST: async ({ request }) => {
        const { isLocalAppRequest, forbidden } = await import("@/server/db/local-request.server");
        if (!isLocalAppRequest(request)) return forbidden();
        const { fsStorage } = await import("@/server/db/storage.server");
        const form = await request.formData();
        const file = form.get("file");
        if (!(file instanceof Blob)) return new Response("Missing file", { status: 400 });
        try {
          await fsStorage.upload(
            String(form.get("bucket") ?? ""),
            String(form.get("path") ?? ""),
            file,
          );
          return Response.json({ ok: true });
        } catch (e) {
          return new Response(e instanceof Error ? e.message : "Upload failed", { status: 400 });
        }
      },
      DELETE: async ({ request }) => {
        const { isLocalAppRequest, forbidden } = await import("@/server/db/local-request.server");
        if (!isLocalAppRequest(request)) return forbidden();
        const { fsStorage } = await import("@/server/db/storage.server");
        const body = (await request.json().catch(() => ({}))) as {
          bucket?: string;
          paths?: string[];
        };
        try {
          await fsStorage.remove(
            String(body.bucket ?? ""),
            Array.isArray(body.paths) ? body.paths.map(String) : [],
          );
          return Response.json({ ok: true });
        } catch (e) {
          return new Response(e instanceof Error ? e.message : "Delete failed", { status: 400 });
        }
      },
    },
  },
});
