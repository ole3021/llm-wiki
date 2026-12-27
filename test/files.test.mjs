import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, lstat, readdir, rm, symlink, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join, dirname } from "node:path";
import { readWiki, readSource, summaryPath } from "../codes/read.ts";
import { plan, apply, checkPages } from "../codes/revise.ts";
import { digest, key, project } from "../src/files.ts";
import { issues, makeIndex } from "../src/links.ts";
import { links } from "../src/markdown.ts";
import { preview, sections, updateAnswers } from "../src/answers.ts";

async function fixture(t) {
  const workDir = await mkdtemp(join(tmpdir(), "wiki-test-"));
  t.after(() => rm(workDir, { recursive: true, force: true }));
  const pathOf = path => resolve(workDir, path);
  const checksums = new Map();
  const fs = {
    async stat({ path }) {
      const info = await lstat(pathOf(path)).catch(e => {
        if (e.code !== "ENOENT") throw e;
      });
      return info && { type: info.isDirectory() ? "directory" : info.isFile() ? "file" : "symlink" };
    },
    async list({ path }) {
      return Promise.all((await readdir(pathOf(path))).map(async name => ({
        name, ...await fs.stat({ path: join(path, name) }),
      })));
    },
    read: ({ path }) => readFile(pathOf(path), "utf8"),
    async write({ path, content, overwrite }) {
      await mkdir(dirname(pathOf(path)), { recursive: true });
      await writeFile(pathOf(path), content, { flag: overwrite ? "w" : "wx" });
    },
  };
  const storage = {
    async list({ prefix, scope, cursor }) {
      assert.equal(scope, "loom");
      const entries = [...checksums].filter(([key]) => key.startsWith(prefix) && (!cursor || key > cursor))
        .sort(([a], [b]) => a < b ? -1 : 1).map(([key, value]) => ({ key, value }));
      return { entries: entries.slice(0, 1), nextCursor: entries.length > 1 ? entries[0].key : undefined };
    },
    async get(k, options) { assert.equal(options.scope, "loom"); return checksums.get(k); },
    async set(k, v, options) {
      assert.equal(options.scope, "loom");
      assert.match(v, /^[0-9a-f]{64}$/);
      checksums.set(k, v);
    },
  };
  const ctx = { workDir, fs, storage, startedAt: "2026-01-01", entryId: "ingest", signal: new AbortController().signal };
  return { pathOf, ctx, checksums };
}

async function draft(ctx, prompt = "First observation") {
  const read = await readWiki.fn({ prompt }, ctx);
  const raw = read.selected[0];
  const pages = {
    [summaryPath(raw)]: `# Source\n\n[Original](../../${raw})`,
    "wiki/topic.md": `# Topic\n\n${prompt} [Original](../${raw})`,
  };
  const input = { ...read, pages, message: "Update" };
  return { ...input, plan: await plan.fn(input, ctx), register: false, approve: false };
}

test("ingest keeps pasted text, indexes the topic and reuses an unchanged source", async t => {
  const { ctx } = await fixture(t);
  const input = await draft(ctx, "  First observation\n");
  assert.equal(await apply.fn(input, ctx), "Update\n\nOpen wiki/index.md\nWritten: 6 files");
  const files = await project(ctx);
  assert.equal(files[input.selected[0]], "  First observation\n");
  assert.deepEqual(issues(files), []);
  const next = JSON.parse((await readWiki.fn({ prompt: "Correction" }, ctx)).prompt);
  assert.deepEqual(next.citedBy[input.selected[0]].sort(), Object.keys(input.pages).sort());
  assert.match((await readWiki.fn({ prompt: "  First observation\n" }, ctx)).stop, /Already integrated/);
  assert.equal(await readSource.fn({ path: "../private.txt", offset: 0 }, ctx), "Unavailable");
});

test("modified originals stop every operation before model work and cannot be silently registered", async t => {
  const { ctx, pathOf, checksums } = await fixture(t);
  for (const text of ["Spring 83", "Autumn 101"]) await apply.fn(await draft(ctx, text), ctx);
  const raw = Object.keys(await project(ctx)).filter(path => path.startsWith("raw/")).sort().at(-1);
  const recorded = checksums.get(key(raw));
  await writeFile(pathOf(raw), "Revised without attribution");
  for (const entryId of ["ingest", "query", "lint"]) {
    const input = entryId === "ingest" ? { files: [pathOf(raw)] } : { prompt: "Compare the counts" };
    const { stop } = await readWiki.fn(input, { ...ctx, entryId });
    assert.ok(stop.includes(`Changed original: ${raw}`));
    assert.match(stop, /Restore the originals/);
  }
  assert.equal(checksums.get(key(raw)), recorded);
});

test("a deleted original can only be restored with the original content and approval", async t => {
  const { ctx, pathOf } = await fixture(t);
  const first = await draft(ctx);
  await apply.fn(first, ctx);
  const [raw] = first.selected;
  await unlink(pathOf(raw));
  const audit = await readWiki.fn({}, { ...ctx, entryId: "lint" });
  assert.ok(audit.stop.includes(`Missing original: ${raw}`));
  assert.match(audit.stop, /Broken/);
  const replacement = pathOf(raw.slice(4));
  await writeFile(replacement, "Unrelated evidence");
  assert.match((await readWiki.fn({ files: [replacement] }, ctx)).stop, /Changed original/);
  const restore = await draft(ctx);
  assert.equal(restore.stop, "");
  assert.match(restore.plan.diff, /missing/);
  assert.match(await apply.fn(restore, ctx), /declined/);
  assert.match(await apply.fn({ ...restore, approve: true }, ctx), /Written/);
  assert.equal(await readFile(pathOf(raw), "utf8"), first.incoming[raw]);
});

test("folder input filters unsupported files, preserves name collisions and rejects generated input", async t => {
  const { ctx, pathOf } = await fixture(t);
  for (const [path, content] of [["a/test.md","A"],["b/test.md","B"],["b/image.png","X"],["b/.secret.txt","hidden"]]) {
    await ctx.fs.write({ path, content });
  }
  const r = await readWiki.fn({ folders: [pathOf("a"), pathOf("b")] }, ctx);
  assert.deepEqual(r.incoming, { "raw/test.md": "A", "raw/test-2.md": "B" });
  await assert.rejects(readWiki.fn({ folders: [ctx.workDir] }, ctx), /generated wiki/);
  await assert.rejects(readWiki.fn({ files: [pathOf("b/image.png")] }, ctx), /UTF-8/);
  await symlink(pathOf("a"), pathOf("wiki"));
  await assert.rejects(project(ctx), /symbolic link/);
});

test("manual edits need approval; editing while a decision is open invalidates it", async t => {
  const { ctx, pathOf } = await fixture(t);
  await apply.fn(await draft(ctx), ctx);
  const path = pathOf("wiki/topic.md");
  await writeFile(path, "Interview notes");
  const edit = await draft(ctx, "Correction");
  assert.match(edit.plan.diff, /-Interview notes/);
  assert.match(await apply.fn(edit, ctx), /declined/);
  await writeFile(path, "Further notes");
  assert.match(await apply.fn({ ...edit, approve: true }, ctx), /changed during review/);
  assert.equal(await readFile(path,"utf8"), "Further notes");
  await unlink(path);
  const restore = await draft(ctx, "Correction");
  assert.match(restore.plan.diff, /missing/);
  assert.match(await apply.fn({ ...restore, approve: true }, ctx), /Written/);
});

test("a fresh Store separates registration of existing files from revision", async t => {
  const { ctx, checksums } = await fixture(t);
  await apply.fn(await draft(ctx), ctx);
  const before = await project(ctx);
  checksums.clear();
  const next = await draft(ctx, "Second observation");
  assert.ok(next.plan.adopt.includes("wiki/topic.md"));
  assert.match(await apply.fn(next, ctx), /unmanaged/);
  assert.equal(checksums.size, 0);
  assert.match(await apply.fn({ ...next, register: true }, ctx), /declined/);
  assert.equal(checksums.get(key("wiki/topic.md")), digest(before["wiki/topic.md"]));
  assert.deepEqual(await project(ctx), before);
});

test("a recognized legacy answer still requires approval of its proposed question", async t => {
  const { ctx, checksums } = await fixture(t);
  await apply.fn(await draft(ctx), ctx);
  const path = "wiki/answer-123456789abc.md";
  const legacy = "# Old\nPrevious answer";
  await ctx.fs.write({ path, content: legacy });
  checksums.set(key(path), digest(legacy));
  const edit = await draft(ctx, "New evidence");
  const cite = `[Evidence](../${edit.selected[0]})`;
  edit.pages[path] = `# Old\nNew answer ${cite}\n\n## Original question\n\n> When?\n\n## Decision history\n\n- Now ${cite}`;
  edit.plan = await plan.fn(edit, ctx);
  assert.match(edit.plan.diff, /Confirm the proposed question/);
  assert.match(await apply.fn(edit, ctx), /declined/);
  assert.deepEqual(await project(ctx), edit.before);
  assert.match(await apply.fn({ ...edit, approve: true }, ctx), /Written/);
  assert.equal((await project(ctx))[path], edit.pages[path]);

  const next = await draft(ctx, "Another revision");
  next.pages[path] = edit.pages[path].replace("New answer", "Updated answer");
  next.plan = await plan.fn(next, ctx);
  assert.match(next.plan.diff, /Check the time scope/);
  assert.match(await apply.fn(next, ctx), /declined/);
  assert.deepEqual(await project(ctx), next.before);
});

test("ingest reviews changes to a historical answer without slowing a current-only revision", async t => {
  const { ctx, checksums } = await fixture(t);
  const initial = await draft(ctx, "Spring 83, autumn 101");
  await apply.fn(initial, ctx);
  const originals = await project(ctx);
  const cite = `[Survey](../${initial.selected[0]})`;
  const answer = { support: "complete", open: "", markdown: `# Survey\n101 − 83 = 18. ${cite}`, change: `+18. ${cite}` };
  const latest = preview(originals, "How many more responses?", { ...answer, scope: "current" });
  const first = preview(originals, "According to the first release?", { ...answer, scope: "historical" });
  for (const { path, message } of [latest, first]) {
    await ctx.fs.write({ path, content: message });
    checksums.set(key(path), digest(message));
  }
  const edit = await draft(ctx, "Autumn 91 after removing ten duplicates.");
  const source = `[Correction](../${edit.selected[0]})`;
  const change = path => ({
    path, lines: ["# Survey", `91 − 83 = 8. ${cite} ${source}`],
    change: `+18 to +8 after removing ten duplicates. ${source}`,
  });
  const both = updateAnswers(edit.before, { updates: [change(latest.path), change(first.path)], unchanged: [] });
  const proposal = await plan.fn({ ...edit, pages: { ...edit.pages, ...both.pages } }, ctx);
  assert.match(proposal.diff, /According to the first release\?/);
  assert.match(proposal.diff, /Historical cutoff/);
  assert.match(proposal.diff, /-101 − 83 = 18/);
  assert.match(proposal.diff, /\+91 − 83 = 8/);
  const prior = new Map(checksums);
  assert.match(await apply.fn({ ...edit, plan: proposal }, ctx), /declined/);
  assert.deepEqual(await project(ctx), edit.before);
  assert.deepEqual(checksums, prior);

  const current = updateAnswers(edit.before, { updates: [change(latest.path)], unchanged: [first.path] });
  const corrected = await plan.fn({ ...edit, pages: { ...edit.pages, ...current.pages } }, ctx);
  assert.equal(corrected.diff, "");
  assert.match(await apply.fn({ ...edit, plan: corrected }, ctx), /Written/);
  const final = await project(ctx);
  assert.equal(final[first.path], first.message);
  assert.match(sections(final[latest.path]).history, /18.*\n.*\+8/);
  assert.match(final["wiki/index.md"], /Current evidence\n+- \[Survey\].*91 − 83 = 8/);
  assert.match(final["wiki/index.md"], /Historical cutoff\n+- \[Survey\].*101 − 83 = 18/);

  const archive = await draft(ctx, "First release appendix. All responses were collected by phone.");
  const appendix = `[Appendix](../${archive.selected[0]})`;
  const supplement = updateAnswers(archive.before, {
    unchanged: [latest.path],
    updates: [{ path: first.path, lines: [answer.markdown, `Phone survey. ${appendix}`],
      change: `Method clarified by first release ${appendix}` }],
  });
  const accepted = await plan.fn({ ...archive, pages: { ...archive.pages, ...supplement.pages } }, ctx);
  assert.match(accepted.diff, /Historical cutoff/);
  assert.match(await apply.fn({ ...archive, plan: accepted, approve: true }, ctx), /Written/);
  assert.match((await project(ctx))[first.path], /101 − 83 = 18.*\nPhone survey/);
});

test("a failed checksum write leaves an unowned page and an incomplete integration", async t => {
  const { ctx } = await fixture(t);
  const set = ctx.storage.set;
  ctx.storage.set = async (k, ...args) => {
    if (k === key("wiki/topic.md")) throw Error("Interrupted");
    await set(k, ...args);
  };
  await assert.rejects(apply.fn(await draft(ctx), ctx), /Interrupted/);
  ctx.storage.set = set;
  const next = await draft(ctx);
  assert.equal(next.stop, "");
  assert.ok(next.plan.adopt.includes("wiki/topic.md"));
  assert.match(await apply.fn({ ...next, register: true }, ctx), /Written/);
});

test("check local links, citations, index coverage and unsafe drafts", () => {
  assert.deepEqual(links("wiki/a.md", "`[skip](x)` [raw](../raw/a%20b.txt#p)"), ["raw/a b.txt"]);
  const pages = { "wiki/a.md": "[missing](b.md)", "../notes.md": "bad" };
  const errors = checkPages({}, {}, pages, []);
  for (const pattern of [/Invalid article/, /Unknown target/, /No source/]) assert.match(errors.join(), pattern);
  const report = issues(pages).join();
  for (const pattern of [/Broken/, /Unlisted/, /Orphan/]) assert.match(report, pattern);
});

test("lint distinguishes a history reference from evidence for the current answer", async t => {
  const { ctx } = await fixture(t);
  const input = await draft(ctx);
  await apply.fn(input, ctx);
  const path = "wiki/answer-abcdef123456.md";
  const history = `## Original question\n\n> Difference?\n\n**Current evidence**\n\n## Decision history\n\n- [Original](../${input.selected[0]})`;
  await ctx.fs.write({ path, content: `# Survey\n\n91\n\n${history}` });
  const report = await readWiki.fn({}, { ...ctx, entryId: "lint" });
  assert.ok(report.findings.includes(`No direct source in answer body: ${path}`));
  const errors = checkPages({}, {}, { [path]: report.before[path] }, []);
  assert.ok(errors.includes(`No source link: ${path}`));
  const titleOnly = `# [Survey](../${input.selected[0]})\n\n${history}`;
  assert.ok(issues({ [path]: titleOnly }).includes(`No direct source in answer body: ${path}`));
});

test("a revision cannot borrow a previous history entry's source", () => {
  const path = "wiki/answer-abcdef123456.md";
  const page = "# Survey\n91 [Survey](../raw/a.md)\n## Original question\n> Count?\n**Current evidence**\n## Decision history\n- 101 [Survey](../raw/a.md)\n- Corrected to 91.";
  const findings = issues({ [path]: page });
  assert.ok(findings.includes(`No direct source in history entry 2: ${path}`));
  assert.ok(!findings.some(s => s.includes("entry 1:")));
});

test("a Markdown image does not count as a readable source in an article or source note", () => {
  const raw = "raw/survey.txt";
  const pages = {
    [summaryPath(raw)]: `# Survey\n\n![source](../../${raw})`,
    "wiki/topic.md": `# Topic\n\n![source](../${raw})`,
  };
  const errors = checkPages({}, { [raw]: "101" }, pages, [raw]);
  assert.ok(errors.includes(`Missing summary for ${raw}`));
  assert.ok(errors.includes("No source link: wiki/topic.md"));
  assert.ok(issues(pages).includes("No direct source: wiki/topic.md"));
});

test("index uses a complete opening sentence, including long corrections", () => {
  const sentence = `修订：${"依据".repeat(95)}，已撤回。`;
  const page = `# 标题\n\n**${sentence}细节另见原件。**`;
  const index = makeIndex({ "wiki/test.md": page });
  assert.ok(index.includes(sentence));
  assert.ok(!index.includes("细节"));
  assert.ok(!index.includes("**"));
});
