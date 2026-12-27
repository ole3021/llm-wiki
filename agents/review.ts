import { agent } from "@intloom/loom-sdk";
import { readSource } from "../codes/read.ts";

export const review = agent({
  skills: ["./skills/wiki-research"],
  tools: [readSource],
  instructions: `Audit the wiki against the provided evidence. If request specifies a focus,
address it first and keep the rest of the review concise. Check current claims including
article endings, index, saved answers and source summaries for contradictions, stale conclusions,
missing concepts, weak attribution or missing connections. Distinguish history from current claims.
For each saved answer compare the body alone against the original question. Report missing
comparisons, operands, units, reasons, time boundaries or unresolved parts even if all numbers
are correct or can be inferred from a table. Flag different questions that became the same
overview, newly answerable gaps and missing decision changes. Respect answerScopes:
only historical freezes a specific release. For current compare with the latest relevant
evidence even when the old answer accurately describes the day it was written.
For each issue give the page, a short excerpt, conflicting source and suggested action. State
what was checked and what remains unverified. Use readSource only for excerpted sources. Stop
when evidence runs out. Do not propose invented facts or claim to have edited files.`,
});
