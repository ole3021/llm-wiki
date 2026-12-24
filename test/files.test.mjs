import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, lstat, readdir, rm, symlink, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join, dirname } from "node:path";
import { readWiki, readSource, summaryPath } from "../codes/read.ts";
import { plan, apply, checkPages } from "../codes/revise.ts";
import { digest, key, project } from "../src/files.ts";
import { links, issues, makeIndex } from "../src/links.ts";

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
  assert.match(await apply.fn(input, ctx), /Written/);
  const files = await project(ctx);
  assert.equal(files[input.selected[0]], "  First observation\n");
  assert.deepEqual(issues(files), []);
  const next = JSON.parse((await readWiki.fn({ prompt: "Correction" }, ctx)).prompt);
  assert.deepEqual(next.citedBy[input.selected[0]].sort(), Object.keys(input.pages).sort());
  assert.match((await readWiki.fn({ prompt: "  First observation\n" }, ctx)).stop, /Already integrated/);
  assert.equal(await readSource.fn({ path: "../private.txt", offset: 0 }, ctx), "Unavailable");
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

test("index uses a complete opening sentence, including long corrections", () => {
  const sentence = `修订：${"依据".repeat(95)}，已撤回。`;
  const page = `# 标题\n\n**${sentence}细节另见原件。**`;
  const index = makeIndex({ "wiki/test.md": page });
  assert.ok(index.includes(sentence));
  assert.ok(!index.includes("细节"));
  assert.ok(!index.includes("**"));
});
