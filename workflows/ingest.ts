import { workflow } from "@intloom/loom-sdk";
import { integrate } from "../agents/integrate.ts";
import { maintain } from "../agents/maintain.ts";
import { savedAnswer, updateAnswers } from "../src/answers.ts";
import { readWiki } from "../codes/read.ts";
import { contract } from "../schemas/wiki.ts";
import { article } from "../src/files.ts";
import { revise } from "./revise.ts";

export default workflow(contract)
  .step("read", readWiki, {
    route: { select: r => r.stop ? "stop" : "go", cases: { stop: "explain", go: "integrate" } },
  })
  .step("integrate", integrate, {
    input: r => r.prompt,
    route: { select: (_, step) => step.steps.read!.answers.length ? "check" : "ready",
      cases: { check: "maintain", ready: "revise" } },
  })
  .step("maintain", maintain, {
    input: (integration, step) => JSON.stringify({
      ...JSON.parse(step.steps.read!.prompt), proposedFindings: integration.message,
    }),
    output: (m, step) => updateAnswers(step.steps.read!.before, m),
    route: { select: r => r.problems.length ? "stop" : "ready", cases: { stop: "explain", ready: "revise" } },
  })
  .step("revise", revise, {
    input: (_, step) => {
      const { articles, message } = step.steps.integrate!;
      const { before, incoming, conventions, selected } = step.steps.read!;
      const drafts = articles.filter(a => article(a.path) && !savedAnswer(a.path));
      const pages = Object.fromEntries(drafts.map(a => [a.path, `${a.lines.join("\n").trim()}\n`]));
      if (Object.keys(pages).length !== drafts.length) throw Error("Duplicate article path in draft");
      const answers = step.steps.maintain;
      return { before, incoming, conventions, selected, pages: { ...pages, ...answers?.pages },
        message: [message, ...(answers?.notes ?? [])].join("\n\n") };
    },
    route: "[END_WORKFLOW]",
  })
  .map("explain", r => "problems" in r ? `Draft withheld. No write:\n${r.problems.join("\n")}` : r.stop)
  .build();
