// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PipelineStageSelect } from "./PipelineStageSelect";

afterEach(cleanup);
describe("accessible pipeline moves", () => {
  it("changes stages only after an explicit choice without opening the card", () => {
    const change = vi.fn(),
      open = vi.fn();
    render(
      <div onClick={open}>
        <PipelineStageSelect
          name="Shop"
          status="ready_to_contact"
          disabled={false}
          onChange={change}
        />
      </div>,
    );
    const select = screen.getByRole("combobox", { name: "Move Shop to stage" });
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(select);
    expect(open).not.toHaveBeenCalled();
    fireEvent.change(select, { target: { value: "negotiating" } });
    expect(change).toHaveBeenCalledExactlyOnceWith("negotiating");
    expect(screen.getByRole("option", { name: "Ready to Contact" })).toBeTruthy();
  });
  it("maps legacy display values without migrating or writing on render", () => {
    const change = vi.fn();
    render(
      <PipelineStageSelect name="Shop" status="sample_sent" disabled={false} onChange={change} />,
    );
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("negotiating");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "negotiating" } });
    expect(change).not.toHaveBeenCalled();
  });
  it("disables the control during an existing move", () => {
    render(<PipelineStageSelect name="Shop" status="contacted" disabled onChange={vi.fn()} />);
    expect((screen.getByRole("combobox") as HTMLSelectElement).disabled).toBe(true);
  });
});
