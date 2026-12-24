import { workflow } from "@intloom/loom-sdk";
import { review } from "../agents/review.ts";
import { readWiki } from "../codes/read.ts";
import { contract } from "../schemas/wiki.ts";

export default workflow(contract)
  .step("read", readWiki, {
    route: { select: r => r.stop ? "stop" : "go", cases: { stop: "report", go: "review" } },
  })
  .step("review", review, { input: r => r.prompt })
  .map("report", (value, step) => {
    if (typeof value !== "string") return value.stop;
    const { before, findings } = step.steps.read!;
    return `Local Markdown links and coverage (${Object.keys(before).length} files):\n${findings.join("\n") || "OK"}\n\n${value}`;
  })
  .build();
