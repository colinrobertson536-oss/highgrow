// @vitest-environment jsdom
import { browserKey } from "@/lib/browser-drafts";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EditDialog } from "./EditDialog";
import type { LeadRow, Override } from "@/lib/outreach-shared";

const mocks = vi.hoisted(() => ({ draft: vi.fn(), rewrite: vi.fn(), persist: vi.fn() }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: "user" } }) }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/creator-outreach.functions", () => ({ draftCreatorOutreach: mocks.draft }));
vi.mock("@/lib/ai-assist.functions", () => ({ rewriteEmail: mocks.rewrite }));
vi.mock("@/lib/outreach-shared", () => ({ saveOverride: mocks.persist }));
vi.mock("sonner", () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() } }));

const original = { subject: "My saved subject", body: "My original custom email" };
const generated = { subject: "New subject", body: "New preview", cached: false };
const lead = { id: "test-lead", org_id: "test-org", business_name: "Test creator" } as LeadRow;

function open(initial: Override = original, hasCustomDraft = true) {
  const save = vi.fn();
  const close = vi.fn();
  const ui = render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}
    >
      <EditDialog
        lead={lead}
        initial={initial}
        hasCustomDraft={hasCustomDraft}
        onSave={save}
        onClose={close}
      />
    </QueryClientProvider>,
  );
  return { ...ui, save, close };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.draft.mockResolvedValue(generated);
  mocks.rewrite.mockResolvedValue(generated);
});
afterEach(cleanup);

describe("Save-only email transactions", () => {
  it("Cancel after generation preserves the original custom draft and personal note", async () => {
    localStorage.setItem(
      browserKey("greenreach.personal.test-lead", { userId: "user", orgId: "test-org" }),
      JSON.stringify("Original note"),
    );
    const ui = open();
    fireEvent.change(screen.getAllByRole("textbox")[2], { target: { value: "Unsaved note" } });
    fireEvent.click(screen.getByRole("button", { name: "Write personal pitch" }));
    await waitFor(() =>
      expect(screen.getAllByRole("textbox")[0].getAttribute("value")).toBe(generated.subject),
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(ui.close).toHaveBeenCalledOnce();
    expect(ui.save).not.toHaveBeenCalled();
    expect(mocks.persist).not.toHaveBeenCalled();
    expect(
      JSON.parse(
        localStorage.getItem(
          browserKey("greenreach.personal.test-lead", { userId: "user", orgId: "test-org" }),
        )!,
      ),
    ).toBe("Original note");
    ui.unmount();
    open();
    expect((screen.getAllByRole("textbox")[0] as HTMLInputElement).value).toBe(original.subject);
    expect((screen.getAllByRole("textbox")[1] as HTMLTextAreaElement).value).toBe(original.body);
  });

  it("explicit Save commits only the latest generated draft and note once", async () => {
    const ui = open();
    fireEvent.change(screen.getAllByRole("textbox")[2], { target: { value: "Saved note" } });
    fireEvent.click(screen.getByRole("button", { name: "Write personal pitch" }));
    await waitFor(() =>
      expect((screen.getAllByRole("textbox")[0] as HTMLInputElement).value).toBe(generated.subject),
    );
    fireEvent.change(screen.getAllByRole("textbox")[1], { target: { value: "My final edit" } });
    expect(ui.save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(ui.save).toHaveBeenCalledExactlyOnceWith(lead.id, {
      subject: generated.subject,
      body: "My final edit",
    });
    expect(
      JSON.parse(
        localStorage.getItem(
          browserKey("greenreach.personal.test-lead", { userId: "user", orgId: "test-org" }),
        )!,
      ),
    ).toBe("Saved note");
  });

  it("a rewritten draft is discarded on Escape", async () => {
    const ui = open();
    fireEvent.click(screen.getByRole("button", { name: "warmer" }));
    await waitFor(() =>
      expect((screen.getAllByRole("textbox")[1] as HTMLTextAreaElement).value).toBe(generated.body),
    );
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(ui.close).toHaveBeenCalledOnce();
    expect(ui.save).not.toHaveBeenCalled();
    expect(mocks.persist).not.toHaveBeenCalled();
  });

  it("Save commits a rewrite, but generating it alone never persists", async () => {
    const ui = open();
    fireEvent.click(screen.getByRole("button", { name: "concise" }));
    await waitFor(() =>
      expect((screen.getAllByRole("textbox")[1] as HTMLTextAreaElement).value).toBe(generated.body),
    );
    expect(ui.save).not.toHaveBeenCalled();
    expect(mocks.persist).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(ui.save).toHaveBeenCalledExactlyOnceWith(lead.id, {
      subject: generated.subject,
      body: generated.body,
    });
  });

  it("the close button discards manual edits without overwriting the original", () => {
    const ui = open();
    fireEvent.change(screen.getAllByRole("textbox")[0], { target: { value: "Unsaved" } });
    fireEvent.click(screen.getByRole("button", { name: /^Close$/ }));
    expect(ui.close).toHaveBeenCalledOnce();
    expect(ui.save).not.toHaveBeenCalled();
    expect(mocks.persist).not.toHaveBeenCalled();
    ui.unmount();
    open();
    expect((screen.getAllByRole("textbox")[0] as HTMLInputElement).value).toBe(original.subject);
  });

  it("ignores a pitch completing after close, including after reopening", async () => {
    let resolve: (value: typeof generated) => void = () => undefined;
    mocks.draft.mockReturnValue(
      new Promise<typeof generated>((r) => {
        resolve = r;
      }),
    );
    const ui = open();
    fireEvent.click(screen.getByRole("button", { name: "Write personal pitch" }));
    await waitFor(() => expect(mocks.draft).toHaveBeenCalledOnce());
    expect((screen.getByRole("button", { name: "Save draft" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    ui.unmount();
    open();
    await act(async () => {
      resolve(generated);
    });
    expect((screen.getAllByRole("textbox")[0] as HTMLInputElement).value).toBe(original.subject);
    expect(ui.save).not.toHaveBeenCalled();
    expect(mocks.persist).not.toHaveBeenCalled();
  });

  it.each(["rewrite", "pitch"])(
    "keeps text edited while a %s request is pending",
    async (feature) => {
      let resolve: (value: typeof generated) => void = () => undefined;
      const pending = new Promise<typeof generated>((done) => {
        resolve = done;
      });
      const request = feature === "rewrite" ? mocks.rewrite : mocks.draft;
      request.mockReturnValue(pending);
      const ui = open();
      fireEvent.click(
        screen.getByRole("button", {
          name: feature === "rewrite" ? "concise" : "Write personal pitch",
        }),
      );
      await waitFor(() => expect(request).toHaveBeenCalledOnce());
      fireEvent.change(screen.getByRole("textbox", { name: "Email message" }), {
        target: { value: "My edits during generation" },
      });
      await act(async () => {
        resolve(generated);
        await new Promise((done) => setTimeout(done, 0));
      });
      expect(
        (screen.getByRole("textbox", { name: "Email message" }) as HTMLTextAreaElement).value,
      ).toBe("My edits during generation");
      expect(ui.save).not.toHaveBeenCalled();
      await waitFor(() =>
        expect(
          (screen.getByRole("button", { name: "Save draft" }) as HTMLButtonElement).disabled,
        ).toBe(false),
      );
      fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
      expect(ui.save).toHaveBeenCalledWith(lead.id, {
        subject: original.subject,
        body: "My edits during generation",
      });
    },
  );

  it("passes workspace and lead context for rewrite reuse and usage tracking", async () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "concise" }));
    await waitFor(() => expect(mocks.rewrite).toHaveBeenCalledOnce());
    expect(mocks.rewrite.mock.calls[0][0].data).toMatchObject({
      org_id: lead.org_id,
      lead_id: lead.id,
      subject: original.subject,
      body: original.body,
      tone: "concise",
    });
  });

  it("cached pitches cannot replace a pre-existing custom draft; explicit regenerate can", async () => {
    mocks.draft.mockResolvedValueOnce({ ...generated, cached: true });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Write personal pitch" }));
    await screen.findByRole("button", { name: "Regenerate pitch" });
    expect((screen.getAllByRole("textbox")[0] as HTMLInputElement).value).toBe(original.subject);
    fireEvent.click(screen.getByRole("button", { name: "Regenerate pitch" }));
    await waitFor(() =>
      expect((screen.getAllByRole("textbox")[0] as HTMLInputElement).value).toBe(generated.subject),
    );
    expect(mocks.draft.mock.calls[1][0].data.regenerate).toBe(true);
    expect(mocks.persist).not.toHaveBeenCalled();
  });
});
