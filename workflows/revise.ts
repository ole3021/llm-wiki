import { ask, workflow } from "@intloom/loom-sdk";
import { contract, revision } from "../schemas/wiki.ts";
import { apply, plan } from "../codes/revise.ts";

export const revise = workflow({ inputSchema: revision, outputSchema: contract.outputSchema })
  .step("plan", plan, {
    route: {
      select: p => p.problems.length ? "finish" : p.adopt.length ? "adopt" : p.diff ? "review" : "finish",
      cases: { adopt: "register", review: "approve", finish: "apply" },
    },
  })
  .step("register", ask(step => ({
    mode: "confirm",
    question: "Recognize these current files for future maintenance? This records checksums only. Replacements require a separate decision.",
    context: step.steps.plan!.adopt.map(path => `${path}\n${step.input.before[path]}`).join("\n\n"),
  })), {
    route: {
      select: (a, step) => a.value && step.steps.plan!.diff ? "review" : "finish",
      cases: { review: "approve", finish: "apply" },
    },
  })
  .step("approve", ask(step => ({
    mode: "confirm",
    question: "Apply the entire revision including the following replacements or restorations?",
    context: `${step.input.message}\n\n${step.steps.plan!.diff}`,
  })))
  .step("apply", apply, {
    input: (_, step) => ({
      before: step.input.before, plan: step.steps.plan!, message: step.input.message,
      register: step.steps.register?.value === true, approve: step.steps.approve?.value === true,
    }),
  })
  .build();
