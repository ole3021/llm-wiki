import test from "node:test";
import assert from "node:assert/strict";
import { answerPath, preview, sections, updateAnswers } from "../src/answers.ts";
import { makeIndex } from "../src/links.ts";
import { checkPages } from "../codes/revise.ts";

const originals = { "raw/a.md": "Initial estimate", "raw/b.md": "Correction" };
const question = "两期相差多少？";
const initial = {
  support: "complete", scope: "current", open: "",
  markdown: "# 两期差值\n\n快 1.4 个百分点。[初估](../raw/a.md)",
  change: "7 月：快 1.4 个百分点。[初估](../raw/a.md)",
};
const first = preview(originals, question, initial);
const path = first.path;
const before = { ...originals, [path]: first.message };
const correction = {
  path, lines: ["# 全年综述", "快 1.6 个百分点。[修订](../raw/b.md)"],
  change: "8 月：因二估上修，差值从 1.4 扩大至 1.6。[修订](../raw/b.md)",
};

test("a cited partial answer shows both the approved prompt and the unresolved part", () => {
  const prompt = "When will they return?\nWhat is the backup plan?";
  const partial = { support: "partial", scope: "current", open: "Emergency arrangements remain unknown.",
    markdown: "# Return\nScheduled for June. [Plan](../raw/a.md)", change: "June target. [Plan](../raw/a.md)" };
  const p = preview(originals, prompt, partial);
  assert.equal(p.offer, true);
  assert.match(p.message, /Open questions\n\nEmergency arrangements/);
  assert.match(p.message, /> When will they return\?\n> What is the backup plan\?/);
  assert.equal(preview(originals, prompt, { ...partial, open: "" }).offer, false);
  assert.equal(preview(originals, prompt, { ...partial, support: "none" }).offer, false);
});

test("body and initial history need independent, resolvable original links", () => {
  for (const bad of [{ markdown: "# Title\nMissing" }, { change: "[Broken](no.md)" },
    { change: "[Missing](../raw/missing.md)" }, { markdown: initial.markdown + "\n## 原问题\nnew" }]) {
    assert.equal(preview(originals, question, { ...initial, ...bad }).offer, false);
  }
  assert.equal(preview(before, question, { ...initial, markdown: "# Title\nMissing", change: "" }).offer, false);
});

test("the claim itself needs a readable source outside its title, open questions and history", () => {
  for (const patch of [
    { markdown: "# [Survey](../raw/a.md)\n\n101" },
    { markdown: "# Survey\n\n101 ![Survey](../raw/a.md)" },
    { markdown: "# Survey\n\n101 [](../raw/a.md)" },
    { markdown: "# Survey\n\n101", support: "partial", open: "Check [Survey](../raw/a.md)" },
    { change: "101 ![Survey](../raw/a.md)" },
  ]) {
    const result = preview(originals, question, { ...initial, ...patch });
    assert.equal(result.offer, false);
    assert.match(result.message, /Missing direct source/);
  }
  const update = { ...correction, lines: ["# Survey", "91", "## Open questions", "[Check](../raw/b.md)"] };
  assert.match(updateAnswers(before, { updates: [update], unchanged: [] }).problems.join(), /Missing direct source/);
});

test("a missing baseline citation can be recovered from the opening and the body's actual sources", () => {
  const markdown = "# 两期差值\n\n快 1.4 个百分点。\n\n[初估](../raw/a.md) [说明](../raw/b.md)";
  for (const change of ["", "Unsupported claim: 9 points."]) {
    const restored = preview(originals, question, { ...initial, markdown, change });
    assert.equal(restored.offer, true);
    const { history } = sections(restored.message);
    assert.match(history, /快 1\.4 个百分点。.*正文所引原件.*raw\/a\.md.*raw\/b\.md/);
    assert.doesNotMatch(history, /Unsupported/);
  }
  for (const body of ["# Title\nMissing", markdown.replace("a.md", "unknown.md")]) {
    assert.equal(preview(originals, question, { ...initial, markdown: body, change: "" }).offer, false);
  }
});

test("scope comes from the confirmed question even on a repeated query", () => {
  const historical = preview(originals, question, { ...initial, scope: "historical" });
  assert.equal(sections(historical.message).scope, "historical");
  assert.equal(sections(first.message).scope, "current");
  const again = preview({ ...before, [path]: historical.message }, question, initial);
  assert.equal(sections(again.message).scope, "historical");
  const changed = preview({ ...before, [path]: historical.message }, question,
    { ...initial, markdown: correction.lines.join("\n") });
  assert.equal(changed.offer, false);
  assert.match(changed.message, /different time scope/);
});

test("revisions preserve the title, question and earlier history across re-saving", () => {
  const result = updateAnswers(before, { updates: [correction], unchanged: [] });
  assert.deepEqual(result.problems, []);
  const page = result.pages[path];
  assert.match(page, /^# 两期差值\n快 1.6/);
  assert.equal(sections(page).question, sections(first.message).question);
  assert.equal(sections(page).history, sections(first.message).history + "\n- " + correction.change);
  assert.match(makeIndex(result.pages), /两期差值.*快 1.6/);
  assert.deepEqual(checkPages(before, {}, result.pages, []), []);
  for (const change of ["", correction.change, "Same facts, new wording. [Original](../raw/b.md)"]) {
    const again = preview({ ...before, ...result.pages }, question, { ...initial, change, markdown: correction.lines.join("\n") });
    assert.equal(again.offer, true);
    assert.equal(again.message, page);
  }
});

test("only affected answers change; each saved answer must be accounted for exactly once", () => {
  const historical = preview(originals, "按七月公告，两期相差多少？", { ...initial, scope: "historical" });
  const other = historical.path;
  const two = { ...before, [other]: historical.message };
  const valid = updateAnswers(two, { updates: [correction], unchanged: [other] });
  assert.deepEqual(valid.problems, []);
  assert.deepEqual(Object.keys(valid.pages), [path]);
  for (const unchanged of [[], [other, other], [path, other], [other, "wiki/topic.md"]]) {
    assert.ok(updateAnswers(two, { updates: [correction], unchanged }).problems.length);
  }
  const bad = updateAnswers(before, { updates: [{ ...correction, change: "No support" }], unchanged: [] });
  assert.ok(bad.problems.length);
});

test("a comparison can return to the initial difference without losing the intervening revision", () => {
  const revised = updateAnswers(before, { updates: [correction], unchanged: [] });
  const later = { ...before, ...revised.pages, "raw/c.md": "Revised baseline" };
  const change = "9 月：第一期上修，差值回到 1.4。[年度更新](../raw/c.md)";
  const next = updateAnswers(later, {
    unchanged: [],
    updates: [{ path, change, lines: ["# 两期差值", "3.0 − 1.6 = 1.4 个百分点。[年度更新](../raw/c.md)"] }],
  });
  assert.deepEqual(next.problems, []);
  assert.deepEqual(sections(next.pages[path]).history.split("\n").slice(2),
    [initial.change, correction.change, change].map(entry => `- ${entry}`));
  const unrelated = updateAnswers({ ...later, ...next.pages }, { unchanged: [path], updates: [] });
  assert.deepEqual(unrelated.pages, {});
  assert.deepEqual(unrelated.problems, []);
});

test("an update cannot borrow the historical citation or supply replacement question sections", () => {
  for (const lines of [
    ["# Title", "Missing evidence"],
    [...correction.lines, "## Original question", "> A different comparison"],
    [...correction.lines, "## 判断变化", "- Omit the first estimate"],
  ]) {
    const result = updateAnswers(before, { updates: [{ ...correction, lines }], unchanged: [] });
    assert.ok(result.problems.length);
  }
  const broken = { ...correction, change: "Correction. [Evidence](../raw/not-here.md)" };
  const draft = updateAnswers(before, { updates: [broken], unchanged: [] });
  assert.match(checkPages(before, {}, draft.pages, []).join("\n"), /Unknown target.*not-here/);
});

test("a legacy answer needs a proposed question, without inventing earlier history", () => {
  const old = { ...originals, [path]: initial.markdown };
  assert.ok(updateAnswers(old, { updates: [correction], unchanged: [] }).problems.length);
  const result = updateAnswers(old, { updates: [{ ...correction, recoveredQuestion: question, recoveredScope: "current" }], unchanged: [] });
  assert.deepEqual(result.problems, []);
  assert.match(sections(result.pages[path]).question, /两期相差多少/);
  assert.doesNotMatch(sections(result.pages[path]).history, /7 月/);
});
