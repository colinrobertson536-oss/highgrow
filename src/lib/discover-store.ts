import type { DiscoveredPlace } from "@/lib/discovery.functions";
import type { BusinessType } from "@/lib/crm-constants";

// Plain module-level snapshot so Discover results & filters survive navigating
// away and back within the session (no re-search needed).

export type DiscoverSnapshot = {
  keywords: string[];
  location: string;
  minRating: string;
  openNow: boolean;
  requireWebsite: boolean;
  requirePhone: boolean;
  cannabisOnly: boolean;
  saveAs: BusinessType | "auto";
  results: DiscoveredPlace[];
  selected: string[];
  searched: boolean;
};

let snapshot: DiscoverSnapshot = {
  keywords: ["Cannabis dispensary"],
  location: "",
  minRating: "0",
  openNow: false,
  requireWebsite: false,
  requirePhone: false,
  cannabisOnly: true,
  saveAs: "auto",
  results: [],
  selected: [],
  searched: false,
};

export function getDiscoverSnapshot(): DiscoverSnapshot {
  return snapshot;
}

export function setDiscoverSnapshot(patch: Partial<DiscoverSnapshot>) {
  snapshot = { ...snapshot, ...patch };
}
