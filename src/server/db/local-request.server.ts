import { LOCAL_API_HEADER } from "@/integrations/local-db/local-user";

/**
 * Only the app's own pages may call the local API routes: they must send the
 * custom header (forces a CORS preflight for other sites, which is never granted)
 * and, when the browser sends an Origin, it must match this server.
 */
export function isLocalAppRequest(request: Request): boolean {
  if (request.headers.get(LOCAL_API_HEADER) !== "1") return false;
  const origin = request.headers.get("origin");
  if (origin) {
    const host = request.headers.get("host");
    try {
      if (!host || new URL(origin).host !== host) return false;
    } catch {
      return false;
    }
  }
  return true;
}

export function forbidden() {
  return new Response("Forbidden", { status: 403 });
}
