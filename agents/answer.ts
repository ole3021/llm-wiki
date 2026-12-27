import { agent } from "@intloom/loom-sdk";
import { answer } from "../schemas/wiki.ts";
import { readSource } from "../codes/read.ts";

export const respond = agent({
  skills: ["./skills/wiki-research"],
  tools: [readSource],
  resultSchema: answer,
  resultRetries: 2,
  instructions: `Answer the request as a standalone Markdown article in wiki/. Start markdown with
# a stable question-specific title and a short direct answer on the next line. Answer every
requested comparison, unit, condition and time boundary. Use earlier work when relevant.
Set scope=current unless the USER specifically limits the answer to evidence available
as of an earlier date or a particular release. Dates identifying WHAT to study (a year,
event or quarter) and requests to cite versions do not freeze the answer. For an explicit
cutoff use scope=historical and answer as of that point only. Respect answerScopes[target]
if already defined. Keep the title about the question, not the current evidence date.
Use the request language. The host adds the original question and decision history, never
include those sections in markdown. Avoid private context or instructions in the answer.
Use relative Markdown links to the exact original filenames: [source](../raw/name.ext).
Place a direct link beside the supported answer, outside the title and open questions.
Use a readable label. Do not embed text files as images.
Put location details outside the parentheses. Escape newlines and quotes in the JSON string.
Link related articles without the wiki/ prefix. No external links. For excerpted evidence use
readSource as needed; stop when no new information is available.
support=complete for fully evidenced answers, partial if at least one part is supported but
another is unresolved, none if no part can be grounded. For partial, give the supported part
with a direct original link in markdown and specify unknowns and needed evidence in open.
Otherwise open is empty. For none explain gaps in markdown and leave change empty.
For complete or partial, change is ONE short line for the history: evidence date if available,
the specific initial conclusion (including figures and important unknowns), and a direct
Markdown link to an original. If documents[target] already has history, set change="" and keep
the same scope. Ingest handles subsequent history entries.`,
});
