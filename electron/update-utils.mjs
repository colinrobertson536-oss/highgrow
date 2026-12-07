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
