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

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * Site-wide guard against other websites and DNS rebinding. The app only
 * listens on this computer, but any web page open in the user's browser can
 * still try to send requests to it. Refuse:
 * - requests whose Host isn't a loopback name (DNS rebinding);
 * - cross-site requests (Origin of another site, or Sec-Fetch-Site: cross-site)
 *   other than plain top-level page navigations.
 */
export function crossSiteRejection(request: Request): Response | null {
  const host = request.headers.get("host") ?? "";
  const hostname = host.replace(/:\d+$/, "").toLowerCase();
  if (!LOOPBACK_HOSTS.has(hostname) && !process.env.HIGHGROW_ALLOW_ANY_HOST) return forbidden();

  const fetchSite = request.headers.get("sec-fetch-site");
  const fetchMode = request.headers.get("sec-fetch-mode");
  const isSafeNavigation =
    (request.method === "GET" || request.method === "HEAD") && fetchMode === "navigate";
  if (fetchSite === "cross-site" && !isSafeNavigation) return forbidden();

  const origin = request.headers.get("origin");
  if (origin && origin !== "null" && request.method !== "GET" && request.method !== "HEAD") {
    try {
      if (new URL(origin).host !== host) return forbidden();
    } catch {
      return forbidden();
    }
  }
  return null;
}
