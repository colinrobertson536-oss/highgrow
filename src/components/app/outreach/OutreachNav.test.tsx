// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { OutreachNav } from "./OutreachNav";
afterEach(cleanup);
it("exposes the selected view and changes it only on activation", () => {
  const change = vi.fn();
  const ui = render(<OutreachNav value="email" onChange={change} emailCount={12} callCount={3} />);
  expect(screen.getByRole("navigation", { name: "Outreach views" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Email 12" }).getAttribute("aria-pressed")).toBe(
    "true",
  );
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Follow-ups" }));
  expect(change).toHaveBeenCalledWith("followup");
  ui.rerender(<OutreachNav value="followup" onChange={change} emailCount={12} callCount={3} />);
  expect(screen.getByRole("button", { name: "Follow-ups" }).getAttribute("aria-pressed")).toBe(
    "true",
  );
  expect(screen.getByRole("button", { name: "Email 12" }).getAttribute("aria-pressed")).toBe(
    "false",
  );
});
