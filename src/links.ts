import { posix } from "node:path";
import { marked } from "marked";
import { article, index, log, schema } from "./files.ts";
import type { Files } from "../schemas/wiki.ts";

export function links(path: string, content: string) {
  const targets = new Set<string>();
  marked.walkTokens(marked.lexer(content), token => {
    if (token.type !== "link" && token.type !== "image") return;
    const url = token.href.split(/[?#]/)[0];
    if (!url) return;
    let target: string;
    try { target = decodeURIComponent(url); }
    catch { targets.add(url); return; }
    targets.add(/^(?:\/|[a-z]+:)/i.test(target) ? target : posix.join(posix.dirname(path), target));
  });
  return [...targets];
}

export function issues(files: Files) {
  const problems: string[] = [];
  const inbound = new Set<string>();
  const listed = links(index, files[index] ?? "");
  for (const path of [schema, index, log]) if (!(path in files)) problems.push(`Missing: ${path}`);
  for (const [path, content] of Object.entries(files)) {
    if (path.startsWith("raw/")) continue;
    const targets = links(path, content);
    for (const to of targets) {
      if (path !== to && path !== log) inbound.add(to);
      if (!/^https?:/i.test(to) && !Object.hasOwn(files, to)) problems.push(`Broken: ${path} → ${to}`);
    }
    if (article(path)) {
      if (!listed.includes(path)) problems.push(`Unlisted: ${path}`);
      if (!targets.some(to => to.startsWith("raw/"))) problems.push(`No direct source: ${path}`);
    }
  }
  for (const path of Object.keys(files)) {
    if ((article(path) || path.startsWith("raw/")) && !inbound.has(path)) problems.push(`Orphan: ${path}`);
  }
  return problems;
}

export function makeIndex(files: Files) {
  const paths = Object.keys(files).filter(article).sort();
  function list(sources: boolean) {
    return paths.filter(p => p.startsWith("wiki/sources/") === sources).map(path => {
      const [heading, ...lines] = files[path]!.trim().split(/\r?\n/);
      const title = (heading || path).replace(/^#\s*/, "").replace(/[[\]\\]/g, "");
      const opening = lines.find(s => s.trim())?.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/[[\]<>]/g, "") ?? "";
      const lead = opening.match(/^.*?[。！？]|^.*?[.!?](?=\s|$)/u)?.[0] ?? opening;
      return `- [${title}](${path.slice(5).split("/").map(encodeURIComponent).join("/")}) — ${lead}`;
    }).join("\n");
  }
  return `# Wiki\n\n${list(false)}\n\n## Sources\n\n${list(true)}\n\n[Log](log.md) · [Schema](../SCHEMA.md)\n`;
}
