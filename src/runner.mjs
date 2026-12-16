import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry } from "@future-agi/omega-core";
import { createTools, RUNS, logEvent } from "./tools.mjs";
import { fixerSpec, scoutSpec } from "./agents.mjs";

const dirFor = (issueNumber) => {
  const dir = join(RUNS, "checkpoints");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return join(dir, `issue-${issueNumber}.json`);
};

/** Write each checkpoint to disk before the next superstep starts, so a kill loses at most one step. */
export function checkpointSaver(issueNumber) {
  return (event) => {
    if (event.kind !== "workflow.checkpointed") return;
    const file = dirFor(issueNumber);
    writeFileSync(`${file}.tmp`, JSON.stringify({ workflowRunId: event.workflowRunId, checkpoint: event.checkpoint }));
    renameSync(`${file}.tmp`, file);
    appendFileSync(
      join(RUNS, "checkpoints.jsonl"),
      JSON.stringify({ ts: new Date().toISOString(), issue: issueNumber, phase: event.checkpoint.phase, superstep: event.checkpoint.superstep, next: event.checkpoint.nextNodeIds }) + "\n"
    );
    logEvent("checkpoint", { issue: issueNumber, superstep: event.checkpoint.superstep });
  };
}

export const readCheckpoint = (issueNumber) => {
  const file = dirFor(issueNumber);
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
};

export function createRunner(model, issueNumber) {
  const tools = new ToolRegistry();
  for (const definition of createTools()) tools.register(definition);
  const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry().register(model) });
  return new AgentWorkflowRunner({
    runtime,
    agents: [scoutSpec(model), fixerSpec(model)],
    onEvent: checkpointSaver(issueNumber)
  });
}
