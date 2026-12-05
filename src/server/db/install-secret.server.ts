/**
 * A random secret created once per install and kept in the data folder. SERVER-ONLY.
 * Used to encrypt stored API keys and sign unsubscribe links, so the desktop app
 * needs no .env. APP_USER_CONNECTION_KEY_SECRET still overrides it when set.
 */
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { dataDir } from "./pglite.server";

let cached: string | undefined;

export function installSecret(): string {
  if (process.env.APP_USER_CONNECTION_KEY_SECRET) return process.env.APP_USER_CONNECTION_KEY_SECRET;
  if (cached) return cached;
  const file = path.join(dataDir(), "install-secret");
  try {
    cached = fs.readFileSync(file, "utf8").trim();
    if (cached) return cached;
  } catch {
    /* first run */
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const secret = randomBytes(32).toString("base64");
  try {
    // "wx" fails if another process created it first; then read theirs.
    fs.writeFileSync(file, secret, { flag: "wx", mode: 0o600 });
    cached = secret;
  } catch {
    cached = fs.readFileSync(file, "utf8").trim();
  }
  return cached;
}
