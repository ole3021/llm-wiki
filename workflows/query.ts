import { ask, entry, workflow } from "@intloom/loom-sdk";
import { respond } from "../agents/answer.ts";
import { readWiki } from "../codes/read.ts";
import { contract } from "../schemas/wiki.ts";
import { preview } from "../src/answers.ts";
import { revise } from "./revise.ts";

const query = workflow(contract)
  .step("read", readWiki, {
    route: { select: r => r.stop ? "stop" : "go", cases: { stop: "explain", go: "answer" } },
  })
  .step("answer", respond, {
    label: "Compare the evidence and cite the originals",
    input: r => r.prompt,
    output: (a, step) => preview(step.steps.read!.before, step.input.prompt!, a),
    route: { select: a => a.offer ? "offer" : "done", cases: { offer: "save", done: "unsaved" } },
  })
  .step("save", ask(step => ({
    mode: "confirm",
    question: step.steps.answer!.path in step.steps.read!.before
      ? `Replace the saved answer in ${step.steps.answer!.path}? Check the question, time scope and history.`
      : `Save this question, answer and history in ${step.steps.answer!.path}?`,
    context: step.steps.answer!.message,
  })), {
    route: { select: a => a.value ? "save" : "done", cases: { save: "revise", done: "unsaved" } },
  })
  .step("revise", revise, {
    input: (_, step) => {
      const { before, incoming, conventions, selected } = step.steps.read!;
      const { path, message } = step.steps.answer!;
      return { before, incoming, conventions, selected, pages: { [path]: message }, message };
    },
    route: "[END_WORKFLOW]",
  })
  .map("unsaved", (_, step) => `Not saved.\n\n${step.steps.answer!.message}`)
  .map("explain", value => typeof value === "string" ? value : value.stop)
  .build();

export default entry({
  component: query,
  inputHints: { fields: {
    prompt: {
      label: "Question",
      description: "State a cutoff if you only want the evidence available at that time.",
      placeholder: "How did the survey counts change?",
    },
    files: { description: "Leave empty. Add sources with ingest first." },
    folders: { description: "Leave empty. Add sources with ingest first." },
  } },
});
