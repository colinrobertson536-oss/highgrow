import { describe, expect, it } from "vitest";
import {
  buildAffiliateNote,
  checkProfileLink,
  chooseProfile,
  meetsFollowerFloor,
  profileCheckTarget,
} from "@/lib/affiliate";

const reply = (status: number) => async () => ({ status });

describe("profileCheckTarget", () => {
  it("checks YouTube and X profiles directly and TikTok through oEmbed", () => {
    expect(profileCheckTarget("https://youtube.com/@some")?.url).toBe("https://youtube.com/@some");
    expect(profileCheckTarget("https://x.com/some")?.url).toBe("https://x.com/some");
    expect(profileCheckTarget("https://www.tiktok.com/@some")?.url).toBe(
      "https://www.tiktok.com/oembed?url=https%3A%2F%2Fwww.tiktok.com%2F%40some",
    );
  });

  it("can't check Instagram, other sites, non-profile pages or look-alike hosts", () => {
    for (const url of [
      "https://instagram.com/some",
      "https://example.com/@some",
      "https://youtube.com/",
      "https://x.com/search?q=some",
      "https://youtube.com.evil.test/@some",
      "http://user:pw@youtube.com/@some",
      "not a url",
    ])
      expect(profileCheckTarget(url), url).toBeNull();
  });
});

describe("checkProfileLink", () => {
  it("reports found, missing and unknown from what the site answers", async () => {
    const yt = "https://youtube.com/@some";
    expect(await checkProfileLink(yt, reply(200))).toBe("found");
    expect(await checkProfileLink(yt, reply(404))).toBe("missing");
    expect(await checkProfileLink(yt, reply(429))).toBe("unknown");
    expect(await checkProfileLink("https://tiktok.com/@some", reply(400))).toBe("missing");
  });

  it("is unknown, without a request, for sites it can't check or when offline", async () => {
    let calls = 0;
    const offline = async () => {
      calls++;
      throw new Error("offline");
    };
    expect(await checkProfileLink("https://instagram.com/some", offline)).toBe("unknown");
    expect(calls).toBe(0);
    expect(await checkProfileLink("https://x.com/some", offline)).toBe("unknown");
  });
});

describe("chooseProfile", () => {
  const ig = "https://instagram.com/a";
  const yt = "https://youtube.com/@a";

  it("prefers a link confirmed to exist", () => {
    expect(
      chooseProfile([
        { url: ig, check: "unknown" },
        { url: yt, check: "found" },
      ]),
    ).toEqual({ url: yt, check: "found" });
  });

  it("falls back to an unchecked link, never a missing one", () => {
    expect(
      chooseProfile([
        { url: yt, check: "missing" },
        { url: ig, check: "unknown" },
      ]),
    ).toEqual({ url: ig, check: "unknown" });
    expect(chooseProfile([{ url: yt, check: "missing" }])).toBeNull();
  });
});

describe("meetsFollowerFloor", () => {
  it("drops only known counts under the floor", () => {
    expect(meetsFollowerFloor(999, 1000)).toBe(false);
    expect(meetsFollowerFloor(1000, 1000)).toBe(true);
    expect(meetsFollowerFloor(null, 1000)).toBe(true);
  });
});

describe("buildAffiliateNote", () => {
  it("states the sender's terms and asks for disclosure", () => {
    const note = buildAffiliateNote({ commissionRate: 15, discountCode: " SAM10 " });
    expect(note).toContain("15% commission");
    expect(note).toContain("SAM10");
    expect(note).toMatch(/disclose/i);
  });

  it("offers no code when none is set", () => {
    expect(buildAffiliateNote({ commissionRate: 12.5, discountCode: null })).not.toMatch(/code/i);
  });

  it("refuses to draft an offer without a commission rate", () => {
    expect(() => buildAffiliateNote({ commissionRate: null, discountCode: "X" })).toThrow(
      /commission/i,
    );
  });
});
