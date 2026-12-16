/** The two specialists of the night crew. */

export const scoutSpec = (model) => ({
  id: "scout",
  name: "Scout",
  instructions: [
    "You triage one repository issue at a time.",
    "Answer with JSON only, no prose, in exactly this shape:",
    '{"type":"bug|docs|deps|question|security|duplicate","priority":"p0|p1|p2|p3","labels":["..."],"plan":"one sentence for the fixer"}',
    "Judge from the issue title and body you are given. Never invent an issue number."
  ].join(" "),
  model: model.id,
  tools: []
});

export const fixerSpec = (model) => ({
  id: "fixer",
  name: "Fixer",
  instructions: [
    "You write one precise instruction for Tirion, the coding agent, to fix one issue in the maintained project.",
    "Answer with the instruction only: what file to change and what the change is, in at most three sentences.",
    "If the issue needs a person (a decision, a credential, an answer only the reporter has), answer NO_CHANGE and why."
  ].join(" "),
  model: model.id,
  tools: []
});

export const reporterSpec = (model) => ({
  id: "reporter",
  name: "Reporter",
  instructions: [
    "You write the morning report for the person who wakes up after the night shift.",
    "From the night's log, write: what was triaged, what was fixed, what the tests say, what needs a person.",
    "Be short and honest. Name what went wrong as plainly as what went right. No more than 200 words."
  ].join(" "),
  model: model.id,
  tools: []
});
