import { code } from "@intloom/loom-sdk";
import { createPatch } from "diff";
import type { Files, Revision } from "../schemas/wiki.ts";
import { changes, digest, index, key, log, project, schema, shared } from "../src/files.ts";
import { makeIndex } from "../src/links.ts";
import { references } from "../src/markdown.ts";
import { answerSources, savedAnswer, sections } from "../src/answers.ts";
import { summaryPath } from "./read.ts";

export function checkPages(before: Files, incoming: Files, pages: Files, selected: readonly string[]) {
  const all = { ...before, ...incoming, ...pages, [index]: "", [log]: "", [schema]: "" };
  const problems: string[] = [];
  for (const [path, content] of Object.entries(pages)) {
    if (!/^wiki\/(?:sources\/)?[\p{L}\p{N}_-]+\.md$/u.test(path) || [index, log].includes(path)) {
      problems.push(`Invalid article path: ${path}`);
    }
    const { targets, sources } = references(path, content);
    for (const to of targets) {
      if (!Object.hasOwn(all, to)) problems.push(`Unknown target: ${path} → ${to}`);
    }
    const evidence = savedAnswer(path) ? answerSources(path, sections(content)?.body ?? content) : sources;
    if (!evidence.length) problems.push(`No source link: ${path}`);
  }
  for (const path of selected) {
    const summary = summaryPath(path);
    if (!references(summary, pages[summary] ?? "").sources.includes(path)) problems.push(`Missing summary for ${path}`);
  }
  if (selected.length && !Object.keys(pages).some(path => !path.startsWith("wiki/sources/") && !savedAnswer(path))) {
    problems.push("Missing topic article");
  }
  return problems;
}

export const plan = code({
  async fn({ before, incoming, pages, selected, conventions, message }: Revision, ctx) {
    const problems = checkPages(before, incoming, pages, selected);
    const next: Files = { [schema]: conventions, ...before, ...incoming, ...pages };
    next[index] = makeIndex(next);
    const refs = selected.map(p => `- ${p}`).join("\n");
    const entry = selected.length ? `${message}\n\n${refs}` : `Saved: ${Object.keys(pages).join(", ")}`;
    next[log] = `${before[log] ?? "# Log\n"}\n## ${ctx.startedAt} · ${ctx.entryId}\n\n${entry}\n`;
    const writes: Files = {};
    const prior: Files = {};
    const adopt: string[] = [];
    const diffs: string[] = [];
    for (const path of [schema, ...selected, ...Object.keys(pages), index, log]) {
      const current = before[path];
      const known = await ctx.storage.get(key(path), shared);
      if (typeof known === "string") prior[path] = known;
      if (current !== undefined && path.startsWith("raw/")) continue;
      const unknown = current !== undefined && known === undefined;
      const changed = known !== undefined && (current === undefined || known !== digest(current));
      if (unknown || (changed && path === schema && current !== undefined)) adopt.push(path);
      if (current === next[path]) continue;
      let review = "";
      if (savedAnswer(path) && current !== undefined) {
        const saved = sections(current);
        if (!saved) review = `Confirm the proposed question and baseline for this older answer: ${path}`;
        else if (!saved.scope) review = `${saved.question}\n\nCheck the time scope of ${path}. This answer has no recognized cutoff label.`;
        else if (ctx.entryId === "ingest" && saved.scope === "historical") {
          review = `${saved.question}\n\nCheck ${path} against the original cutoff. Decline the entire revision if it uses later evidence to replace historical figures.`;
        }
      }
      if (review) diffs.push(review);
      if (changed || unknown || review) {
        diffs.push(createPatch(path, current ?? "", next[path]!, current === undefined ? "missing" : "current", "proposed"));
      }
      writes[path] = next[path]!;
    }
    return { problems, writes, prior, adopt, selected, diff: diffs.join("\n") };
  },
});

type Plan = Awaited<ReturnType<typeof plan.fn>>;

export const apply = code({
  async fn(input: { before: Files; plan: Plan; register: boolean; approve: boolean; message: string }, ctx) {
    const { before, plan: { prior, writes, adopt, diff, problems, selected }, register, approve, message } = input;
    const result = (note: string) => selected.length ? note : `${note}\n\n${message}`;
    if (problems.length) return result(`Draft withheld. No write:\n${problems.join("\n")}`);
    if (adopt.length && !register) return result("Existing files left unmanaged. No files changed.");
    const now = await project(ctx);
    const stale = "Project changed during review. No files written. Start a new Run.";
    if (changes(before, now).length) return result(stale);
    for (const path of new Set([...Object.keys(writes), ...adopt, ...selected, schema])) {
      if (await ctx.storage.get(key(path), shared) !== prior[path]) return result(stale);
    }
    for (const path of adopt) await ctx.storage.set(key(path), digest(now[path]!), shared);
    if (diff && !approve) return result("Revision declined. No files changed.");
    for (const [path, content] of Object.entries(writes)) {
      ctx.signal.throwIfAborted();
      await ctx.fs.write({ path, content, overwrite: path in before, deliver: true });
      await ctx.storage.set(key(path), digest(content), shared);
    }
    for (const path of selected) {
      if (!(path in writes)) await ctx.storage.set(key(path), digest(before[path]!), shared);
    }
    const written = Object.keys(writes);
    const start = selected.length ? index : written.find(savedAnswer) ?? index;
    return `${message.trim()}\n\nOpen ${start}\nWritten: ${written.length} file${written.length === 1 ? "" : "s"}`;
  },
});
