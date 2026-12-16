import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { agentStep, defineWorkflow, inputStep, outputStep, toolStep } from "@future-agi/omega-core";

/** The real file list of the maintained project, so the fixer names a path that exists. */
function repoMap(root = join(process.cwd(), "target")) {
  const files = [];
  const walk = (dir, prefix) => {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full, `${prefix}${name}/`);
      else files.push(`${prefix}${name}`);
    }
  };
  walk(root, "");
  return files.join(", ");
}

/**
 * One issue, one pass: read the backlog, triage it, fix it, prove it with the tests.
 * Each step is its own superstep, so a crash resumes at the step that was running.
 */
export function issueWorkflow(model, { scout, fixer }) {
  return defineWorkflow({
    id: "night-shift-issue",
    name: "Night shift: one issue",
    steps: [
      inputStep(),
      toolStep("backlog", "list_issues", { arguments: { backlog: "{{input.backlog}}" } }),
      agentStep("scout", scout, {
        input:
          "Triage issue #{{input.issueNumber}} of the backlog below.\n\n{{nodes.backlog.content.issues}}"
      }),
      toolStep("triage", "record_triage", {
        arguments: { issueId: "{{input.issueNumber}}", verdict: "{{nodes.scout.content}}" }
      }),
      agentStep("fixer", fixer, {
        input:
          "Issue #{{input.issueNumber}}: {{input.issueTitle}}\n\nBody: {{input.issueBody}}\n\n" +
          "The scout's verdict: {{nodes.scout.content}}\n\n" +
          `Files in the project: ${repoMap()}\n\n` +
          "Write Tirion's instruction. Name a file from that list."
      }),
      toolStep("patch", "tirion_fix", { arguments: { instruction: "{{nodes.fixer.content}}" } }),
      toolStep("tests", "run_tests", { arguments: {} }),
      outputStep("final", { inputFrom: "nodes.tests.content" })
    ]
  }).workflow;
}
