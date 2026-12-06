import { useEffect, useSyncExternalStore } from "react";
import { getSendFrom, saveSendFrom } from "@/lib/connections.functions";

// Which connected Gmail inbox outgoing email is sent from (the inbox's
// address). Saved in the app's database so it survives restarts: the desktop
// app gets a new port, and so a fresh localStorage, every launch.
// localStorage is only a fast first guess while the saved choice loads.

const STORAGE_KEY = "greenreach.sendFrom";

function loadLocal(): string | null {
  if (typeof localStorage === "undefined") return null;
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveLocal(id: string | null) {
  if (typeof localStorage === "undefined") return;
  try {
    if (id) localStorage.setItem(STORAGE_KEY, id);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

let current: string | null = loadLocal();
let hydrated: Promise<void> | null = null;
let changedLocally = false;
const listeners = new Set<() => void>();

function emit(id: string | null) {
  current = id;
  saveLocal(id);
  listeners.forEach((l) => l());
}

/** Load the saved choice from the app once per page load. */
function hydrate() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = getSendFrom()
    .then(({ id }) => {
      // A pick made while this was loading wins.
      if (!changedLocally && id !== current) emit(id);
    })
    .catch(() => {
      hydrated = null; // try again on the next mount
    });
}

export function setSendFrom(id: string | null) {
  changedLocally = true;
  emit(id);
  void saveSendFrom({ data: { id } }).catch(() => {
    /* kept for this session; saved again on the next pick */
  });
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useSendFrom(): string | null {
  useEffect(hydrate, []);
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => current,
  );
}
