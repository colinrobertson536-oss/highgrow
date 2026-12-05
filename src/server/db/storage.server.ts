/**
 * Local file storage for attachments (replaces Supabase Storage). SERVER-ONLY.
 * Files live in <data dir>/files/<bucket>/<path>.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { StorageDriver } from "@/integrations/local-db/client";
import { dataDir } from "./pglite.server";

const SAFE_SEGMENT = /^[A-Za-z0-9._\- ()]+$/;

/** Resolve a bucket/path pair to a file inside the storage folder, or throw. */
export function resolveStoragePath(bucket: string, objectPath: string): string {
  if (!SAFE_SEGMENT.test(bucket) || bucket.startsWith(".")) throw new Error("Invalid bucket");
  const segments = objectPath.split("/").filter(Boolean);
  if (!segments.length) throw new Error("Invalid path");
  for (const seg of segments) {
    if (seg === "." || seg === ".." || !SAFE_SEGMENT.test(seg)) throw new Error("Invalid path");
  }
  const root = path.join(dataDir(), "files", bucket);
  const full = path.join(root, ...segments);
  if (!full.startsWith(root + path.sep)) throw new Error("Invalid path");
  return full;
}

async function toBuffer(file: Blob | ArrayBuffer | Uint8Array): Promise<Uint8Array> {
  if (file instanceof Uint8Array) return file;
  if (file instanceof ArrayBuffer) return new Uint8Array(file);
  return new Uint8Array(await file.arrayBuffer());
}

export const fsStorage: StorageDriver = {
  async upload(bucket, objectPath, file) {
    const full = resolveStoragePath(bucket, objectPath);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, await toBuffer(file), { flag: "wx" });
  },
  async remove(bucket, paths) {
    for (const p of paths) {
      await fs.unlink(resolveStoragePath(bucket, p)).catch((e: NodeJS.ErrnoException) => {
        if (e.code !== "ENOENT") throw e;
      });
    }
  },
};
