import { useSyncExternalStore } from "react";

// Persists which connected Gmail inbox outgoing email is sent from, so the
// choice sticks across pages and reloads. Stores the connector env key id
// (e.g. "GOOGLE_MAIL_API_KEY" or "GOOGLE_MAIL_API_KEY_2").

const STORAGE_KEY = "greenreach.sendFrom";

function load(): string | null {
  if (typeof localStorage === "undefined") return null;
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

let current: string | null = load();
const listeners = new Set<() => void>();

export function setSendFrom(id: string | null) {
  current = id;
  if (typeof localStorage !== "undefined") {
    try {
      if (id) localStorage.setItem(STORAGE_KEY, id);
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useSendFrom(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => current,
  );
}
