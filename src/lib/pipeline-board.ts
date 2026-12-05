import { PIPELINE_STAGES, type LeadStatus } from "./crm-constants";

const legacy: Record<string, LeadStatus> = {
  waiting: "contacted",
  interested: "replied",
  sample_sent: "negotiating",
};
const known = new Set<string>(PIPELINE_STAGES.map((stage) => stage.value));

/** View mapping only. Never migrate a record just by opening the board. */
export function boardStage(status: string): LeadStatus | null {
  return legacy[status] ?? (known.has(status) ? (status as LeadStatus) : null);
}

export function groupPipelineLeads<T extends { status: string }>(leads: readonly T[]) {
  const byStage: Record<string, T[]> = Object.fromEntries(
    PIPELINE_STAGES.map((stage) => [stage.value, []]),
  );
  const unmapped: T[] = [];
  for (const lead of leads) {
    if (lead.status === "archived") continue;
    const stage = boardStage(lead.status);
    if (stage) byStage[stage].push(lead);
    else unmapped.push(lead);
  }
  return { byStage, unmapped };
}
