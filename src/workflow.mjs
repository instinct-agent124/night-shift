import { agentStep, defineWorkflow, inputStep, outputStep, toolStep } from "@future-agi/omega-core";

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
      agentStep("fixer", fixer, {
        input:
          "Issue #{{input.issueNumber}}: {{input.issueTitle}}\n\nBody: {{input.issueBody}}\n\n" +
          "The scout's verdict: {{nodes.scout.content}}\n\nWrite Tirion's instruction."
      }),
      toolStep("patch", "tirion_fix", { arguments: { instruction: "{{nodes.fixer.content}}" } }),
      toolStep("tests", "run_tests", { arguments: {} }),
      outputStep("final", { inputFrom: "nodes.tests.content" })
    ]
  }).workflow;
}
