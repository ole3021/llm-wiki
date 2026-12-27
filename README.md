# LLM Wiki

Build a Markdown wiki from a small collection of local sources. Open `wiki/index.md`
to read the current conclusions, follow links to the originals and see why an
earlier answer changed. The design follows [Andrej Karpathy's LLM Wiki](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f).

For example, a survey first reports **18 more responses** in autumn than in
spring. A correction removes ten duplicates. The current answer should now say
**8 more**. Someone researching the original release should still find the
initial difference, the numbers behind it and the reason for the revision.

## Set up a research project

Use macOS or Linux, Node.js 26.4+ and Intloom CLI 0.9.0 for the commands
below. Configure a [default model](https://intloom.ai/docs/guide/models)
with tool support. Use a fresh directory for this example. Each operation can
send the wiki and its originals to that provider.

Initialize a project and enable the published package.

```sh
mkdir wiki-demo
cd wiki-demo
mkdir sources research
cd sources
intloom project init ../research
intloom project add @ole3021/llm-wiki --project ../research --confirm
```

Use a separate project directory for each subject. The unscoped npm package
`llm-wiki` is a different project. If you used a local build under that name,
back up the project and review registration of existing pages when switching.
Intloom keeps separate Stores for different package names.

## Try a comparison and a correction

From the same directory, create two sample sources and ask for a comparison.
Read the preview, check both citations and answer yes if the scope is
**Current evidence** and the answer shows 101 − 83 = 18.

```sh
printf '%s\n' 'Spring survey, initial release. 83 responses.' > spring.md
printf '%s\n' 'Autumn survey, initial release. 101 responses.' > autumn.md
intloom run --package @ole3021/llm-wiki --project ../research --entry ingest --file spring.md --file autumn.md
intloom run --package @ole3021/llm-wiki --project ../research --entry query --prompt "How many more responses did autumn receive than spring?"
```

Optionally ask "Using only the initial release, how many more responses did
autumn receive than spring?" Save it with **Historical cutoff**. Then ingest
the correction as a separate source.

```sh
printf '%s\n' 'Autumn survey correction. Ten duplicate responses were removed from the initial 101. The revised count is 91.' > correction.md
intloom run --package @ole3021/llm-wiki --project ../research --entry ingest --file correction.md
intloom run --package @ole3021/llm-wiki --project ../research --entry lint
```

Open `../research/wiki/index.md` and follow the saved answer. Check that the
current comparison gives 91 − 83 = 8 and cites the correction. Its history
should still explain the initial 18. The historical answer should retain 18.
If a number or citation is wrong, inspect the originals before using the answer.
These are checks on model output, not guaranteed arithmetic.

## Work with your own sources

- **Ingest** copies UTF-8 `.md`, `.markdown`, `.txt`, `.csv` and `.tsv` files
  to `raw/`. Repeat `--file` or use `--folder` for recursive input. Folder
  scans skip hidden entries, symlinks, `node_modules` and other extensions.
  With attachments the prompt sets the focus. Alone it is saved as source
  text. Identical input at the same name is reused; differing content gets
  a suffix. A renamed source can still be related to earlier evidence.
- **Query** previews the question, answer and decision history with links
  relative to `wiki/`. The question itself will be visible in the project.
  A partial answer can be saved when it names the open questions and links
  to an original in the answer body. A citation only in the title, open
  questions or history is insufficient. Use readable links to sources.
  An image embed cannot serve as a citation. Declining leaves the
  project untouched.
- **Lint** reports local Markdown link and index problems, then gives a model
  review of claims, gaps, contradictions and whether saved answers still
  address their questions. It leaves files untouched.
  Link checks cover target files, excluding fragments and remote content.
  A working link alone cannot establish that a claim is true.

In JSON mode a pending question returns exit code 3. Read `result.questions`
and the preview in `question.context`, run `intloom answer QUESTION_ID --yes` or `--no`, then
`intloom wait RUN_ID --json`. A second question may follow. Check the returned
message and file receipts. A completed Run can withhold a draft.

## Revisit a question

Save a comparison, then ingest a correction. Open the same answer from
the index. Its opening should still give the requested comparison. Check
the figures against the cited sources; the history below the original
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
existing versions for future maintenance; replacing them in the same Run requires
a separate decision. Declining a revision keeps the project files as they were.
If a file changes during review, start again. Work on one revision at a time.
Writes span multiple files; interruption can leave a partial result. Inspect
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
