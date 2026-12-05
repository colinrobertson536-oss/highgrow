import { readJSON, writeJSON } from "@/lib/local-store";

export type BrowserScope = { userId: string; orgId: string };
export const BROWSER_DRAFTS_EVENT = "greenreach-browser-drafts";
export function browserKey(key: string, scope: BrowserScope): string {
  return JSON.stringify(["greenreach", 2, scope.userId, scope.orgId, key]);
}
export function readPersonal(scope: BrowserScope, id: string): string | null {
  return readJSON<string | null>(browserKey(`greenreach.personal.${id}`, scope), null);
}
export function writePersonal(scope: BrowserScope, id: string, value: string) {
  writeJSON(browserKey(`greenreach.personal.${id}`, scope), value);
}

const MAPS = [
  "jap.outreach-overrides",
  "greenreach.followup.drafts",
  "greenreach.winback.drafts",
  "greenreach.followup.skipped",
  "greenreach.referral.done",
] as const;
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function valid(key: string, value: unknown): boolean {
  if (key === "greenreach.referral.done") return value === true;
  if (key === "greenreach.followup.skipped") return typeof value === "string";
  const draft = record(value);
  return typeof draft.subject === "string" && typeof draft.body === "string";
}
export function hasLegacyDrafts(ids: string[]): boolean {
  if (
    MAPS.some((key) => {
      const old = record(readJSON<unknown>(key, {}));
      return ids.some((id) => valid(key, old[id]));
    })
  )
    return true;
  try {
    return (
      typeof localStorage !== "undefined" &&
      ids.some((id) => localStorage.getItem(`greenreach.personal.${id}`) !== null)
    );
  } catch {
    return false;
  }
}

/** Explicit recovery only: caller supplies leads already visible in this org.
 * Keep the legacy source intact. Existing scoped edits always win. Never import
 * selections, approvals, send timers or batch-active flags from legacy storage.
 */
export function recoverLegacyDrafts(scope: BrowserScope, ids: string[]) {
  let saved = true;
  for (const key of MAPS) {
    const old = record(readJSON<unknown>(key, {}));
    const target = browserKey(key, scope);
    const current = record(readJSON<unknown>(target, {}));
    const next = { ...current };
    for (const id of ids) {
      if (!Object.hasOwn(current, id) && valid(key, old[id])) next[id] = old[id];
    }
    writeJSON(target, next);
    if (JSON.stringify(readJSON(target, null)) !== JSON.stringify(next)) saved = false;
  }
  for (const id of ids) {
    const target = browserKey(`greenreach.personal.${id}`, scope);
    try {
      const old = localStorage.getItem(`greenreach.personal.${id}`);
      if (old !== null && localStorage.getItem(target) === null) {
        writeJSON(target, old);
        if (readJSON(target, null) !== old) saved = false;
      }
    } catch {
      saved = false;
    }
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(BROWSER_DRAFTS_EVENT));
  return saved;
}
