import { ask, workflow } from "@intloom/loom-sdk";
import { respond } from "../agents/answer.ts";
import { readWiki } from "../codes/read.ts";
import { contract } from "../schemas/wiki.ts";
import { preview } from "../src/answers.ts";
import { revise } from "./revise.ts";

export default workflow(contract)
  .step("read", readWiki, {
    route: { select: r => r.stop ? "stop" : "go", cases: { stop: "explain", go: "answer" } },
  })
  .step("answer", respond, {
    input: r => r.prompt,
    output: (a, step) => preview(step.steps.read!.before, step.input.prompt!, a),
    route: { select: a => a.offer ? "offer" : "done", cases: { offer: "save", done: "unsaved" } },
  })
  .step("save", ask(step => ({
    mode: "confirm", question: "Save the displayed question, answer and history in the wiki?", context: step.steps.answer!.message,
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
