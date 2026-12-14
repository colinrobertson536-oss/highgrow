import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs from the Electron shell, no type declarations
import { compareVersions, pickAsset, verifiedReleaseAsset } from "../../electron/update-utils.mjs";

describe("updater helpers", () => {
  it("compares versions, ignoring a leading v", () => {
    expect(compareVersions("v0.1.1", "0.1.0")).toBe(1);
    expect(compareVersions("0.1.0", "v0.1.0")).toBe(0);
    expect(compareVersions("0.9.0", "0.10.0")).toBe(-1);
    expect(compareVersions("1.0", "1.0.0")).toBe(0);
  });

  it("picks the installer for this computer", () => {
    const assets = [
      { name: "Highgrow-0.2.0-mac-arm64.zip" },
      { name: "Highgrow-0.2.0-mac-x64.zip" },
      { name: "Highgrow-0.2.0-mac-arm64.dmg" },
      { name: "Highgrow-Setup-0.2.0.exe" },
    ];
    expect(pickAsset(assets, "darwin", "arm64")?.name).toBe("Highgrow-0.2.0-mac-arm64.zip");
    expect(pickAsset(assets, "darwin", "x64")?.name).toBe("Highgrow-0.2.0-mac-x64.zip");
    expect(pickAsset(assets, "win32", "x64")?.name).toBe("Highgrow-Setup-0.2.0.exe");
    expect(pickAsset(assets, "linux", "x64")).toBeNull();
  });
});

it("accepts auto-updates only from the pinned GitHub repository with a digest", () => {
  const repo = "example/highgrow";
  const asset = {
    name: "Highgrow-Setup-1.0.0.exe",
    browser_download_url:
      "https://github.com/example/highgrow/releases/download/v1.0.0/Highgrow-Setup-1.0.0.exe",
    digest: "sha256:" + "A".repeat(64),
  };
  expect(verifiedReleaseAsset(asset, repo)).toBe("a".repeat(64));
  expect(verifiedReleaseAsset({ ...asset, digest: null }, repo)).toBeNull();
  expect(
    verifiedReleaseAsset(
      {
        ...asset,
        browser_download_url: asset.browser_download_url.replace("/example/", "/other/"),
      },
      repo,
    ),
  ).toBeNull();
  expect(
    verifiedReleaseAsset(
      {
        ...asset,
        browser_download_url: asset.browser_download_url.replace("github.com", "downloads.example"),
      },
      repo,
    ),
  ).toBeNull();
});
