// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { RetailerFocus } from "./RetailerFocus";

afterEach(cleanup);
const leads = Array.from({ length: 12 }, (_, i) => ({
  id: `${i}`,
  org_id: "one",
  business_name: `Store ${i}`,
  email: `buyer${i}@shop.com`,
  business_type: "smoke_shop",
  status: "new_lead",
}));

describe("retailer focus cards", () => {
  it("starts with three cards, expands to ten and opens the existing lead only on click", () => {
    const onOpenLead = vi.fn();
    render(
      <RetailerFocus leads={leads} orgId="one" contactedIds={new Set()} onOpenLead={onOpenLead} />,
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(onOpenLead).not.toHaveBeenCalled();
    expect(screen.getAllByText("Stocking interest unverified")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "View all 10" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(10);
    fireEvent.click(screen.getAllByRole("button", { name: /^Review Store/ })[0]);
    expect(onOpenLead).toHaveBeenCalledWith(leads[0]);
    fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });

  it("renders no recommendations until an organization is known", () => {
    const { container } = render(
      <RetailerFocus leads={leads} orgId={null} contactedIds={new Set()} onOpenLead={vi.fn()} />,
    );
    expect(container.innerHTML).toBe("");
  });
});
