// @vitest-environment jsdom
import { browserKey } from "@/lib/browser-drafts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
const account = vi.hoisted(() => ({ id: "user" }));
const mocks = vi.hoisted(() => ({ draft: vi.fn(), send: vi.fn(), invalidate: vi.fn() }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: account }) }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
}));
vi.mock("@/lib/followup-draft.functions", () => ({ draftFollowUp: mocks.draft }));
vi.mock("@/lib/mailgun.functions", () => ({ sendColdEmail: mocks.send }));
vi.mock("sonner", () => ({
  toast: { info: vi.fn(), success: vi.fn(), error: vi.fn(), message: vi.fn() },
}));
import { FollowUpLane } from "./FollowUpLane";

const base = {
  org_id: "org",
  owner_name: null,
  city: null,
  status: "contacted",
  last_contact_at: new Date(Date.now() - 10 * 86400000).toISOString(),
};
const a = { ...base, id: "a", business_name: "Store A", email: "buyer@shop.com" };
const b = { ...base, id: "b", business_name: "Store B", email: "other@shop.com" };
const saved = { subject: "Saved subject", body: "My saved draft" };
const seed = (ids: string[]) =>
  localStorage.setItem(
    browserKey("greenreach.followup.drafts", { userId: "user", orgId: "org" }),
    JSON.stringify(Object.fromEntries(ids.map((id) => [id, saved]))),
  );
beforeEach(() => {
  account.id = "user";
  localStorage.clear();
  vi.clearAllMocks();
  mocks.send.mockResolvedValue({ ok: true });
  mocks.draft.mockResolvedValue(saved);
});
afterEach(cleanup);

describe("reviewed follow-up workflow", () => {
  it("never generates or sends a missing draft from the bulk send button", () => {
    render(<FollowUpLane leads={[a]} orgId="org" />);
    fireEvent.click(screen.getByRole("button", { name: "Select top 10" }));
    fireEvent.click(screen.getByRole("button", { name: "Send reviewed follow-ups" }));
    expect(mocks.draft).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
    expect(screen.getByRole("checkbox").getAttribute("aria-checked")).toBe("true");
  });

  it("requires approval for saved drafts and invalidates approval after editing", async () => {
    seed(["a"]);
    render(<FollowUpLane leads={[a]} orgId="org" />);
    fireEvent.click(screen.getByRole("button", { name: "Select top 10" }));
    fireEvent.click(screen.getByRole("button", { name: "Send reviewed follow-ups" }));
    expect(mocks.send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Edit nudge" }));
    fireEvent.click(screen.getByRole("button", { name: "Approve for bulk" }));
    fireEvent.change(screen.getAllByRole("textbox")[1], { target: { value: "My updated draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reviewed follow-ups" }));
    expect(mocks.send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Approve for bulk" }));
    fireEvent.click(screen.getByRole("button", { name: "Send reviewed follow-ups" }));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1));
    expect(mocks.send.mock.calls[0][0].data.body).toBe("My updated draft");
    expect(mocks.draft).not.toHaveBeenCalled();
  });

  it("keeps other workspaces and future follow-ups out, and selects one lead per inbox", () => {
    render(
      <FollowUpLane
        leads={[
          a,
          { ...b, email: "BUYER@shop.com" },
          { ...a, id: "foreign", business_name: "Other org", org_id: "other" },
          {
            ...a,
            id: "future",
            business_name: "Future store",
            next_follow_up: "2099-01-01T00:00:00Z",
          },
        ]}
        orgId="org"
      />,
    );
    expect(screen.queryByText("Other org")).toBeNull();
    expect(screen.queryByText("Future store")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Select top 10" }));
    expect(
      screen.getAllByRole("checkbox").filter((el) => el.getAttribute("aria-checked") === "true"),
    ).toHaveLength(1);
    expect(screen.queryByText("Likely")).toBeNull();
  });

  it("stops the batch on auth rejection and preserves unsent selections", async () => {
    seed(["a", "b"]);
    mocks.send.mockRejectedValue(new Error("Mailgun 401 Unauthorized"));
    render(<FollowUpLane leads={[a, b]} orgId="org" />);
    fireEvent.click(screen.getByRole("button", { name: "Select top 10" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Edit nudge" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Approve for bulk" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Edit nudge" })[1]);
    fireEvent.click(screen.getByRole("button", { name: "Approve for bulk" }));
    fireEvent.click(screen.getByRole("button", { name: "Send reviewed follow-ups" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Send reviewed follow-ups" })).toBeTruthy(),
    );
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(
      screen.getAllByRole("checkbox").filter((el) => el.getAttribute("aria-checked") === "true"),
    ).toHaveLength(2);
  });
});

it("does not show a different account's saved draft after switching users", () => {
  seed(["a"]);
  const ui = render(<FollowUpLane leads={[a]} orgId="org" />);
  fireEvent.click(screen.getByRole("button", { name: "Edit nudge" }));
  expect((screen.getAllByRole("textbox")[1] as HTMLTextAreaElement).value).toBe(saved.body);
  account.id = "other";
  ui.rerender(<FollowUpLane leads={[a]} orgId="org" />);
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.getByRole("button", { name: "Draft nudge" })).toBeTruthy();
});
it("stops a pending draft wave on account change without writing into either account", async () => {
  let finish!: (value: typeof saved) => void;
  mocks.draft.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const ui = render(<FollowUpLane leads={[a, b]} orgId="org" />);
  fireEvent.click(screen.getByRole("button", { name: "Draft nudges" }));
  await waitFor(() => expect(mocks.draft).toHaveBeenCalledOnce());
  account.id = "other";
  ui.rerender(<FollowUpLane leads={[a, b]} orgId="org" />);
  await act(async () => finish(saved));
  expect(mocks.draft).toHaveBeenCalledOnce();
  expect(
    localStorage.getItem(
      browserKey("greenreach.followup.drafts", { userId: "user", orgId: "org" }),
    ),
  ).toBeNull();
  expect(
    localStorage.getItem(
      browserKey("greenreach.followup.drafts", { userId: "other", orgId: "org" }),
    ),
  ).toBeNull();
  expect(mocks.send).not.toHaveBeenCalled();
});
