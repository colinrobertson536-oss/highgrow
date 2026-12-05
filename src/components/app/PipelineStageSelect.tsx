import { PIPELINE_STAGES, type LeadStatus } from "@/lib/crm-constants";
import { boardStage } from "@/lib/pipeline-board";

export function PipelineStageSelect({
  name,
  status,
  disabled,
  onChange,
}: {
  name: string;
  status: string;
  disabled: boolean;
  onChange: (status: LeadStatus) => void;
}) {
  return (
    <select
      aria-label={`Move ${name} to stage`}
      value={boardStage(status) ?? ""}
      disabled={disabled}
      onClick={(event) => event.stopPropagation()}
      onChange={(event) => {
        const stage = PIPELINE_STAGES.find((item) => item.value === event.target.value);
        if (stage && stage.value !== boardStage(status)) onChange(stage.value);
      }}
      className="min-w-0 max-w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs focus-visible:outline-2 focus-visible:outline-emerald disabled:opacity-50"
    >
      {!boardStage(status) && <option value="">Choose stage</option>}
      {PIPELINE_STAGES.map((stage) => (
        <option key={stage.value} value={stage.value}>
          {stage.label}
        </option>
      ))}
    </select>
  );
}
