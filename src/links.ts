import { article, index, log, schema } from "./files.ts";
import { answerSources, savedAnswer, sections } from "./answers.ts";
import { links, references } from "./markdown.ts";
import type { Files } from "../schemas/wiki.ts";

export function issues(files: Files) {
  const problems: string[] = [];
  const inbound = new Set<string>();
  const listed = links(index, files[index] ?? "");
  for (const path of [schema, index, log]) if (!(path in files)) problems.push(`Missing: ${path}`);
  for (const [path, content] of Object.entries(files)) {
    if (path.startsWith("raw/")) continue;
    const { targets, sources } = references(path, content);
    for (const to of targets) {
      if (path !== to && path !== log) inbound.add(to);
      if (!/^https?:/i.test(to) && !Object.hasOwn(files, to)) problems.push(`Broken: ${path} → ${to}`);
    }
    if (article(path)) {
      if (!listed.includes(path)) problems.push(`Unlisted: ${path}`);
      if (!savedAnswer(path)) {
        if (!sources.length) problems.push(`No direct source: ${path}`);
        continue;
      }
      const answer = sections(content);
      if (!answer) problems.push(`Missing original question or decision history: ${path}`);
      if (!answer?.scope) problems.push(`Check time scope: ${path}`);
      if (!answerSources(path, answer?.body ?? content).length) problems.push(`No direct source in answer body: ${path}`);
      if (answer) {
        const entries = answer.history.split(/^-[ \t]+/m).slice(1);
        if (!entries.length) problems.push(`Missing initial judgment: ${path}`);
        entries.forEach((entry, i) => {
          if (!references(path, entry).sources.length) problems.push(`No direct source in history entry ${i + 1}: ${path}`);
        });
      }
    }
  }
  for (const path of Object.keys(files)) {
    if ((article(path) || path.startsWith("raw/")) && !inbound.has(path)) problems.push(`Orphan: ${path}`);
  }
  return problems;
}

export function makeIndex(files: Files) {
  const topics: string[] = [];
  const answers: Record<"current" | "historical" | "unspecified", string[]> = {
    current: [], historical: [], unspecified: [],
  };
  const notes: string[] = [];
  for (const path of Object.keys(files).filter(article).sort()) {
    const answer = savedAnswer(path);
    const page = answer ? sections(files[path]!) : undefined;
    const [heading, ...lines] = (page?.body ?? files[path]!).trim().split(/\r?\n/);
    const title = (heading || path).replace(/^#\s*/, "").replace(/[[\]\\]/g, "");
    const opening = lines.find(s => s.trim())?.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/[[\]<>]/g, "") ?? "";
    const lead = opening.match(/^.*?[。！？]|^.*?[.!?](?=\s|$)/u)?.[0] ?? opening;
    const group = answer ? answers[page?.scope ?? "unspecified"] : path.startsWith("wiki/sources/") ? notes : topics;
    group.push(`- [${title}](${path.slice(5).split("/").map(encodeURIComponent).join("/")}) — ${lead}`);
  }
  const lists = ["# Wiki"];
  function list(title: string, rows: string[]) {
    if (rows.length) lists.push(`## ${title}\n\n${rows.join("\n")}`);
  }
  list("Topics", topics);
  list("Answers · Current evidence", answers.current);
  list("Answers · Historical cutoff", answers.historical);
  list("Answers · Check time scope", answers.unspecified);
  list("Sources", notes);
  lists.push("[Log](log.md) · [Schema](../SCHEMA.md)\n");
  return lists.join("\n\n");
}
