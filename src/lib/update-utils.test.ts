import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs from the Electron shell, no type declarations
import { compareVersions, pickAsset } from "../../electron/update-utils.mjs";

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
