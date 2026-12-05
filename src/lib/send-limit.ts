import { useSyncExternalStore } from "react";

// How many cold emails may go out in a single batch.
// 0 = sending paused entirely (safest while a domain cools off).
const KEY = "jap.send-batch-limit";
const DEFAULT_LIMIT = 10;

export const SEND_LIMIT_OPTIONS = [0, 5, 10, 25, 50] as const;

function read(): number {
  if (typeof window === "undefined") return DEFAULT_LIMIT;
  try {
    const raw = window.localStorage.getItem(KEY);
    const n = raw === null ? NaN : Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : DEFAULT_LIMIT;
  } catch {
    return DEFAULT_LIMIT;
  }
}

let current: number = read();
const listeners = new Set<() => void>();

export function setSendLimit(n: number) {
  current = n;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(KEY, String(n));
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

export function useSendLimit() {
  const limit = useSyncExternalStore(
    subscribe,
    () => current,
    () => DEFAULT_LIMIT,
  );
  return { limit, setLimit: setSendLimit };
}
