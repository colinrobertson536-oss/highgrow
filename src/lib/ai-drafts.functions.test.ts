import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = {
      middleware: () => builder,
      inputValidator: () => builder,
      handler: (fn: unknown) => fn,
    };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/server/ai-call.server", () => ({ callAi: mocks.call }));
import { rewriteEmail } from "./ai-assist.functions";
import { draftFollowUp } from "./followup-draft.functions";

const invoke = (fn: unknown, data: Record<string, unknown>) =>
  (fn as (input: unknown) => Promise<unknown>)({ data, context: { supabase: {}, userId: "user" } });
const data = {
  subject: "Hello",
  body: "My message",
  tone: "concise",
  org_id: "org",
  lead_id: "lead",
  business_name: "Shop",
  days_silent: 8,
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.call.mockImplementation(async (_options: unknown, parse: (json: unknown) => unknown) => ({
    output: parse({
      choices: [{ message: { content: '{"subject":"Rewritten","body":"Valid text"}' } }],
      output_text: '{"subject":"Follow up","body":"Valid text"}',
    }),
  }));
});
describe("instrumented draft calls", () => {
  it("routes rewrites through usage tracking and scopes reuse without changing the model", async () => {
    await expect(invoke(rewriteEmail, data)).resolves.toEqual({
      subject: "Rewritten",
      body: "Valid text",
    });
    expect(mocks.call.mock.calls[0][0]).toMatchObject({
      feature: "email_rewrite",
      orgId: "org",
      userId: "user",
      leadId: "lead",
      model: "google/gemini-2.5-flash",
      promptVersion: "rewrite-v2",
      cache: { style: "concise", context: { subject: "Hello", body: "My message" } },
    });
  });
  it("rejects empty AI rewrites instead of replacing the current draft", async () => {
    mocks.call.mockImplementation(async (_options: unknown, parse: (json: unknown) => unknown) => ({
      output: parse({ choices: [{ message: { content: '{"subject":"Hello","body":" "}' } }] }),
    }));
    await expect(invoke(rewriteEmail, data)).rejects.toThrow("Your draft is unchanged");
  });
  it("keys follow-up reuse by exact contact age so cached text cannot claim the wrong day", async () => {
    await invoke(draftFollowUp, data);
    await invoke(draftFollowUp, { ...data, days_silent: 9 });
    expect(mocks.call.mock.calls[0][0]).toMatchObject({
      promptVersion: "followup-v2",
      model: "openai/gpt-6-astra",
      cache: { context: { days_silent: 8 } },
    });
    expect(mocks.call.mock.calls[1][0]).toMatchObject({ cache: { context: { days_silent: 9 } } });
  });
});
