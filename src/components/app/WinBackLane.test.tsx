// @vitest-environment jsdom
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { browserKey } from "@/lib/browser-drafts";
import { readOverrides, saveOverride } from "@/lib/outreach-shared";
const account = vi.hoisted(() => ({ id: "user" }));
const mocks = vi.hoisted(() => ({ draft: vi.fn() }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: account }) }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/followup-draft.functions", () => ({ draftFollowUp: mocks.draft }));
vi.mock("sonner", () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() } }));
import { WinBackLane } from "./WinBackLane";
const scope = { userId: "user", orgId: "org" };
const lead = {
  id: "a",
  org_id: "org",
  business_name: "My store",
  status: "contacted",
  owner_name: null,
  buyer_name: null,
  city: null,
  state: null,
  email: "buyer@example.com",
  last_contact_at: "2020-01-01T00:00:00Z",
};
const draft = { subject: "Generated", body: "Generated body" };
beforeEach(() => {
  account.id = "user";
  localStorage.clear();
  vi.clearAllMocks();
});
afterEach(cleanup);
it("excludes other organizations from win-back waves", () => {
  render(
    <WinBackLane
      leads={[lead, { ...lead, id: "b", business_name: "Foreign", org_id: "other" }]}
      orgId="org"
      onOpen={() => {}}
    />,
  );
  expect(screen.queryByText("Foreign")).toBeNull();
  expect(screen.getByRole("button", { name: "Draft win-back wave (1)" })).toBeTruthy();
});
it("discards a late wave response after switching accounts", async () => {
  let finish!: (value: typeof draft) => void;
  mocks.draft.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const ui = render(<WinBackLane leads={[lead]} orgId="org" onOpen={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "Draft win-back wave (1)" }));
  account.id = "other";
  ui.rerender(<WinBackLane leads={[lead]} orgId="org" onOpen={() => {}} />);
  await act(async () => finish(draft));
  expect(readOverrides(scope)).toEqual({});
  expect(readOverrides({ ...scope, userId: "other" })).toEqual({});
  expect(localStorage.getItem(browserKey("greenreach.winback.drafts", scope))).toBeNull();
});
it("preserves an Outreach edit saved while the wave request is pending", async () => {
  let finish!: (value: typeof draft) => void;
  mocks.draft.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  render(<WinBackLane leads={[lead]} orgId="org" onOpen={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "Draft win-back wave (1)" }));
  saveOverride(scope, lead.id, { subject: "My edit", body: "My words" });
  await act(async () => finish(draft));
  expect(readOverrides(scope)[lead.id]).toEqual({ subject: "My edit", body: "My words" });
});
