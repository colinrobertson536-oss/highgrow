// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { RecoverBrowserDrafts } from "./RecoverBrowserDrafts";
import { readOverrides } from "@/lib/outreach-shared";
const scope = { userId: "user", orgId: "org" };
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(
    "jap.outreach-overrides",
    JSON.stringify({
      lead: { subject: "Old", body: "My edit" },
      foreign: { subject: "Other", body: "Other" },
    }),
  );
});
afterEach(cleanup);
it("requires ownership confirmation before copying only current workspace leads", () => {
  render(<RecoverBrowserDrafts scope={scope} leadIds={["lead"]} />);
  const button = screen.getByRole("button", { name: "Recover older drafts" }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  expect(readOverrides(scope)).toEqual({});
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(button);
  expect(readOverrides(scope)).toEqual({ lead: { subject: "Old", body: "My edit" } });
  expect(screen.queryByRole("button")).toBeNull();
});
it("disables recovery while a batch is running", () => {
  render(<RecoverBrowserDrafts scope={scope} leadIds={["lead"]} disabled />);
  expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(true);
  expect(readOverrides(scope)).toEqual({});
});
