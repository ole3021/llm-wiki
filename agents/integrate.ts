import { agent } from "@intloom/loom-sdk";
import { integration } from "../schemas/wiki.ts";
import { readSource } from "../codes/read.ts";

export const integrate = agent({
  skills: ["./skills/wiki-research"],
  tools: [readSource],
  resultSchema: integration,
  resultRetries: 2,
  instructions: `Integrate the selected sources. Each source specifies the exact summary path you must write.
Also write or update at least one useful topic article at wiki/<slug>.md. Review existing
topics and source notes for affected claims. Revise them in place, including summaries and
conclusions. Preserve useful details and personal notes. A separate step maintains answers:
NEVER write answer-*.md. Capture the wider context on topic pages.
For a correction, identify the superseded originals, then check every path in their citedBy
lists, especially incidental comparisons in other source summaries. Correct each occurrence
in topics and source notes. Keep source notes focused on that source and its status. Put cross-source
comparisons on topic pages instead of copying changeable facts into unrelated summaries.
Recompute each affected observation separately before calculating aggregates. Do not confuse
an average with the individual observations. Check the message against the article numbers.
Return complete Markdown only for new and revised articles. Never write raw, index, log or schema.
Keep articles concise. Avoid repeating the full analysis in each source note. Use one JSON string
per Markdown line, with escaped quotes and no literal line breaks inside strings. Output JSON only.
Each article starts with # title and a short current conclusion. Cross-link related articles.
Use ordinary relative Markdown links, never wiki links. EVERY article must link directly to
the original(s): ../raw/name.ext from wiki/, ../../raw/name.ext from wiki/sources/.
Use exact filenames from documents. Put locators OUTSIDE the link: [source](../raw/name.ext), table 2.
Never put a comma or explanatory text inside the URL. No nonexistent pages or external URLs.
Use readSource only for excerpted originals. Stop when no further evidence is available.
In message give the reader a concise plain-text account of what changed in the evidence,
why, and what remains open. Do not claim files were saved; the writer reports this separately.`,
});
