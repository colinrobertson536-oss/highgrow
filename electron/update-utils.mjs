// Pure helpers for the updater (no Electron imports, so tests can load them).

/** -1, 0 or 1 comparing "1.2.3" style versions (a leading "v" is ignored). */
export function compareVersions(a, b) {
  const parse = (v) =>
    String(v)
      .replace(/^v/i, "")
      .split("-")[0]
      .split(".")
      .map((n) => parseInt(n, 10) || 0);
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

/** The download for this computer, from a release's assets. */
export function pickAsset(assets, platform = process.platform, arch = process.arch) {
  if (platform === "win32") {
    return assets.find((a) => /setup.*\.exe$/i.test(a.name)) ?? null;
  }
  if (platform === "darwin") {
    return assets.find((a) => a.name.endsWith(`-mac-${arch}.zip`)) ?? null;
  }
  return null;
}

/** Only assets published for this exact repo with a GitHub SHA-256 digest are auto-installed. */
export function verifiedReleaseAsset(asset, repository) {
  if (!asset || typeof asset.name !== "string" || !/^[A-Za-z0-9._-]+\.(exe|zip)$/i.test(asset.name))
    return null;
  const digest = typeof asset.digest === "string" && /^sha256:([a-f0-9]{64})$/i.exec(asset.digest);
  if (!digest) return null;
  try {
    const url = new URL(asset.browser_download_url);
    if (
      url.origin !== "https://github.com" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return null;
    const prefix = "/" + repository + "/releases/download/";
    if (!url.pathname.startsWith(prefix)) return null;
    const parts = url.pathname.slice(prefix.length).split("/");
    if (parts.length !== 2 || !parts[0] || decodeURIComponent(parts[1]) !== asset.name) return null;
    return digest[1].toLowerCase();
  } catch {
    return null;
  }
}
