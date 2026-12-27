# LLM Wiki

Build a Markdown wiki from a small collection of local sources. Open `wiki/index.md`
to read the current conclusions, follow links to the originals and see why an
earlier answer changed. The design follows [Andrej Karpathy's LLM Wiki](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f).

Suppose a survey reports **18 more responses** in autumn than in spring.
An audit later finds ten duplicates. You want the corrected comparison of
**8 more** and a record of why the original release said 18. The example
below walks through both questions with sample data.

## Set up a research project

Use macOS or Linux, Node.js 26.4+ and the [Intloom CLI](https://intloom.ai/docs/guide/install).
These commands use Intloom 0.9.0 with Loom protocol 0.8. All three operations
need a **default** model with tool support. Only use sources you can share
with that provider. Model calls may incur charges.

With Intloom 0.8.4, append `--wait` to each `intloom run` command.
Intloom 0.9 waits by default and no longer accepts that flag.

Start in an empty directory. The CLI may install the scoped npm package
globally if it is missing. To try unreleased changes, use the
[local build](#local-development-and-releases) instead.

```sh
intloom --version
mkdir research
intloom project init research
intloom project add @ole3021/llm-wiki --project research --confirm
intloom project status --project research
```

If the status reports a missing model, open `intloom ./research`, choose an
operation and press `m` in Run Setup to [configure a model](https://intloom.ai/docs/guide/models).
Check the project status again before continuing. You can also use this
workspace for the operations below. Press `a` on a pending question, use
Page Up and Page Down to read the whole preview, then select your answer.
Use the source fields for files and folders. Separate Run attachments do
not populate these fields.

Use a separate project directory for each subject. The unscoped npm package
`llm-wiki` is a different project. If you used a local build under that name,
back up the project and review registration of existing pages when switching.
Intloom keeps separate Stores for different package names.

## Compare two reports

Stay in the same directory. Create two short source files and add them together.

```sh
printf '%s\n' 'The spring survey recorded 83 responses.' > spring.md
printf '%s\n' 'The first autumn release reported 101 responses.' > autumn.md
intloom run --package @ole3021/llm-wiki --project research --entry ingest --file spring.md --file autumn.md --prompt "Compare the response counts."
```

Open `research/wiki/index.md` and follow a topic to the originals under
`research/raw/`. Check that 101 − 83 = 18. Ask the two questions separately.
For each, review the preview and confirm saving only if the answer, sources
and time scope are correct.

```sh
intloom run --package @ole3021/llm-wiki --project research --entry query --prompt "How many more survey responses did autumn have than spring?"
intloom run --package @ole3021/llm-wiki --project research --entry query --prompt "How many more responses did autumn have than spring according to the first release only?"
```

## Add a correction

Keep both originals and ingest the correction as a third document.

```sh
printf '%s\n' 'Correction to the autumn survey. The first release included 10 duplicate responses. The revised count is 91.' > correction.md
intloom run --package @ole3021/llm-wiki --project research --entry ingest --file correction.md
intloom run --package @ole3021/llm-wiki --project research --entry lint
```

If a revision would change a saved historical answer, review the original
question and the proposed changes. Only accept evidence within the cutoff.
Declining keeps the entire revision out of the wiki. You can try again with
the same file and use `--prompt` to clarify the time boundary.

Reopen the index. Under **Current evidence**, check for 91 − 83 = 8 and a
history entry explaining the correction. Under **Historical cutoff**, the
first release should still give 101 − 83 = 18. Inspect both answers and their
links yourself. If the figures disagree with the originals, check
`research/wiki/log.md` and the review findings before relying on the result.

## Use your own material

- **Ingest** copies UTF-8 `.md`, `.markdown`, `.txt`, `.csv` and `.tsv` files
  to `raw/`. Repeat `--file` or use `--folder` for recursive input. Folder
  scans skip hidden entries, symlinks, `node_modules` and other extensions.
  With `--file` or `--folder` the prompt sets the focus. Alone it is saved as
  source text. Identical input at the same name is reused. Different content gets
  a suffix. A renamed source can still be related to earlier evidence.
- **Query** previews the question, answer and decision history with links
  relative to `wiki/`. The question itself will be visible in the project.
  A partial answer can be saved when it names the open questions and links
  to an original in the answer body. A citation only in the title, open
  questions or history is insufficient. A new answer that changes the saved
  time scope is withheld. Ask a separate question to use a different cutoff.
  An image embed cannot serve as a citation. Declining leaves the
  project untouched.
- **Lint** reports local Markdown link and index problems, then gives a model
  review of claims, gaps, contradictions and whether saved answers still
  address their questions. It leaves files untouched. Local checks look for
  citations separately in each answer body and each decision history entry.
  Link checks cover target files, excluding fragments and remote content.
  A working link alone cannot establish that a claim is true.

In Intloom 0.9, `run --json` exits with code 3 for a pending question. Read
`result.questions` and the preview in `question.context`. Run
`intloom answer QUESTION_ID --yes` or `--no`, then
`intloom wait RUN_ID --json`. A second question may follow. Check the returned
message and file receipts. A completed Run can withhold a draft.

## Revisit a question

Open a saved answer from the index after adding a correction. Its opening
should still give the requested comparison. Check the figures against the
cited sources. The history below the original
question records the initial judgment and material changes. Broader updates
belong on the topic page. If the initial history note lacks a citation, the
preview uses the answer's opening and lists the originals cited in the body.
Check the time scope shown with the question before
saving. “Current evidence” follows revisions to the period you asked about.
“Historical cutoff” keeps the figures from the release you specified. If the
scope is wrong, decline and clarify the question.

Each ingest with saved answers includes a separate model review. It can
miss a change or suggest an unnecessary update. Saving the exact same
prompt again uses the same file and retains the question and prior history.
Only ingest adds entries after the initial judgment.
Different wording may create another page. Keep the question and history
headings intact. For answers from earlier versions without these sections,
review the proposed question and baseline before accepting a replacement.
Earlier versions of the full text cannot be reconstructed from the history.

## Editing, recovery and privacy

Keep originals unchanged. If a previously recorded original changes or
disappears, the operation names the affected path and stops before calling
the model or writing files. Set the edits aside and restore the exact original
from backup. You can also ingest an exact copy of a missing original at the
same name and review the restoration. Ingest corrections separately. These
checks use the current project's Store. They cannot authenticate a copy
that has no recorded checksum.

Customize `SCHEMA.md` for editorial conventions.
The Loom maintains source notes, topics and saved answers, rebuilds the index
from article openings and appends to the log. It can revise major conclusions
automatically. Keep personal notes outside `wiki/` if they should stay private.

The shared Loom Store records SHA-256 checksums by relative path. If a page has
changed or needs restoration, review the proposed diff. Registration recognizes
existing versions for future maintenance. Replacing them in the same Run requires
a separate decision. Declining a revision keeps the project files as they were.
If a file changes during review, start again. Work on one revision at a time.
Writes span multiple files. An interruption can leave a partial result. Inspect
receipts, run lint and resubmit the input. Keep backups for version history.

All three operations can send the project conventions, wiki articles, log and
source material to your configured model. Intloom Run history can also contain
inputs, drafts and responses. Use a small collection that fits your model's
context and output limits. Large existing sources are excerpted with a read
tool for additional text. Review generated Markdown before trusting or sharing
it. No web fetching, PDF extraction or background synchronization is included.

To move the knowledge, copy `raw/`, `wiki/` and `SCHEMA.md`. They remain
readable without Intloom. To continue editing, initialize the new project,
add the build again and configure the model if needed. A different project
root or Intloom data directory requires fresh confirmation for existing pages.

## Local development and releases

From this checkout, use Bun and the development CLI with a separate test project:

```sh
bun install --frozen-lockfile
bun run test
intloom-dev loom inspect --json
intloom-dev loom build --json
intloom-dev loom info ./dist --json
mkdir -p ../wiki-test
intloom-dev project init ../wiki-test
intloom-dev project add ./dist --project ../wiki-test --confirm
```

Keep `dist/` available. Run the examples with `intloom-dev` and
`--project ../wiki-test`. Configure the model in the same CLI. Check a saved answer
after ingesting a correction, then run `lint` before opening a pull request.

To release, bump `version` in `package.json` in the pull request. On a push
to `main`, GitHub Actions runs the unit tests, builds the Loom and publishes
only `dist/` to npm. An already published version is skipped.

The npm package trusts `publish.yml` in `ole3021/llm-wiki` through GitHub
Actions OIDC. No npm token is required. If you rename the workflow file,
update the [trusted publisher](https://docs.npmjs.com/trusted-publishers/)
on npm before releasing the next version.
