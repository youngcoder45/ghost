# Issue forms, several pull request templates, and templates over GraphQL

Finishes Ghost issue #28 (roadmap item 14, "Issue and pull request templates").

## Intent

Ghost hosts two kinds of repository: ones imported from GitHub, and Ghost's own projects. An imported repository must keep behaving the way it did on GitHub: the same template files work, the same links work, the issue an issue form files reads the same, and `gh issue create` / `gh pr create` offer the same templates. Ghost's own projects get the same features, and Ghost may go further than GitHub where GitHub is thin, as long as nothing an imported repository relies on changes.

The first pass of #28 (uncommitted on `main` at the time of writing) added Markdown issue templates, a chooser on New issue, `config.yml` (blank issues, contact links) and a single pull request template. It left out issue forms (YAML) and several pull request templates. This design covers those, plus the GraphQL fields gh needs, which the first pass also lacked.

## Goals

1. YAML issue forms in the issue template directory render as structured forms on New issue and produce the same Markdown body GitHub produces.
2. A `PULL_REQUEST_TEMPLATE/` directory offers several pull request templates, chosen by `?template=` as on GitHub and by a picker Ghost adds.
3. `gh issue create` and `gh pr create` (without `--body`) offer the repository's templates, through GraphQL `Repository.issueTemplates`, `pullRequestTemplates`, `contactLinks` and `isBlankIssuesEnabled`.
4. URL prefill works as on GitHub: `?title=`, `?labels=`, `?assignees=`, `?body=` (Markdown templates and blank issues), and `?<field id>=` (forms) on New issue; `?title=`, `?body=`, `?template=` on New pull request.
5. A broken template file is left out of the chooser, and its errors are shown, pinned to lines, when the file is opened in the code browser, the way CODEOWNERS errors are today.
6. Every file touched, including the first pass's, complies with `docs/code-standards.md`.

## Non-goals

- Server-side enforcement of a form's required fields. Decided: browser only, as on GitHub. REST, GraphQL and gh must keep accepting any issue body, so a server check would only bind Ghost's own page while looking stricter than it is.
- `labels`, `assignees` and `milestone` URL parameters on New pull request. Ghost's pull request form has none of those fields; adding them is a separate feature.
- Form `projects` and `type` keys. Ghost has neither projects nor issue types; the keys are accepted and ignored. GitHub likewise ignores `projects` for people who cannot add to the project.
- Issue forms over GraphQL. GitHub's `issueTemplates` lists Markdown templates only, and gh does not render forms; Ghost matches.

## Anti-goals

- An issue filed through a form on Ghost must not read differently from one filed through the same form on GitHub. Byte-for-byte Markdown parity is the point.
- A typo in a template must not make it silently disappear with no way to find out why.
- Template reading must not be implemented twice (rule 1): the chooser, the form, the code browser errors and GraphQL all read templates through one loader.

## Constraints

- `docs/code-standards.md`, in full, for every file touched. In particular: services hold `@Injectable` classes and pure code lives in `lib/` (rule 6); controllers and resolvers pass values to services (rule 12); no one-or-two-line helpers (rule 13); no wrapped strings or comments (rule 5); every branch reached in tests (rule 7); one component family per `.tsx` file (rule 8); suspended boundaries have skeletons (rule 10).
- Templates are read from the default branch, as on GitHub.
- The GraphQL schema is checked against GitHub's by `apps/api/src/github/graphql/schema-conformance.spec.ts`; new fields must conform.
- The project pins bun 1.4.4. Lockfile changes are kept to the lines a change needs.

## Approaches considered

- **A. The API reads and checks forms; the page draws them and writes the Markdown.** Chosen. The API parses each `.yml` with `yaml` and validates it with zod (both already API dependencies). Valid forms are returned as typed fields; invalid ones become line-numbered errors served to the code browser. The web draws the form from the typed fields and a tested web module turns answers into GitHub's Markdown. One reader of templates serves the chooser, the code browser and GraphQL.
- **B. The page parses the raw YAML.** Rejected: the chooser and the code browser still need the API to know which files are broken, so validation would exist twice or move awkwardly into the web app.
- **C. The API also writes the Markdown.** Rejected: an extra round trip, Markdown generation moved off the page that was chosen to own it, and the issue body is still free text over REST and gh, so it is server work without server enforcement.

## Decided behaviour

### Issue forms

**Where they come from.** The issue template directory already chosen by the first pass (`.ghost/ISSUE_TEMPLATE` else `.github/ISSUE_TEMPLATE`, only the first present counting). Files ending `.yml` or `.yaml`, other than `config.yml` / `config.yaml`, are forms.

**Schema (GitHub's issue form syntax).**

Top level:

| Key                | Required | Notes                                                                    |
| ------------------ | -------- | ------------------------------------------------------------------------ |
| `name`             | yes      | non-empty string; shown in the chooser                                   |
| `description`      | yes      | non-empty string; shown in the chooser                                   |
| `body`             | yes      | non-empty array of elements; at least one element that is not `markdown` |
| `title`            | no       | string the new issue's title starts with                                 |
| `labels`           | no       | list, or one comma-separated string                                      |
| `assignees`        | no       | list, or one comma-separated string; a leading `@` is dropped            |
| `projects`, `type` | no       | accepted and ignored                                                     |

Elements (`type` selects which):

| `type`       | `attributes`                                                                                                                                | `validations.required`                   | `id`        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ----------- |
| `markdown`   | `value` (required, non-empty)                                                                                                               | not allowed                              | not allowed |
| `input`      | `label` (required), `description`, `placeholder`, `value`                                                                                   | allowed                                  | optional    |
| `textarea`   | `label` (required), `description`, `placeholder`, `value`, `render`                                                                         | allowed                                  | optional    |
| `dropdown`   | `label` (required), `description`, `options` (required: non-empty, unique, none named `None`), `multiple`, `default` (index into `options`) | allowed                                  | optional    |
| `checkboxes` | `label` (required), `description`, `options` (required: each `{ label, required? }`)                                                        | not allowed at element level; per option | optional    |

An `id` is letters, digits, `-` and `_`, unique within the form. Labels are unique within the form. Unknown top-level keys, unknown element types and unknown attributes are errors, as on GitHub.

**On the page.** Forms sit in the existing chooser with the Markdown templates, sorted by file name, showing `name` and `description`. "Get started" opens `?template=<file>`. Each element becomes a field in file order: `markdown` renders as Markdown text; `input` a one-line text box; `textarea` the existing Markdown editor, or a plain monospace text box when `render` is set; `dropdown` a select, multi-select when `multiple`; `checkboxes` a checkbox list. Labels, descriptions, placeholders and default values come from the file. Required fields are marked and checked in the browser before submitting. The form's `title`, `labels` and `assignees` fill the title and sidebar the way Markdown templates do today (labels and assignees filtered by the API to ones that exist, as in the first pass). A single dropdown that is not required offers a "None" choice first, as on GitHub.

**The body it writes (must match GitHub).** For each element other than `markdown`, in order:

```
### <label>

<answer>
```

joined by a blank line, where `<answer>` is:

- `input` / `textarea`: the text, trimmed; inside a fence ` ```<render> ` … ` ``` ` when `render` is set and the text is not empty.
- `dropdown`: the chosen option, or the chosen options joined with `, ` when `multiple`.
- `checkboxes`: one line per option, `- [X] <label>` when ticked and `- [ ] <label>` when not.
- `_No response_` when an `input`, `textarea` or `dropdown` is left empty.

The web module that builds this is tested against fixtures copied from issues GitHub filed through forms.

**URL prefill.** `?title=`, `?labels=` (comma-separated), `?assignees=` (comma-separated) and `?<id>=` for `input` and `textarea` elements. Prefilled labels and assignees are added to the template's own.

### Markdown templates and blank issues

`?title=`, `?labels=`, `?assignees=` and `?body=` prefill as on GitHub. `?body=` applies to a Markdown template or a blank issue, never a form.

### Broken template files

Which files are checked, and reported when broken:

- Only files in the issue template directory that counts (the first of `.ghost/ISSUE_TEMPLATE`, `.github/ISSUE_TEMPLATE` present), and only the pull request template files that count (the default template and the first `PULL_REQUEST_TEMPLATE/` directory). A file in a directory that does not count is not reported, as CODEOWNERS only reports the file in effect.
- In the issue template directory: every `.md` file, every `.yml` / `.yaml` form, and `config.yml` / `config.yaml`. A `config.yml` that does not parse, or has an unknown key, or a contact link without a `name` or with a URL that is not http(s), is reported; the config still falls back as it does today (blank issues on, bad links dropped). A `.md` file without front matter is reported as not being a template, so a stray file is visible rather than silently missing. _(My call, from the anti-goal; it can show a banner on an imported repository's file GitHub ignored, a rare case.)_
- Pull request templates are plain Markdown and have nothing to validate.
- Files with other extensions, binary files and files over the 1 MB render limit are not templates and are not reported.

The loader returns, for each file it looked at, either the parsed template or its errors, so the chooser, GraphQL and the error endpoint read one result.

A form or Markdown template that fails to parse or validate is left out of the chooser and out of GraphQL. A new API endpoint, shaped like `GET /api/repositories/:user/:repo/codeowners`, returns the errors of the template files on a ref: `path`, `line`, `column`, `message`, plus the source line. The code browser shows them on the file's page, pinned to lines, the way `apps/web/src/app/[username]/[repo]/blob/[ref]/[[...path]]/page.tsx` shows CODEOWNERS errors today, visible to anyone who can see the repository. Line numbers come from the `yaml` document's node ranges, so a zod error on `body[2].attributes.options` points at that line. A Markdown template whose front matter is invalid YAML, or lacks `name`, is reported the same way (GitHub also requires `about` for Markdown templates; Ghost keeps the first pass's rule that only `name` is required, so templates that worked keep working).

### Pull request templates

Read from the default branch of the repository the pull request targets:

- The **default template**: the first of the single files the first pass already finds (`PULL_REQUEST_TEMPLATE.md` / `pull_request_template.md` in `.ghost/`, `.github/`, the root, `docs/`).
- The **template directory**: the first `PULL_REQUEST_TEMPLATE/` directory found in the same order of places; its `.md` files, sorted by file name.

New pull request:

- With no `?template=`, the description starts with the default template, or empty.
- `?template=<file>` starts it with that file from the directory. An unknown name falls back to the default.
- `?title=` and `?body=` prefill those fields; `?body=` wins over any template.
- When the directory holds anything, a **Template** picker sits above the description, listing the default (when there is one) and each directory file. Choosing one replaces the description. If the description has been edited away from the template it started with, the page asks before replacing it.

### GraphQL, for gh

`Repository` gains GitHub's fields, built from the same loaders as the web:

- `issueTemplates: [IssueTemplate!]`: Markdown templates only, as on GitHub, each with `name`, `about`, `title`, `body`, `filename`, and `labels` / `assignees` connections of the labels and users that exist.
- `pullRequestTemplates: [PullRequestTemplate!]`: the default template and the directory's files, each with `filename` and `body`.
- `contactLinks: [RepositoryContactLink!]`: `name`, `about`, `url`.
- `isBlankIssuesEnabled: Boolean!`.

Exact shapes follow GitHub's schema as the conformance test reads it. Tests: the GraphQL e2e suite queries the new fields directly, and the gh e2e suite runs `gh issue create --template <name>` and `gh pr create --template <name>` and checks the created issue and pull request carry the template's body. gh resolves `--template` through the same `issueTemplates` / `pullRequestTemplates` queries its interactive prompt uses, so this proves gh reads them without adding a pseudo-terminal native module to the test toolchain. _(My call.)_

### Bringing touched files to standard

Every file this work changes is read whole against `docs/code-standards.md` and fixed, including the first pass's files (for example `isWebUrl` in `apps/api/src/lib/issues/issue-templates.ts` is a one-use helper that rule 13 inlines). This is the user's instruction and is meant literally: a file that is edited is brought fully to standard, pre-existing violations included. Notable cleanups are listed in the pull request description, and each cleanup keeps the file's existing tests green.

Two calls keep that scope honest _(mine)_:

- The template methods move out of `RepositoriesService` into their own `@Injectable` service (it needs the database to filter labels and users, so it is a real service), with its own controller module wiring. `repositories.service.ts` (2,555 lines) then returns to its state on `main` and is not part of this change.
- Generated files are regenerated, never hand-edited, and are exempt: `apps/api/openapi.json` (`bun run openapi`), `apps/web/src/lib/api/v1.d.ts` (`bun run generate` in `apps/web`), and `apps/api/github.schema.gql` (written by Nest's code-first `autoSchemaFile` when the API starts outside production).

## Left to the builder

- File layout under `apps/api/src/lib/` and the web app, within rules 6 and 8.
- Whether `IssueTemplateDTO` becomes a discriminated union of Markdown template and form, or forms get their own list, as long as the chooser keeps one sorted list.
- The exact zod schema and how its issues map to error messages, as long as each message names the problem and the line.
- The React structure of the form fields, reusing existing components (`MarkdownEditor`, `Select`, `Checkbox`, `Field`) per rule 9.
- How the PR template picker asks before replacing an edited description, using the existing dialog components.
- Test fixtures for GitHub's generated Markdown.
