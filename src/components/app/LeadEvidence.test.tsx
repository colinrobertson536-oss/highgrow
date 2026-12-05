// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
const mocks = vi.hoisted(() => ({ query: vi.fn(), refetch: vi.fn() }));
vi.mock("@tanstack/react-query", () => ({ useQuery: mocks.query }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: "user" } }) }));
vi.mock("@/lib/lead-evidence.functions", () => ({ getLeadEvidence: vi.fn() }));
import { LeadEvidence } from "./LeadEvidence";
const lead = {
  id: "lead",
  org_id: "org",
  email: "buyer@retail-sample.co",
  buyer_name: "Alex",
  status: "new_lead",
  business_type: "smoke_shop",
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.query.mockReturnValue({
    data: { forEmail: lead.email, email: null },
    isPending: false,
    isError: false,
    refetch: mocks.refetch,
  });
});
afterEach(cleanup);
it("shows missing sources and buying authority as unknown, with a scoped query", () => {
  render(<LeadEvidence lead={lead} />);
  expect(screen.getByText(/A scan date alone is not verification/)).toBeTruthy();
  expect(screen.getByText(/Purchasing authority unverified/)).toBeTruthy();
  expect(mocks.query.mock.calls[0][0].queryKey).toEqual([
    "lead-evidence",
    "user",
    "org",
    "lead",
    lead.email,
  ]);
});
it("exposes the observed page and date without claiming deliverability", () => {
  mocks.query.mockReturnValue({
    data: {
      forEmail: lead.email,
      email: {
        sourceUrl: "https://retail-sample.co/contact",
        observedAt: "2026-01-01T00:00:00Z",
        method: "mailto",
      },
    },
    isPending: false,
    isError: false,
  });
  render(<LeadEvidence lead={lead} />);
  expect(screen.getByRole("link", { name: "View observed source" }).getAttribute("href")).toBe(
    "https://retail-sample.co/contact",
  );
  expect(screen.getByText(/Observed 2026-01-01/)).toBeTruthy();
  expect(screen.getByText(/does not verify delivery or buying authority/)).toBeTruthy();
});
it("offers retry rather than displaying an error as missing evidence", () => {
  mocks.query.mockReturnValue({
    data: null,
    isPending: false,
    isError: true,
    refetch: mocks.refetch,
  });
  render(<LeadEvidence lead={lead} />);
  fireEvent.click(screen.getByRole("button", { name: "Retry source history" }));
  expect(mocks.refetch).toHaveBeenCalledOnce();
  expect(screen.queryByText(/No source observation on file/)).toBeNull();
});

it("hides a source returned for a different saved email", () => {
  mocks.query.mockReturnValue({
    data: {
      forEmail: "changed@retail-sample.co",
      email: {
        sourceUrl: "https://retail-sample.co/contact",
        observedAt: "2026-01-01T00:00:00Z",
        method: "mailto",
      },
    },
    isPending: false,
    isError: false,
  });
  render(<LeadEvidence lead={lead} />);
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.getByText(/The saved email changed/)).toBeTruthy();
});
