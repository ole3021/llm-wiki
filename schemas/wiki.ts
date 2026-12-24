import { loomInputSchema } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export const contract = { inputSchema: loomInputSchema, outputSchema: z.string() };
const files = z.record(z.string(), z.string());
export const revision = z.strictObject({
  before: files,
  incoming: files,
  selected: z.array(z.string()),
  conventions: z.string(),
  pages: files,
  message: z.string(),
});
export type Revision = z.infer<typeof revision>;
export type Files = Record<string, string>;

export const integration = z.strictObject({
  message: z.string().min(1),
  articles: z.array(z.strictObject({
    path: z.string().regex(/^wiki\/(?:sources\/)?[\p{L}\p{N}_-]+\.md$/u),
    lines: z.array(z.string()).min(2).describe("Markdown, one string per line. Use an empty string for a blank line."),
  })).min(1),
});

export const answer = z.strictObject({
  support: z.enum(["complete", "partial", "none"]),
  scope: z.enum(["current", "historical"]),
  markdown: z.string().min(1),
  open: z.string(),
  change: z.string(),
});

export const maintenance = z.strictObject({
  unchanged: z.array(z.string()),
  updates: z.array(z.strictObject({
    path: z.string(),
    lines: z.array(z.string()).min(2),
    change: z.string().min(1),
    recoveredQuestion: z.string().optional(),
    recoveredScope: z.enum(["current", "historical"]).optional(),
  })),
});
