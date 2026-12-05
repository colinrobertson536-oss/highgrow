// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DiscoveryEvidence } from "./DiscoveryEvidence";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("shows the source and original retrieval time without claiming buyer verification", () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-10T12:00:00.000Z"));
  render(
    <DiscoveryEvidence
      place={{
        maps_uri: "https://maps.google.com/?cid=1",
        retrieved_at: "2026-11-10T12:00:00.000Z",
      }}
    />,
  );
  expect(screen.getByRole("link", { name: "Google Maps listing" }).getAttribute("href")).toBe(
    "https://maps.google.com/?cid=1",
  );
  expect(screen.getByText("2026-11-10 12:00 UTC").getAttribute("datetime")).toBe(
    "2026-11-10T12:00:00.000Z",
  );
  expect(screen.getByText(/do not verify buying authority or stocking interest/)).toBeTruthy();
});
it("does not invent a retrieval date or render an unsafe link for legacy results", () => {
  render(<DiscoveryEvidence place={{ maps_uri: "javascript:alert(1)" }} />);
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.getByText(/Retrieval date unknown/)).toBeTruthy();
});
it("makes old results actionable without changing their retrieval date", () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-12T12:00:00.000Z"));
  render(<DiscoveryEvidence place={{ retrieved_at: "2026-11-10T12:00:00.000Z" }} />);
  expect(screen.getByText(/Older result/).textContent).toContain(
    "Search again for current details",
  );
  expect(screen.getByText("2026-11-10 12:00 UTC")).toBeTruthy();
});
it("opening the listing with pointer or keyboard does not select the containing card", () => {
  const select = vi.fn();
  render(
    <div onClick={select} onKeyDown={select}>
      <DiscoveryEvidence place={{ maps_uri: "https://maps.google.com/?cid=1" }} />
    </div>,
  );
  const link = screen.getByRole("link");
  fireEvent.click(link);
  fireEvent.keyDown(link, { key: "Enter" });
  fireEvent.keyDown(link, { key: " " });
  expect(select).not.toHaveBeenCalled();
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toContain("noopener");
});
