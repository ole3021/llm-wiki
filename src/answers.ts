import type { z } from "@intloom/loom-sdk/zod";
import type { answer, maintenance, Files } from "../schemas/wiki.ts";
import { digest } from "./files.ts";
import { links, references } from "./markdown.ts";

export const answerPath = (prompt: string) => `wiki/answer-${digest(prompt).slice(0, 12)}.md`;
export const savedAnswer = (path: string) => /^wiki\/answer-[a-f0-9]{12}\.md$/.test(path);
const questionHeading = /^## (?:Original question|原问题)\r?$/m;
const historyHeading = /^## (?:Decision history|判断变化)\r?$/m;
const labels = {
  current: { zh: "持续更新", en: "Current evidence" },
  historical: { zh: "限定历史时点", en: "Historical cutoff" },
};

export function sections(page: string) {
  const question = page.search(questionHeading);
  const history = page.search(historyHeading);
  if (question < 0 || history <= question) return;
  const original = page.slice(question, history).trimEnd();
  const label = original.split("\n").at(-1);
  const scope = (["current", "historical"] as const).find(k =>
    Object.values(labels[k]).some(v => label === `**${v}**`));
  return {
    body: page.slice(0, question).trimEnd(),
    question: original,
    scope,
    history: page.slice(history).trimEnd(),
  };
}

function compose(previous: string, question: string, markdown: string, change: string, scope: keyof typeof labels) {
  const prior = sections(previous);
  const chinese = /\p{Script=Han}/u.test(question);
  const quoted = question.trim().replace(/([\\`*_[<>])/g, "\\$1").replace(/\r?\n/g, "\n> ");
  const label = labels[scope][chinese ? "zh" : "en"];
  const original = prior?.question ?? `## ${chinese ? "原问题" : "Original question"}\n\n> ${quoted}\n\n**${label}**`;
  let history = prior?.history ?? `## ${chinese ? "判断变化" : "Decision history"}`;
  const item = change.trim().replace(/\s*\r?\n\s*/g, " ");
  if (item && history.split("\n").at(-1) !== `- ${item}`) history += `${prior ? "\n" : "\n\n"}- ${item}`;
  const body = markdown.trim().replace(/\n## (?:持续更新|限定历史时点|Current evidence|Historical cutoff)$/, "").split("\n");
  if (prior) body[0] = prior.body.split("\n")[0]!;
  return `${body.join("\n")}\n\n${original}\n\n${history}\n`;
}

export function answerSources(path: string, body: string) {
  const supported = body.trim().replace(/^# [^\n]*(?:\n|$)/, "").split(/^## (?:Open questions|尚未解决)\r?$/m, 1)[0]!;
  return references(path, supported).sources;
}

function draftIssue(path: string, body: string, change: string, baseline: boolean) {
  if (!/^# .+\n/.test(body.trim()) || questionHeading.test(body) || historyHeading.test(body)) {
    return `Expected a title and answer without reserved sections: ${path}`;
  }
  if (!answerSources(path, body).length) return `Missing direct source in answer: ${path}`;
  if ((baseline || change.trim()) && !references(path, change).sources.length) return `Missing direct source in change: ${path}`;
  return "";
}

export function preview(before: Files, prompt: string, draft: z.infer<typeof answer>) {
  const path = answerPath(prompt);
  const previous = before[path] ?? "";
  let body = draft.markdown.trim();
  if (draft.support === "partial" && draft.open.trim()) {
    body += `\n\n## ${/\p{Script=Han}/u.test(prompt) ? "尚未解决" : "Open questions"}\n\n${draft.open.trim()}`;
  }
  const unsaved = (message: string) => ({ path, offer: false, message });
  if (draft.support === "none") return unsaved(body);
  if (draft.support === "partial" && !draft.open.trim()) return unsaved(`Missing open question.\n\n${body}`);
  // Re-saving a question does not introduce new evidence. Only ingest extends the history.
  const existing = sections(previous);
  if (existing?.scope && existing.scope !== draft.scope && existing.body !== body) {
    return unsaved(`The new answer uses a different time scope. Retry or ask a separate question for a different cutoff.\n\n${body}`);
  }
  let baseline = existing ? "" : draft.change;
  if (!existing && !links(path, baseline).length) {
    const opening = draft.markdown.trim().split("\n").slice(1).find(line => line.trim())?.trim();
    const sources = answerSources(path, draft.markdown);
    if (opening && sources.length) {
      const label = /\p{Script=Han}/u.test(prompt) ? "正文所引原件" : "Sources cited in the answer";
      const citations = sources.map(p => `[${p.slice(4)}](../${encodeURI(p)})`);
      baseline = `${opening} (${label}: ${citations.join(", ")})`;
    }
  }
  const issue = draftIssue(path, body, baseline, !existing);
  if (issue) return unsaved(`${issue}\n\n${body}`);
  const message = compose(previous, prompt, body, baseline, draft.scope);
  const missing = links(path, message).filter(p => !Object.hasOwn(before, p));
  if (missing.length) return unsaved(`Unverified draft. Check source links: ${missing.join(", ")}.\n\n${body}`);
  return { path, offer: true, message };
}

type Update = z.infer<typeof maintenance>["updates"][number];
export function updateAnswers(before: Files, result: {
  unchanged: readonly string[];
  updates: readonly (Omit<Update, "lines"> & { lines: readonly string[] })[];
}) {
  const remaining = new Set(Object.keys(before).filter(savedAnswer));
  const pages: Files = {};
  const problems: string[] = [];
  for (const path of result.unchanged) {
    if (!remaining.delete(path)) problems.push(`Unexpected or repeated answer: ${path}`);
  }
  for (const { path, lines, change, recoveredQuestion, recoveredScope } of result.updates) {
    if (!remaining.delete(path)) {
      problems.push(`Unexpected or repeated answer: ${path}`);
      continue;
    }
    const previous = before[path]!;
    const body = lines.join("\n").trim();
    const issue = draftIssue(path, body, change, true);
    if (issue) problems.push(issue);
    if (!sections(previous) && (!recoveredQuestion?.trim() || !recoveredScope)) {
      problems.push(`Confirm the original question and time scope for ${path}`);
      continue;
    }
    pages[path] = compose(previous, recoveredQuestion ?? "", body, change, recoveredScope ?? "current");
  }
  for (const path of remaining) problems.push(`Answer not reviewed: ${path}`);
  const notes = result.updates.map(u => `${u.path}: ${u.change}`);
  if (result.unchanged.length) notes.push(`Unchanged: ${result.unchanged.join(", ")}`);
  return { pages, problems, notes };
}
