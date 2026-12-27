import { createHash } from "node:crypto";
import type { CodeContext } from "@intloom/loom-sdk";
import type { Files } from "../schemas/wiki.ts";

export const digest = (text: string) => createHash("sha256").update(text).digest("hex");
export const shared = { scope: "loom" } as const;
const pagePrefix = "page:v1:";
export const key = (path: string) => pagePrefix + path;
export const supported = /\.(?:md|markdown|txt|csv|tsv)$/i;
export const index = "wiki/index.md";
export const log = "wiki/log.md";
export const schema = "SCHEMA.md";
export const article = (path: string) => path.startsWith("wiki/") && path !== index && path !== log;

export async function readText(ctx: CodeContext, path: string) {
  const text = await ctx.fs.read({ path });
  if (text.includes("\0")) throw Error(`Binary file: ${path}`);
  return text;
}

export async function project(ctx: CodeContext) {
  const files: Files = {};
  async function visit(path: string) {
    const info = await ctx.fs.stat({ path, followSymlinks: false });
    if (!info) return;
    if (info.type === "directory" && path !== schema) {
      for (const item of await ctx.fs.list({ path })) {
        if (item.name.startsWith(".")) continue;
        if (item.type !== "file" || (path.startsWith("raw") ? supported : /\.md$/).test(item.name)) {
          await visit(`${path}/${item.name}`);
        }
      }
    } else if (info.type === "file" && path !== "wiki" && path !== "raw") {
      files[path] = await readText(ctx, path);
    } else throw Error(`Unexpected file or symbolic link: ${path}`);
  }
  for (const path of [schema, "raw", "wiki"]) await visit(path);
  return files;
}

export function changes(before: Files, now: Files) {
  return [...new Set([...Object.keys(before), ...Object.keys(now)])]
    .filter(path => before[path] !== now[path]);
}

// A correction must not change the meaning of an existing citation. An exact
// copy supplied in this Run can restore a missing original after review.
export async function originalIssues(ctx: CodeContext, documents: Files) {
  const problems: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await ctx.storage.list({ ...shared, prefix: key("raw/"), ...(cursor && { cursor }) });
    for (const entry of page.entries) {
      const path = entry.key.slice(pagePrefix.length);
      const content = documents[path];
      if (content === undefined) problems.push(`Missing original: ${path}`);
      else if (digest(content) !== entry.value) problems.push(`Changed original: ${path}`);
    }
    cursor = page.nextCursor;
  } while (cursor);
  return problems;
}
