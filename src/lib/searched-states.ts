// Tracks which US state codes the user has already searched on the Discover
// page. Persists in localStorage so suggestions can skip states you've
// already prospected.
import { useEffect, useState } from "react";

const KEY = "jap:searched-states:v1";
const EVT = "jap:searched-states:changed";

function read(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function write(codes: string[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(codes));
    window.dispatchEvent(new Event(EVT));
  } catch {
    /* storage unavailable — ignore */
  }
}

export function getSearchedStates(): Set<string> {
  return new Set(read().map((c) => c.toUpperCase()));
}

export function addSearchedState(code: string | null | undefined) {
  if (!code) return;
  const up = code.toUpperCase();
  const cur = read().map((c) => c.toUpperCase());
  if (cur.includes(up)) return;
  write([...cur, up]);
}

export function useSearchedStates(): Set<string> {
  const [state, setState] = useState<Set<string>>(() => getSearchedStates());
  useEffect(() => {
    const on = () => setState(getSearchedStates());
    window.addEventListener(EVT, on);
    window.addEventListener("storage", on);
    return () => {
      window.removeEventListener(EVT, on);
      window.removeEventListener("storage", on);
    };
  }, []);
  return state;
}
