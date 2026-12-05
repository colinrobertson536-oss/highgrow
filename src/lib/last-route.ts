// Remembers the last authenticated page so unlocking returns you there
// instead of always dumping you on the dashboard.
const KEY = "greenreach.lastRoute";

export function rememberRoute(path: string) {
  if (typeof localStorage === "undefined") return;
  if (!path.startsWith("/") || path.startsWith("/auth") || path === "/") return;
  try {
    localStorage.setItem(KEY, path);
  } catch {
    /* ignore */
  }
}

export function lastRoute(): string {
  if (typeof localStorage === "undefined") return "/dashboard";
  try {
    return localStorage.getItem(KEY) || "/dashboard";
  } catch {
    return "/dashboard";
  }
}
