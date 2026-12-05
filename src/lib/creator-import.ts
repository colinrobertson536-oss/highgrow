// Client-safe importers that recover creator relationships from a TikTok data
// export (JSON or ZIP) or a generic CSV. TikTok's public API does not expose
// followers/following/likes of other accounts, so importing your own data
// export is the most complete way to rebuild your creator network.
import JSZip from "jszip";
import { parseCSV } from "@/lib/csv";

export type FollowStatus = "mutual" | "following" | "follower" | "none";

export type ImportedCreator = {
  name: string;
  tiktok_handle?: string | null;
  tiktok_url?: string | null;
  instagram?: string | null;
  youtube?: string | null;
  twitter?: string | null;
  discord?: string | null;
  website?: string | null;
  email?: string | null;
  follower_count?: number;
  follow_status?: FollowStatus;
  source?: string;
};

function handleToUrl(handle: string): string {
  const h = handle.replace(/^@/, "");
  return `https://www.tiktok.com/@${h}`;
}

function mergeStatus(a: FollowStatus, b: FollowStatus): FollowStatus {
  if (a === b) return a;
  if ((a === "following" && b === "follower") || (a === "follower" && b === "following"))
    return "mutual";
  if (a === "mutual" || b === "mutual") return "mutual";
  return a === "none" ? b : a;
}

// Deep-scan a parsed TikTok export for arrays of {UserName} entries and infer
// the follow relationship from the surrounding key name.
export function parseTikTokExport(data: unknown): ImportedCreator[] {
  const map = new Map<string, ImportedCreator>();

  const statusFromKey = (key: string): FollowStatus => {
    const k = key.toLowerCase();
    if (k.includes("follow") && !k.includes("fan")) return "following";
    if (k.includes("fan") || k.includes("follower")) return "follower";
    return "none";
  };

  const add = (username: string, status: FollowStatus) => {
    const handle = String(username).trim().replace(/^@/, "");
    if (!handle) return;
    const key = handle.toLowerCase();
    const existing = map.get(key);
    if (existing) {
      existing.follow_status = mergeStatus(existing.follow_status ?? "none", status);
      return;
    }
    map.set(key, {
      name: `@${handle}`,
      tiktok_handle: `@${handle}`,
      tiktok_url: handleToUrl(handle),
      follow_status: status,
      source: "tiktok_export",
    });
  };

  const walk = (node: unknown, parentKey: string) => {
    if (Array.isArray(node)) {
      // Array of follower/following entries with a UserName field.
      let matched = false;
      for (const item of node) {
        if (item && typeof item === "object") {
          const rec = item as Record<string, unknown>;
          const uname = rec.UserName ?? rec.Username ?? rec.username ?? rec.user_name;
          if (uname != null && uname !== "") {
            add(String(uname), statusFromKey(parentKey));
            matched = true;
          }
        }
      }
      if (!matched) {
        for (const item of node) walk(item, parentKey);
      }
      return;
    }
    if (node && typeof node === "object") {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        walk(v, k);
      }
    }
  };

  walk(data, "");
  return Array.from(map.values());
}

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

// Flexible CSV mapping: accepts common header names for each field.
export function parseCreatorCsv(text: string): ImportedCreator[] {
  const rows = parseCSV(text);
  const pick = (r: Record<string, string>, keys: string[]) => {
    for (const k of keys) {
      if (r[k] && r[k].trim()) return r[k].trim();
    }
    return "";
  };
  const out: ImportedCreator[] = [];
  for (const r of rows) {
    const tiktok = pick(r, ["tiktok", "tiktok_url", "tiktok_handle", "handle"]);
    const name =
      pick(r, ["name", "creator", "display_name", "full_name", "username"]) ||
      (tiktok ? tiktok.replace(/^https?:\/\/[^/]+\//, "").replace(/^@?/, "@") : "");
    if (!name && !tiktok) continue;
    const tiktokHandle = tiktok.startsWith("http")
      ? (tiktok.match(/@([a-z0-9._-]+)/i)?.[0] ?? null)
      : tiktok
        ? tiktok.startsWith("@")
          ? tiktok
          : `@${tiktok}`
        : null;
    const tiktokUrl = tiktok.startsWith("http")
      ? tiktok
      : tiktokHandle
        ? handleToUrl(tiktokHandle)
        : null;
    const emailRaw = pick(r, ["email", "e-mail", "mail"]);
    out.push({
      name: name || tiktokHandle || "Creator",
      tiktok_handle: tiktokHandle,
      tiktok_url: tiktokUrl,
      instagram: pick(r, ["instagram", "ig"]) || null,
      youtube: pick(r, ["youtube", "yt"]) || null,
      twitter: pick(r, ["twitter", "x"]) || null,
      discord: pick(r, ["discord"]) || null,
      website: pick(r, ["website", "site", "url"]) || null,
      email: emailRaw && EMAIL_RE.test(emailRaw) ? emailRaw : null,
      follower_count: Number(pick(r, ["followers", "follower_count"])) || 0,
      follow_status: "none",
      source: "csv",
    });
  }
  return out;
}

// Dispatch on file type. TikTok exports come as .zip (contains user_data*.json)
// or a single .json; generic creator lists come as .csv.
export async function parseImportFile(file: File): Promise<ImportedCreator[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv")) {
    return parseCreatorCsv(await file.text());
  }
  if (name.endsWith(".json")) {
    return parseTikTokExport(JSON.parse(await file.text()));
  }
  if (name.endsWith(".zip")) {
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const jsonFiles = Object.values(zip.files).filter(
      (f) => !f.dir && f.name.toLowerCase().endsWith(".json"),
    );
    // Prefer the main user_data file when present.
    jsonFiles.sort((a, b) => {
      const au = a.name.toLowerCase().includes("user_data") ? 0 : 1;
      const bu = b.name.toLowerCase().includes("user_data") ? 0 : 1;
      return au - bu;
    });
    const merged = new Map<string, ImportedCreator>();
    for (const f of jsonFiles) {
      try {
        const parsed = parseTikTokExport(JSON.parse(await f.async("string")));
        for (const c of parsed) {
          const key = (c.tiktok_handle ?? c.name).toLowerCase();
          const prev = merged.get(key);
          if (prev) {
            prev.follow_status = mergeStatus(
              prev.follow_status ?? "none",
              c.follow_status ?? "none",
            );
          } else {
            merged.set(key, c);
          }
        }
      } catch {
        // skip unparseable json files
      }
    }
    return Array.from(merged.values());
  }
  throw new Error("Unsupported file. Upload a .zip or .json TikTok export, or a .csv list.");
}
