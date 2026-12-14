// Updates from GitHub Releases, without a signing certificate.
//
// The app asks GitHub for the latest release shortly after launch, every six
// hours, and from Help → Check for Updates. If it's newer, the user picks
// "Update now" or "Later". Then:
//   Windows: download Highgrow-Setup-<version>.exe and run it silently; the
//            installer replaces the app and starts it again.
//   Mac:     download the .zip for this Mac's chip, unpack it, and after the
//            app quits, swap the new Highgrow.app in place of the old one and
//            open it. If the app can't be replaced where it is (e.g. it's
//            running from the disk image), open the release page instead.
// Data lives in the user's data folder, so updating never touches it.
import { app, dialog, shell, BrowserWindow } from "electron";
import { spawn, execFile } from "node:child_process";
import fs from "node:fs";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { compareVersions, pickAsset, verifiedReleaseAsset } from "./update-utils.mjs";

const REPO = "colinrobertson536-oss/highgrow";
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

let busy = false;
let dismissedVersion = null;

/** Running version; HIGHGROW_FAKE_VERSION pretends to be older, for testing. */
function currentVersion() {
  return process.env.HIGHGROW_FAKE_VERSION || app.getVersion();
}

async function latestRelease() {
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "Highgrow-Updater" },
  });
  if (res.status === 404) return null; // no releases yet
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  return res.json();
}

function window() {
  return BrowserWindow.getAllWindows()[0] ?? null;
}

async function download(asset, dest) {
  const expected = verifiedReleaseAsset(asset, REPO);
  if (!expected) throw new Error("This update has no trusted SHA-256 checksum.");
  const hash = createHash("sha256");
  const res = await fetch(asset.browser_download_url, {
    headers: { "User-Agent": "Highgrow-Updater" },
  });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
  const total = asset.size || Number(res.headers.get("content-length")) || 0;
  let got = 0;
  const win = window();
  const body = Readable.fromWeb(res.body);
  body.on("data", (chunk) => {
    got += chunk.length;
    hash.update(chunk);
    if (total && win && !win.isDestroyed()) win.setProgressBar(got / total);
  });
  try {
    await pipeline(body, fs.createWriteStream(dest));
  } finally {
    if (win && !win.isDestroyed()) win.setProgressBar(-1);
  }
  if (asset.size && fs.statSync(dest).size !== asset.size) {
    throw new Error("The download was incomplete. Try again later.");
  }
  if (hash.digest("hex") !== expected) throw new Error("The update checksum did not match.");
}

/** The .app bundle this copy runs from, or null if it can't be replaced. */
function replaceableMacBundle() {
  const bundle = path.resolve(app.getPath("exe"), "..", "..", "..");
  if (!bundle.endsWith(".app")) return null;
  if (bundle.startsWith("/Volumes/") || bundle.includes("/AppTranslocation/")) return null;
  try {
    fs.accessSync(path.dirname(bundle), fs.constants.W_OK);
    fs.accessSync(bundle, fs.constants.W_OK);
  } catch {
    return null;
  }
  return bundle;
}

async function installMac(asset) {
  const bundle = replaceableMacBundle();
  if (!bundle) {
    await dialog.showMessageBox({
      type: "info",
      message: "Highgrow can't update itself from here",
      detail:
        "Move Highgrow into your Applications folder so it can update itself. For now, the download page will open so you can install the new version by hand.",
    });
    await shell.openExternal("https://github.com/" + REPO + "/releases");
    return;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "highgrow-update-"));
  const zip = path.join(dir, asset.name);
  await download(asset, zip);
  const unpacked = path.join(dir, "new");
  await promisify(execFile)("/usr/bin/ditto", ["-x", "-k", zip, unpacked]);
  const fresh = fs.readdirSync(unpacked).find((n) => n.endsWith(".app"));
  if (!fresh) throw new Error("The update didn't contain the app.");
  const script = path.join(dir, "swap.sh");
  // Runs after Highgrow quits: swap the bundles, put the old one back if
  // anything fails, then open whichever is in place.
  fs.writeFileSync(
    script,
    `#!/bin/sh
OLD="$1"; NEW="$2"; PID="$3"
while kill -0 "$PID" 2>/dev/null; do sleep 0.5; done
rm -rf "$OLD.old"
if mv "$OLD" "$OLD.old"; then
  if mv "$NEW" "$OLD"; then
    rm -rf "$OLD.old"
    xattr -dr com.apple.quarantine "$OLD" 2>/dev/null
  else
    mv "$OLD.old" "$OLD"
  fi
fi
open "$OLD"
`,
    { mode: 0o755 },
  );
  spawn("/bin/sh", [script, bundle, path.join(unpacked, fresh), String(process.pid)], {
    detached: true,
    stdio: "ignore",
  }).unref();
  app.quit();
}

async function installWindows(asset) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "highgrow-update-"));
  const exe = path.join(dir, asset.name);
  await download(asset, exe);
  // /S: silent; --updated and --force-run: start Highgrow again when done.
  spawn(exe, ["/S", "--updated", "--force-run"], { detached: true, stdio: "ignore" }).unref();
  app.quit();
}

/**
 * Look for a newer release. `manual` (from the Help menu) also says when
 * there's nothing new or the check failed.
 */
export async function checkForUpdates({ manual = false } = {}) {
  if (busy) return;
  busy = true;
  try {
    const release = await latestRelease();
    const latest = release?.tag_name;
    if (!release || !latest || compareVersions(latest, currentVersion()) <= 0) {
      if (manual) {
        await dialog.showMessageBox({
          type: "info",
          message: "Highgrow is up to date",
          detail: `You have version ${currentVersion()}.`,
        });
      }
      return;
    }
    if (!manual && dismissedVersion === latest) return;
    const candidate = pickAsset(release.assets ?? []);
    const asset = candidate && verifiedReleaseAsset(candidate, REPO) ? candidate : null;
    const { response } = await dialog.showMessageBox({
      type: "info",
      buttons: asset ? ["Update now", "Later"] : ["Open download page", "Later"],
      defaultId: 0,
      cancelId: 1,
      message: `Highgrow ${latest.replace(/^v/, "")} is available`,
      detail: `You have version ${currentVersion()}. ${
        asset
          ? "Highgrow will download the update, restart, and keep all your data."
          : "Download the new version for your computer from GitHub."
      }`,
    });
    if (response !== 0) {
      dismissedVersion = latest;
      return;
    }
    if (!asset) {
      await shell.openExternal("https://github.com/" + REPO + "/releases");
      return;
    }
    if (process.platform === "win32") await installWindows(asset);
    else if (process.platform === "darwin") await installMac(asset);
    else await shell.openExternal("https://github.com/" + REPO + "/releases");
  } catch (e) {
    if (manual) {
      dialog.showErrorBox("Couldn't check for updates", e instanceof Error ? e.message : String(e));
    } else {
      console.warn("[updater]", e);
    }
  } finally {
    busy = false;
  }
}

/** Remove downloads left by earlier updates (the app is already replaced). */
function cleanOldDownloads() {
  try {
    for (const name of fs.readdirSync(os.tmpdir())) {
      if (name.startsWith("highgrow-update-")) {
        fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true });
      }
    }
  } catch {
    /* nothing to clean, or not allowed: harmless */
  }
}

/** Check soon after launch and every few hours, in the packaged app only. */
export function startUpdateChecks() {
  if (!app.isPackaged && !process.env.HIGHGROW_UPDATE_TEST) return;
  cleanOldDownloads();
  setTimeout(() => void checkForUpdates(), 15_000);
  setInterval(() => void checkForUpdates(), CHECK_EVERY_MS).unref();
}
