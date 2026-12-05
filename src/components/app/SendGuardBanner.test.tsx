// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { SendGuardBanner } from "./SendGuardBanner";
import type { SendHealth } from "@/lib/send-health";
afterEach(cleanup);
const guard = {
  blocked: false,
  reason: null,
  resume_at: null,
  resume_in_ms: 0,
  sent_24h: 3,
  sent_7d: 12,
  daily_cap: 20,
  weekly_cap: 100,
  remaining_today: 17,
  remaining_week: 88,
  allowance: 17,
  next_send_in_ms: 0,
  min_gap_ms: 300000,
};
const health: SendHealth = {
  provider: "ok",
  capacity: "ok",
  healthy: true,
  canSend: true,
  providerLabel: "Mailgun connected",
};
it("separates provider verification from available capacity", () => {
  render(<SendGuardBanner guard={guard} />);
  expect(screen.getByText("Provider status unverified")).toBeTruthy();
  expect(screen.getByText("Sending unavailable")).toBeTruthy();
  expect(screen.queryByText("Ready for paced outreach")).toBeNull();
  expect(screen.getByText("3 / 20 sent")).toBeTruthy();
});
it("shows ready only after both health checks pass", () => {
  const ui = render(<SendGuardBanner guard={guard} health={health} />);
  expect(screen.getByText("Ready for paced outreach")).toBeTruthy();
  ui.rerender(
    <SendGuardBanner
      guard={{ ...guard, next_send_in_ms: 60000 }}
      health={{ ...health, healthy: false, capacity: "pacing" }}
    />,
  );
  expect(screen.getByText("Waiting between sends")).toBeTruthy();
  expect(screen.queryByText("Ready for paced outreach")).toBeNull();
});
it("does not promise a safe restart when the restriction has no reset time", () => {
  render(
    <SendGuardBanner
      guard={{ ...guard, blocked: true, reason: "Review required" }}
      health={{
        ...health,
        healthy: false,
        canSend: false,
        provider: "unauthorized",
        providerLabel: "Mailgun rejected the credentials",
      }}
    />,
  );
  expect(screen.getByText("Sending paused")).toBeTruthy();
  expect(screen.getByText(/A reset time is not available/)).toBeTruthy();
  expect(screen.queryByText(/Safe to email again/)).toBeNull();
});
