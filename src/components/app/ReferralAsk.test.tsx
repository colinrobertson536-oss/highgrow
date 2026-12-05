// @vitest-environment jsdom
import { browserKey } from "@/lib/browser-drafts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
const mocks = vi.hoisted(() => ({ draft: vi.fn(), send: vi.fn() }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: "user" } }) }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/field-ai.functions", () => ({ draftReferralAsk: mocks.draft }));
vi.mock("@/lib/mailgun.functions", () => ({ sendColdEmail: mocks.send }));
vi.mock("sonner", () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() } }));
import { ReferralAsk } from "./ReferralAsk";

const a = {
  id: "a",
  org_id: "org",
  business_name: "Shop A",
  status: "customer",
  email: "buyer@shop.com",
  city: null,
};
const b = { ...a, id: "b", business_name: "Shop B", email: "other@shop.com" };
const draft = { subject: "Thanks", body: "An introduction request" };
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.draft.mockResolvedValue(draft);
  mocks.send.mockResolvedValue({ ok: true });
});
afterEach(cleanup);

describe("separate referral drafts", () => {
  it("keeps late results with their original lead when switching customers", async () => {
    let resolveA: (value: typeof draft) => void = () => undefined;
    let resolveB: (value: typeof draft) => void = () => undefined;
    mocks.draft
      .mockReturnValueOnce(
        new Promise<typeof draft>((resolve) => {
          resolveA = resolve;
        }),
      )
      .mockReturnValueOnce(
        new Promise<typeof draft>((resolve) => {
          resolveB = resolve;
        }),
      );
    render(<ReferralAsk leads={[a, b]} orgId="org" />);
    fireEvent.click(screen.getAllByRole("button", { name: "Ask for intros" })[0]);
    fireEvent.click(screen.getAllByRole("button", { name: "Ask for intros" })[1]);
    await act(async () => {
      resolveA({ subject: "For A", body: "Only A" });
    });
    expect(screen.queryByRole("textbox", { name: "Referral message for Shop B" })).toBeNull();
    await act(async () => {
      resolveB({ subject: "For B", body: "Only B" });
    });
    expect(
      (
        (await screen.findByRole("textbox", {
          name: "Referral message for Shop B",
        })) as HTMLTextAreaElement
      ).value,
    ).toBe("Only B");
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("reopens edited drafts without another AI request and sends only on explicit click", async () => {
    render(<ReferralAsk leads={[a]} orgId="org" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask for intros" }));
    const message = await screen.findByRole("textbox", { name: "Referral message for Shop A" });
    fireEvent.change(message, { target: { value: "My edited request" } });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Review referral" }));
    expect(
      (screen.getByRole("textbox", { name: "Referral message for Shop A" }) as HTMLTextAreaElement)
        .value,
    ).toBe("My edited request");
    expect(mocks.draft).toHaveBeenCalledOnce();
    expect(mocks.draft.mock.calls[0][0].data).toMatchObject({
      org_id: "org",
      lead_id: "a",
      regenerate: false,
    });
    expect(mocks.send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledOnce());
    expect(mocks.send.mock.calls[0][0].data).toMatchObject({
      lead_id: "a",
      to: a.email,
      body: "My edited request",
    });
  });
  it("preserves edits during regeneration and marks regeneration explicit", async () => {
    render(<ReferralAsk leads={[a]} orgId="org" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask for intros" }));
    await screen.findByRole("textbox", { name: "Referral message for Shop A" });
    let resolve: (value: typeof draft) => void = () => undefined;
    mocks.draft.mockReturnValueOnce(
      new Promise<typeof draft>((done) => {
        resolve = done;
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Referral message for Shop A" }), {
      target: { value: "Keep my edit" },
    });
    await act(async () => {
      resolve({ subject: "New", body: "Do not apply" });
    });
    expect(
      (screen.getByRole("textbox", { name: "Referral message for Shop A" }) as HTMLTextAreaElement)
        .value,
    ).toBe("Keep my edit");
    expect(mocks.draft.mock.calls[1][0].data.regenerate).toBe(true);
  });
  it("ignores a request completed after Close without reopening or replacing a draft", async () => {
    let resolve: (value: typeof draft) => void = () => undefined;
    mocks.draft.mockReturnValueOnce(
      new Promise<typeof draft>((done) => {
        resolve = done;
      }),
    );
    render(<ReferralAsk leads={[a]} orgId="org" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask for intros" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await act(async () => {
      resolve(draft);
    });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("button", { name: "Ask for intros" })).toBeTruthy();
  });
  it("does not show customers from another workspace", () => {
    render(<ReferralAsk leads={[a, { ...b, org_id: "other" }]} orgId="org" />);
    expect(screen.getByText("Shop A")).toBeTruthy();
    expect(screen.queryByText("Shop B")).toBeNull();
  });
});
