// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  draft: vi.fn(),
  save: vi.fn(),
  queryError: false,
  reload: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: "user" } }) }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: {},
    isLoading: false,
    isError: mocks.queryError,
    refetch: mocks.reload,
  }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("@/lib/field-ai.functions", () => ({ draftReplyAnswer: mocks.draft }));
vi.mock("@/lib/mailgun.functions", () => ({ sendColdEmail: mocks.send }));
vi.mock("@/lib/crm.functions", () => ({ archiveLead: vi.fn() }));
vi.mock("@/lib/reply-inbox.functions", () => ({
  getReplyInboxStates: vi.fn(),
  setReplyInboxState: mocks.save,
}));
vi.mock("@/lib/gmail.functions", () => ({ getLatestReply: vi.fn(async () => null) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
import { ReplyInbox } from "./ReplyInbox";

const base = { org_id: "org", status: "replied", city: null, state: null };
const a = { ...base, id: "a", business_name: "Shop A", email: "buyer@shop.com" };
const b = { ...base, id: "b", business_name: "Shop B", email: "other@shop.com" };
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.queryError = false;
  mocks.send.mockResolvedValue({ ok: true });
  mocks.draft.mockResolvedValue({ subject: "Re: product", body: "Reviewed reply" });
  vi.stubGlobal("confirm", () => true);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
async function draftSelected() {
  fireEvent.click(screen.getByRole("checkbox", { name: "Select all" }));
  fireEvent.click(screen.getByRole("button", { name: /Draft replies/ }));
  await screen.findByRole("button", { name: /Send drafted \(/ });
}
describe("reply batch protection", () => {
  it.each(["draft", "source"])(
    "preserves changes to the %s while an AI answer is pending",
    async (field) => {
      render(<ReplyInbox leads={[a]} orgId="org" onOpen={vi.fn()} />);
      await draftSelected();
      fireEvent.click(screen.getByRole("button", { name: "Answer" }));
      await screen.findByRole("textbox", { name: "Reply message for Shop A" });
      let resolve: (value: { subject: string; body: string }) => void = () => undefined;
      mocks.draft.mockReturnValueOnce(
        new Promise<{ subject: string; body: string }>((done) => {
          resolve = done;
        }),
      );
      fireEvent.click(screen.getByRole("button", { name: "Redraft" }));
      await waitFor(() => expect(mocks.draft).toHaveBeenCalledTimes(2));
      const target =
        field === "draft"
          ? screen.getByRole("textbox", { name: "Reply message for Shop A" })
          : screen.getByPlaceholderText("Paste what they wrote (optional)");
      fireEvent.change(target, { target: { value: "My ongoing edit" } });
      await act(async () => {
        resolve({ subject: "Do not replace", body: "Generated text" });
      });
      expect(
        (screen.getByRole("textbox", { name: "Reply message for Shop A" }) as HTMLTextAreaElement)
          .value,
      ).toBe(field === "draft" ? "My ongoing edit" : "Reviewed reply");
      expect(mocks.draft.mock.calls[1][0].data).toMatchObject({
        org_id: "org",
        lead_id: "a",
        regenerate: true,
      });
      expect(mocks.send).not.toHaveBeenCalled();
    },
  );

  it.each(["401 Unauthorized", "429 rate limit", "Sending checks unavailable"])(
    "stops on %s and retains unsent selections",
    async (message) => {
      mocks.send.mockRejectedValue(new Error(message));
      render(<ReplyInbox leads={[a, b]} orgId="org" onOpen={vi.fn()} />);
      await draftSelected();
      fireEvent.click(screen.getByRole("button", { name: "Send drafted (2)" }));
      await screen.findByRole("button", { name: "Send drafted (2)" });
      expect(mocks.send).toHaveBeenCalledTimes(1);
      expect(mocks.save).not.toHaveBeenCalled();
      expect(
        screen.getAllByRole("checkbox").filter((el) => el.getAttribute("aria-checked") === "true"),
      ).toHaveLength(3);
    },
  );
  it("deselects only successfully sent replies when a later send fails", async () => {
    mocks.send.mockResolvedValueOnce({ ok: true }).mockRejectedValue(new Error("401 Unauthorized"));
    render(<ReplyInbox leads={[a, b]} orgId="org" onOpen={vi.fn()} />);
    await draftSelected();
    fireEvent.click(screen.getByRole("button", { name: "Send drafted (2)" }));
    await screen.findByRole("button", { name: "Send drafted (1)" });
    expect(mocks.send).toHaveBeenCalledTimes(2);
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith({
      data: { lead_id: "a", action: "reply_handled" },
    });
    expect(
      screen.getAllByRole("checkbox").filter((el) => el.getAttribute("aria-checked") === "true"),
    ).toHaveLength(1);
    expect(a.status).toBe("replied");
  });
  it("deduplicates draft work by inbox and excludes other workspaces", async () => {
    render(
      <ReplyInbox
        leads={[
          a,
          { ...b, email: "BUYER@shop.com" },
          { ...a, id: "foreign", org_id: "other", business_name: "Other workspace" },
        ]}
        orgId="org"
        onOpen={vi.fn()}
      />,
    );
    expect(screen.queryByText("Other workspace")).toBeNull();
    await draftSelected();
    await waitFor(() => expect(mocks.draft).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("button", { name: "Send drafted (1)" })).toBeTruthy();
  });
  it("shows a retry state instead of treating unreadable reply markers as unanswered", () => {
    mocks.queryError = true;
    render(<ReplyInbox leads={[a]} orgId="org" onOpen={vi.fn()} />);
    expect(screen.getByRole("alert").textContent).toContain("Sending is paused");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(mocks.reload).toHaveBeenCalledOnce();
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
