import { describe, expect, it } from "vitest";
import { PIPELINE_STAGES } from "./crm-constants";
import { boardStage, groupPipelineLeads } from "./pipeline-board";

describe("pipeline stage visibility", () => {
  it("includes every current stage, including ready to contact", () => {
    const leads = PIPELINE_STAGES.map((stage) => ({ id: stage.value, status: stage.value }));
    const { byStage, unmapped } = groupPipelineLeads(leads);
    expect(byStage.ready_to_contact).toEqual([leads[2]]);
    expect(Object.values(byStage).flat()).toHaveLength(leads.length);
    expect(unmapped).toEqual([]);
  });
  it("shows legacy stages in their equivalent columns without changing records", () => {
    const leads = ["waiting", "interested", "sample_sent"].map((status) =>
      Object.freeze({ status }),
    );
    const { byStage } = groupPipelineLeads(leads);
    expect(byStage.contacted[0]).toBe(leads[0]);
    expect(byStage.replied[0]).toBe(leads[1]);
    expect(byStage.negotiating[0]).toBe(leads[2]);
    expect(leads.map((lead) => lead.status)).toEqual(["waiting", "interested", "sample_sent"]);
  });
  it("retains unknown stages for a visible warning and leaves archives out", () => {
    expect(boardStage("unknown")).toBeNull();
    expect(groupPipelineLeads([{ status: "unknown" }, { status: "archived" }]).unmapped).toEqual([
      { status: "unknown" },
    ]);
  });
});
