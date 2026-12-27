import { entry, workflow } from "@intloom/loom-sdk";
import { review } from "../agents/review.ts";
import { readWiki } from "../codes/read.ts";
import { contract } from "../schemas/wiki.ts";

const lint = workflow(contract)
  .step("read", readWiki, {
    route: { select: r => r.stop ? "stop" : "go", cases: { stop: "report", go: "review" } },
  })
  .step("review", review, { label: "Review claims and gaps against the originals", input: r => r.prompt })
  .map("report", (value, step) => {
    if (typeof value !== "string") return value.stop;
    const { before, findings } = step.steps.read!;
    return `Local Markdown checks (${Object.keys(before).length} files)\n${findings.join("\n") || "OK"}\n\nModel review\n${value}`;
  })
  .build();

export default entry({
  component: lint,
  inputHints: { fields: {
    prompt: { label: "Review focus", description: "Leave blank for a general review. No files will change." },
    files: { description: "Leave empty. Add sources with ingest first." },
    folders: { description: "Leave empty. Add sources with ingest first." },
  } },
});
