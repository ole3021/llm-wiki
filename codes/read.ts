import { code, type CodeContext } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { article, digest, index, key, log, originalIssues, project, readText, schema, shared, supported } from "../src/files.ts";
import { issues } from "../src/links.ts";
import { references } from "../src/markdown.ts";
import { answerPath, savedAnswer, sections } from "../src/answers.ts";
import type { Files } from "../schemas/wiki.ts";

const slug = (name: string) => basename(name, extname(name)).normalize().replace(/[^\p{L}\p{N}_-]+/gu, "-") || "source";
export const summaryPath = (path: string) => `wiki/sources/${slug(path)}-${digest(path).slice(0, 8)}.md`;

async function collect(ctx: CodeContext, files: Files, input: readonly string[], text: string) {
  const incoming: Files = {};
  const selected = new Set<string>();
  function add(name: string, content: string) {
    if (!content.trim()) throw Error(`Empty source: ${name}`);
    const ext = extname(name);
    const stem = slug(name);
    let path = `raw/${stem}${ext}`;
    for (let n = 2; path in files || path in incoming; n++) {
      if ((files[path] ?? incoming[path]) === content) break;
      path = `raw/${stem}-${n}${ext}`;
    }
    if (!(path in files)) incoming[path] = content;
    selected.add(path);
  }
  async function visit(path: string) {
    const stat = await ctx.fs.stat({ path, followSymlinks: false });
    if (path === ctx.workDir || path.startsWith(resolve(ctx.workDir, "wiki") + "/") ||
        path === resolve(ctx.workDir, "wiki") || path === resolve(ctx.workDir, schema)) {
      throw Error("Select source material outside the generated wiki.");
    }
    if (stat?.type === "directory") {
      for (const item of await ctx.fs.list({ path })) {
        if (item.name.startsWith(".") || item.name === "node_modules") continue;
        if (item.type === "directory" || (item.type === "file" && supported.test(item.name))) {
          await visit(join(path, item.name));
        }
      }
    } else if (stat?.type === "file" && supported.test(path)) {
      const local = path.slice(ctx.workDir.length + 1);
      if (path === resolve(ctx.workDir, local) && local.startsWith("raw/") && local in files) selected.add(local);
      else add(basename(path), await readText(ctx, path));
    } else throw Error(`Expected a UTF-8 text source: ${path}`);
  }
  for (const path of input) await visit(path);
  if (!input.length && text.trim()) add(`note-${digest(text).slice(0, 12)}.txt`, text);
  return { incoming, selected: [...selected] };
}

export const readWiki = code({
  async fn({ files = [], folders = [], prompt = "" }, ctx) {
    const before = await project(ctx);
    const inputs = [...files, ...folders];
    const ingest = ctx.entryId === "ingest";
    const { incoming, selected } = ingest ? await collect(ctx, before, inputs, prompt)
      : { incoming: {}, selected: [] };
    const conventions = before[schema] ?? await readText(ctx, fileURLToPath(new URL("../resources/SCHEMA.md", import.meta.url)));
    const documents: Files = { [schema]: conventions, ...before, ...incoming };
    const sourceProblems = await originalIssues(ctx, documents);
    const findings = ctx.entryId === "lint" ? issues(before) : [];
    const answers = Object.keys(before).filter(savedAnswer);
    const legacy = answers.filter(path => !sections(before[path]!));
    const answerScopes = Object.fromEntries(answers.map(path => [path, sections(before[path]!)?.scope ?? "unspecified"]));
    let stop = "";
    if (!ingest && inputs.length) stop = "Use ingest to add files or folders, then try again without them.";
    else if (ctx.entryId === "query" && !prompt.trim()) stop = "Enter a question in the prompt.";
    else if (sourceProblems.length) {
      stop = [
        "Source check failed. No files changed. No model called.",
        ...sourceProblems,
        "Keep your edits separately. Restore the originals from backup, then ingest corrections as separate sources.",
        ...findings,
      ].join("\n");
    } else if (!ingest && !Object.keys(before).some(p => p.startsWith("raw/"))) {
      stop = ["No evidence yet. Run ingest with text in --prompt or a document in --file.", ...findings].join("\n");
    } else if (ingest) {
      if (!selected.length) stop = "Use --prompt to save text or choose UTF-8 Markdown, text, CSV or TSV files.";
      else if (!Object.keys(incoming).length && before[log]) {
        const paths = [log, index, ...selected, ...selected.map(summaryPath)];
        const known = await Promise.all(paths.map(async path => before[path] &&
          await ctx.storage.get(key(path), shared) === digest(before[path]!)));
        if (known.every(Boolean) && selected.every(p => before[log]!.includes(`- ${p}\n`))) {
          stop = `Already integrated: ${selected.join(", ")}. No files changed.\nOpen ${index} or use query to ask about these sources.`;
        }
      }
    }
    const original = Object.entries(documents).filter(([path]) => path.startsWith("raw/"));
    for (const [path, content] of original) {
      if (path in before && content.length > 12000) {
        documents[path] = `${content.slice(0, 12000)}\n[Excerpt; use readSource for remaining text, total ${content.length} characters]`;
      }
    }
    const request = ingest && !inputs.length ? "" : prompt;
    const citedBy: Record<string, string[]> = {};
    if (ingest) {
      for (const path of Object.keys(before).filter(article)) {
        for (const source of references(path, before[path]!).sources) (citedBy[source] ??= []).push(path);
      }
    }
    return { before, incoming, selected, conventions, findings, stop, answers,
      prompt: JSON.stringify({ request, citedBy, documents, answers, answerScopes, legacy,
        target: ctx.entryId === "query" ? answerPath(prompt) : undefined,
        sources: selected.map(path => ({ path, summary: summaryPath(path) })) }) };
  },
});

export const readSource = code({
  name: "readSource",
  description: "Read the next 12000 characters of an excerpted project source at a character offset.",
  inputSchema: z.strictObject({ path: z.string(), offset: z.number().int().nonnegative() }),
  async fn({ path, offset }, ctx) {
    const files = await project(ctx);
    return path.startsWith("raw/") && Object.hasOwn(files, path)
      ? files[path]!.slice(offset, offset + 12000) : "Unavailable";
  },
});
