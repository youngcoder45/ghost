# Issue forms, several pull request templates, and templates over GraphQL: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish Ghost issue #28. YAML issue forms render on New issue and write GitHub's Markdown. A `PULL_REQUEST_TEMPLATE/` directory offers several pull request templates. Broken template files show line-pinned errors in the code browser. gh reads templates through GraphQL.

**Architecture:** One pure loader in `apps/api/src/lib/thread-templates/` reads and validates every template file on a ref (YAML via `yaml`, schema via `zod`) and returns parsed templates plus line-numbered errors. One `ThreadTemplatesService` serves it to a REST resource and to a GraphQL resolver. The web draws forms from typed fields, builds the issue body in a tested pure module, and adds a template picker to New pull request.

**Tech Stack:** NestJS 12 + drizzle (API), `yaml` 2.9.1, `zod` 4.5.4, `@nestjs/graphql` code-first, vitest (API), Next.js 16 + react-hook-form + `bun test` (web), base-ui `Combobox`.

**Spec:** `docs/superpowers/specs/2026-11-30-issue-forms-and-pull-request-templates-design.md`. Read it before starting; this plan argues from it.

## Global Constraints

- Every file a task changes is read whole against `docs/code-standards.md` and brought fully into line, pre-existing violations included. Each task ends with that pass. Generated files are exempt: `apps/api/openapi.json` (`bun run openapi` in `apps/api`), `apps/web/src/lib/api/v1.d.ts` (`bun run generate` in `apps/web`), and `apps/api/github.schema.gql` (written by Nest's code-first `autoSchemaFile` when the API starts outside production).
- Templates are read from the default branch (`resolveDefaultRef({ gitDir, defaultBranch })`), except the errors endpoint, which takes an optional `ref` for the code browser.
- Issue template directories, in order, first present wins: `.ghost/ISSUE_TEMPLATE`, `.github/ISSUE_TEMPLATE`.
- Default pull request template, first present wins: `.ghost/`, `.github/`, root, `docs/`, each `PULL_REQUEST_TEMPLATE.md` then `pull_request_template.md`. Template directory: the first `PULL_REQUEST_TEMPLATE/` in the same order of places.
- Files over `MAX_BLOB_BYTES` (1 MB), binary files, and other extensions are not templates and are not reported.
- Required form fields are enforced in the browser only. The API never checks an issue body against a form.
- Lockfile changes stay limited to the lines a change needs. The project pins bun 1.4.4; if a local bun rewrites unrelated `bun.lock` entries, restore the file and add only the needed lines by hand.
- Naming: the GitHub REST layer already has a `TemplatesModule` (gitignore and licenses), so everything here is named `thread-templates` / `ThreadTemplates`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## How to run things

- API unit tests: `cd apps/api && bunx vitest run <paths>`
- API e2e: needs Postgres, Redis and S3. Against the dev containers, without touching dev data:

  ```bash
  docker exec ghost-dev-pg psql -U postgres -c "CREATE DATABASE ghost_e2e_templates"   # once
  cd apps/api && TEST_DATABASE_URL=postgres://postgres:postgres@localhost:55432/ghost_e2e_templates TEST_S3_ENDPOINT=http://localhost:59000 TEST_REDIS_URL=redis://localhost:56379/15 TEST_S3_BUCKET=ghost-e2e-templates bunx vitest run --config ./vitest.config.e2e.ts <paths>
  ```

  Drop the database at the end (`DROP DATABASE ghost_e2e_templates WITH (FORCE)`). The gh suite also needs `GH_E2E_HOST` serving HTTPS on 443, as `.github/workflows/api.yml` sets up; without it, the suite skips locally and runs in CI.
- Web tests: `cd apps/web && bun test <paths>`
- Types: `bun run check-types` in `apps/api` and `apps/web`. Lint: `bunx oxlint <paths>` (API), `bunx eslint <paths>` (web). Format: `bunx biome format --write <paths>`.

## Review Focus

1. **A form whose `id`s are all absent.** Answers, URL prefill and required checks must still work, keyed by element position, not by `id`.
2. **A Markdown template with front matter that is valid YAML but not a mapping (a list or a scalar), or a `name` that is not a string.** It is reported with a line, not thrown.
3. **A `config.yml` with a valid key holding the wrong type** (`blank_issues_enabled: "no"`, `contact_links: {}`). It is reported, and the config still falls back (blank issues on).
4. **CRLF line endings in forms and front matter.** Line numbers and bodies are right.
5. **`?template=` naming a file that exists but is broken, or `?labels=` naming a label the repository lacks.** The page falls back to the chooser; unknown labels are dropped, not sent (the create call 404s on unknown labels).

Each line is pinned by a test in the task that owns the code: 1 → Task 6, 2 and 4 → Task 2, 3 → Task 2, 5 → Task 7.

---

### Task 1: Move the first pass into `thread-templates` and out of `RepositoriesService`

The first pass (uncommitted on this branch) put template methods in `RepositoriesService` and template loaders under `lib/issues` and `lib/pull-requests`. Move them into their own homes so the 2,555-line service goes back to `main`. Behavior does not change.

**Files:**

- Restore to `HEAD`: `apps/api/src/resources/repositories/repositories.service.ts`, `apps/api/src/resources/repositories/repositories.module.ts`
- Move: `apps/api/src/lib/issues/issue-templates.ts` → `apps/api/src/lib/thread-templates/issue-templates.ts` (with its spec)
- Move: `apps/api/src/lib/pull-requests/pull-request-template.ts` → `apps/api/src/lib/thread-templates/pull-request-templates.ts` (with its spec)
- Move: `apps/api/src/resources/repositories/templates.controller.ts` → `apps/api/src/resources/thread-templates/thread-templates.controller.ts`
- Move: `apps/api/src/resources/repositories/dto/templates.dto.ts` → `apps/api/src/resources/thread-templates/dto/thread-templates.dto.ts`
- Create: `apps/api/src/services/thread-templates/thread-templates.service.ts`
- Create: `apps/api/src/resources/thread-templates/thread-templates.module.ts`
- Modify: `apps/api/src/app.module.ts` (import `ThreadTemplatesModule`)
- Test: `apps/api/test/templates.e2e-spec.ts` → rename to `apps/api/test/thread-templates.e2e-spec.ts`

**Interfaces:**

- Produces:
  - `ThreadTemplatesService` (`@Injectable`), constructor `(@Inject(DATABASE) db: Database, access: RepositoryAccessService, materializer: RepositoryMaterializerService)`.
  - `issueTemplates({ username, repo, requesterId }: { username: string; repo: string; requesterId?: string }): Promise<GetIssueTemplatesResponseDTO>`, which authorizes, opens, and calls `issueTemplatesOf`.
  - `issueTemplatesOf(repository: { id: string; defaultBranch: string | null }): Promise<GetIssueTemplatesResponseDTO>`, for GraphQL (Task 8). The repository is already authorized.
  - `pullRequestTemplates({ username, repo, requesterId })` / `pullRequestTemplatesOf(repository)`, the same pair for pull requests.
  - `ThreadTemplatesModule` exports `ThreadTemplatesService`. It imports `MaterializerModule` and provides `RepositoryAccessService`.
- Routes stay `GET /api/repositories/:username/:slug/issue-templates` and `GET /api/repositories/:username/:slug/pull-request-template` in this task.

- [ ] **Step 1: Restore the repositories service and module**

Run: `git checkout HEAD -- apps/api/src/resources/repositories/repositories.service.ts apps/api/src/resources/repositories/repositories.module.ts`
Expected: `git diff --stat HEAD -- apps/api/src/resources/repositories/repositories.*` prints nothing.

- [ ] **Step 2: Move the files with `git mv`-equivalent moves (they are untracked, so plain `mv`) and fix imports**

The label and user filtering that the first pass wrote in `RepositoriesService.getIssueTemplates` moves into `ThreadTemplatesService.issueTemplatesOf`, unchanged.

- [ ] **Step 3: Run the moved unit specs and the e2e spec**

Run: `bunx vitest run src/lib/thread-templates` and the e2e command on `test/thread-templates.e2e-spec.ts`
Expected: all pass (20 unit, 5 e2e), with the same assertions as before the move.

- [ ] **Step 4: Standards pass on every moved or created file**

Known: `isWebUrl` in `issue-templates.ts` has one caller (rule 13), so inline it. `parseYaml`, `isRecord` and `nameList` each have several callers and stay. `app.module.ts` is touched, so read it whole too.

- [ ] **Step 5: Type-check, lint, commit**

Run: `bun run check-types && bunx oxlint src/lib/thread-templates src/services/thread-templates src/resources/thread-templates src/app.module.ts`
Expected: no errors.

```bash
git add -A apps/api/src/lib/thread-templates apps/api/src/services/thread-templates apps/api/src/resources/thread-templates apps/api/src/app.module.ts apps/api/test/thread-templates.e2e-spec.ts apps/api/package.json bun.lock
git commit -m "feat(api): serve issue and pull request templates from their own service"
```

(The first pass's web files are committed in Task 7 and Task 9, where they change again.)

---

### Task 2: Line-numbered errors for Markdown templates and `config.yml`

**Files:**

- Create: `apps/api/src/lib/thread-templates/yaml-source.ts`
- Modify: `apps/api/src/lib/thread-templates/issue-templates.ts`
- Test: `apps/api/src/lib/thread-templates/yaml-source.spec.ts`, `apps/api/src/lib/thread-templates/issue-templates.spec.ts`

**Interfaces:**

- Produces:

  ```ts
  // yaml-source.ts
  export type TemplateFileError = { path: string; line: number; column: number; message: string; source: string };
  /** `lineOffset` shifts every line, for YAML that starts partway down a file (front matter starts on line 2). */
  export function parseYamlSource(path: string, text: string, lineOffset?: number): {
    value: unknown;                       // undefined when the YAML has errors
    errors: TemplateFileError[];          // YAML syntax errors, already located
    at(keyPath: (string | number)[], message: string): TemplateFileError; // located at that node, or at the nearest existing ancestor
  };
  ```

  Use `parseDocument(text, { lineCounter })` and `LineCounter` from `yaml`. `source` is the whole line as written, with no trailing `\r`. `at` uses `doc.getIn(keyPath, true)`'s `range[0]` (walking up the key path until a node exists) and `lineCounter.linePos`.
- Changes `issue-templates.ts`:

  ```ts
  export type MarkdownIssueTemplate = { kind: 'markdown'; file: string; name: string; about: string; title: string; labels: string[]; assignees: string[]; body: string };
  export function parseMarkdownIssueTemplate(path: string, file: string, text: string): { template: MarkdownIssueTemplate } | { errors: TemplateFileError[] };
  export function parseIssueTemplateConfig(path: string, text: string): { blankIssuesEnabled: boolean; contactLinks: ContactLink[]; errors: TemplateFileError[] };
  ```

  `path` is the repository path (`.github/ISSUE_TEMPLATE/bug.md`) and `file` is the name within the directory (`bug.md`).

- [ ] **Step 1: Write the failing tests**

`yaml-source.spec.ts`:

```ts
it("locates a syntax error", () => {
  const { value, errors } = parseYamlSource(
    "a.yml",
    "name: ok\nbody: [unclosed\n",
  );
  expect(value).toBeUndefined();
  expect(errors).toEqual([
    expect.objectContaining({
      path: "a.yml",
      line: 2,
      source: "body: [unclosed",
    }),
  ]);
});
it("locates a key path, and falls back to the nearest ancestor", () => {
  const { at } = parseYamlSource("a.yml", "name: x\nbody:\n  - type: nope\n");
  expect(at(["body", 0, "type"], "bad")).toMatchObject({
    line: 3,
    column: 11,
    message: "bad",
    source: "  - type: nope",
  });
  expect(at(["body", 0, "attributes", "label"], "missing")).toMatchObject({
    line: 3,
  });
});
it("shifts lines by the offset and strips CR", () => {
  const { at } = parseYamlSource("a.md", "name: x\r\nabout: y\r\n", 1);
  expect(at(["about"], "m")).toMatchObject({ line: 3, source: "about: y" });
});
```
`issue-templates.spec.ts` (new cases, beside the moved ones, now asserting `{ template }` / `{ errors }`):

```ts
it.each([
  [
    "no front matter",
    "# Just markdown",
    1,
    "is not an issue template: it has no front matter",
  ],
  ["no name", "---\nabout: Nameless\n---\nBody", 2, "name is required"],
  [
    "a list for front matter",
    "---\n- name\n---\nBody",
    2,
    "front matter must be a mapping",
  ],
  [
    "a name that is not a string",
    "---\nname: [a]\n---\nBody",
    2,
    "name must be a string",
  ],
])("reports %s on its line", (_, text, line, message) => {
  expect(
    parseMarkdownIssueTemplate(".github/ISSUE_TEMPLATE/x.md", "x.md", text),
  ).toEqual({
    errors: [
      expect.objectContaining({
        line,
        message: expect.stringContaining(message),
      }),
    ],
  });
});
it("reports a bad config and still falls back", () => {
  const result = parseIssueTemplateConfig(
    ".github/ISSUE_TEMPLATE/config.yml",
    'blank_issues_enabled: "no"\ncontact_links: {}\nextra: 1\n',
  );
  expect(result.blankIssuesEnabled).toBe(true);
  expect(result.contactLinks).toEqual([]);
  expect(result.errors.map((error) => error.line)).toEqual([1, 2, 3]);
});
it("reports a dropped contact link on its line", () => {
  const text =
    "contact_links:\n  - name: Ok\n    url: https://example.com\n  - name: Bad\n    url: javascript:alert(1)\n";
  const result = parseIssueTemplateConfig("c.yml", text);
  expect(result.contactLinks).toHaveLength(1);
  expect(result.errors).toEqual([
    expect.objectContaining({
      line: 5,
      message: expect.stringContaining("http"),
    }),
  ]);
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `bunx vitest run src/lib/thread-templates`
Expected: FAIL (`parseYamlSource` not found; old signatures).

- [ ] **Step 3: Implement `parseYamlSource`, `parseMarkdownIssueTemplate` and the new `parseIssueTemplateConfig`**

Messages name the key and the problem in one sentence (rule 5: one line each). Config keys allowed: `blank_issues_enabled` (boolean) and `contact_links` (list of `{ name: non-empty string, url: http(s) URL, about: string }`). Validate with zod schemas whose issues are mapped through `at(issue.path, message)`. A config that fails falls back key by key: a bad `blank_issues_enabled` leaves blank issues on, and each bad link is dropped on its own.

- [ ] **Step 4: Run the tests**

Run: `bunx vitest run src/lib/thread-templates`
Expected: PASS.

- [ ] **Step 5: Standards pass, type-check, commit**

```bash
git commit -am "feat(api): report template file errors on their lines"
```

---

### Task 3: Issue form parsing and validation

**Files:**

- Create: `apps/api/src/lib/thread-templates/issue-forms.ts`
- Test: `apps/api/src/lib/thread-templates/issue-forms.spec.ts`

**Interfaces:**

- Consumes: `parseYamlSource`, `TemplateFileError` (Task 2).
- Produces:

  ```ts
  export type IssueFormElement =
    | { type: 'markdown'; value: string }
    | { type: 'input'; id: string | null; label: string; description: string; placeholder: string; value: string; required: boolean }
    | { type: 'textarea'; id: string | null; label: string; description: string; placeholder: string; value: string; render: string | null; required: boolean }
    | { type: 'dropdown'; id: string | null; label: string; description: string; options: string[]; multiple: boolean; default: number | null; required: boolean }
    | { type: 'checkboxes'; id: string | null; label: string; description: string; options: { label: string; required: boolean }[] };
  export type IssueForm = { kind: 'form'; file: string; name: string; description: string; title: string; labels: string[]; assignees: string[]; body: IssueFormElement[] };
  export function parseIssueForm(path: string, file: string, text: string): { form: IssueForm } | { errors: TemplateFileError[] };
  ```

  Absent strings become `''`. `labels` and `assignees` reuse `nameList` from `issue-templates.ts` (export it), and assignees drop a leading `@`.

The schema is in the spec's "Schema" tables; copy its rules exactly. Use zod `strictObject` so unknown keys are errors, and `discriminatedUnion('type', …)` for elements. `projects` and `type` at the top level are allowed and ignored. Cross-field rules go in `superRefine`, each issue pathed to the offending node: unique `id`, `id` matching `/^[A-Za-z0-9_-]+$/`, unique labels, at least one non-`markdown` element, dropdown options unique and none equal to `None`, `default` within `options`.

- [ ] **Step 1: Write the failing tests**

```ts
const form = (body: string) => `name: Bug\ndescription: Report a bug\n${body}`;
it("parses every element type with defaults filled", () => {
  const text = form(
    [
      'title: "[Bug] "',
      "labels: [bug]",
      'assignees: "@octocat"',
      "projects: [octo-org/1]",
      "type: Bug",
      "body:",
      "  - type: markdown",
      "    attributes:",
      "      value: Thanks!",
      "  - type: input",
      "    id: version",
      "    attributes:",
      "      label: Version",
      "    validations:",
      "      required: true",
      "  - type: textarea",
      "    attributes:",
      "      label: Logs",
      "      render: shell",
      "  - type: dropdown",
      "    id: browsers",
      "    attributes:",
      "      label: Browsers",
      "      multiple: true",
      "      options: [Firefox, Chrome]",
      "      default: 1",
      "  - type: checkboxes",
      "    attributes:",
      "      label: Terms",
      "      options:",
      "        - label: I agree",
      "          required: true",
    ].join("\n"),
  );
  expect(
    parseIssueForm(".github/ISSUE_TEMPLATE/bug.yml", "bug.yml", text),
  ).toEqual({
    form: {
      kind: "form",
      file: "bug.yml",
      name: "Bug",
      description: "Report a bug",
      title: "[Bug] ",
      labels: ["bug"],
      assignees: ["octocat"],
      body: [
        { type: "markdown", value: "Thanks!" },
        {
          type: "input",
          id: "version",
          label: "Version",
          description: "",
          placeholder: "",
          value: "",
          required: true,
        },
        {
          type: "textarea",
          id: null,
          label: "Logs",
          description: "",
          placeholder: "",
          value: "",
          render: "shell",
          required: false,
        },
        {
          type: "dropdown",
          id: "browsers",
          label: "Browsers",
          description: "",
          options: ["Firefox", "Chrome"],
          multiple: true,
          default: 1,
          required: false,
        },
        {
          type: "checkboxes",
          id: null,
          label: "Terms",
          description: "",
          options: [{ label: "I agree", required: true }],
        },
      ],
    },
  });
});
it.each([
  [
    "missing description",
    "name: Bug\nbody:\n  - type: input\n    attributes:\n      label: A\n",
    1,
    "description",
  ],
  [
    "an unknown element type",
    form("body:\n  - type: slider\n    attributes:\n      label: A\n"),
    4,
    "type",
  ],
  [
    "only markdown",
    form("body:\n  - type: markdown\n    attributes:\n      value: Hi\n"),
    3,
    "at least one",
  ],
  [
    "a duplicate id",
    form(
      "body:\n  - type: input\n    id: a\n    attributes:\n      label: A\n  - type: input\n    id: a\n    attributes:\n      label: B\n",
    ),
    10,
    "id",
  ],
  [
    "a duplicate label",
    form(
      "body:\n  - type: input\n    attributes:\n      label: A\n  - type: input\n    attributes:\n      label: A\n",
    ),
    10,
    "label",
  ],
  [
    "a dropdown with no options",
    form(
      "body:\n  - type: dropdown\n    attributes:\n      label: A\n      options: []\n",
    ),
    7,
    "options",
  ],
  [
    "a dropdown option named None",
    form(
      "body:\n  - type: dropdown\n    attributes:\n      label: A\n      options: [None]\n",
    ),
    7,
    "None",
  ],
  [
    "a default past the options",
    form(
      "body:\n  - type: dropdown\n    attributes:\n      label: A\n      options: [x]\n      default: 3\n",
    ),
    8,
    "default",
  ],
  [
    "required on markdown",
    form(
      "body:\n  - type: markdown\n    attributes:\n      value: Hi\n    validations:\n      required: true\n  - type: input\n    attributes:\n      label: A\n",
    ),
    7,
    "validations",
  ],
  [
    "an unknown attribute",
    form(
      "body:\n  - type: input\n    attributes:\n      label: A\n      colour: red\n",
    ),
    7,
    "colour",
  ],
  ["YAML that does not parse", "name: [x\n", 1, ""],
])("reports %s on its line", (_, text, line, words) => {
  const result = parseIssueForm("f.yml", "f.yml", text);
  expect(result).toEqual({
    errors: expect.arrayContaining([
      expect.objectContaining({
        line,
        message: expect.stringContaining(words),
      }),
    ]),
  });
});
it("reads CRLF files", () => {
  const text = form(
    "body:\n  - type: input\n    attributes:\n      label: A\n",
  ).replaceAll("\n", "\r\n");
  expect("form" in parseIssueForm("f.yml", "f.yml", text)).toBe(true);
});
```
Line numbers above count from 1 with `name` on line 1 and `description` on line 2. Recount them against the literal while writing the test, and keep the assertion exact.

- [ ] **Step 2: Run and see them fail**

Run: `bunx vitest run src/lib/thread-templates/issue-forms.spec.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `parseIssueForm`**

- [ ] **Step 4: Run and pass**

Expected: PASS.

- [ ] **Step 5: Standards pass, commit**

```bash
git add apps/api/src/lib/thread-templates/issue-forms*.ts apps/api/src/lib/thread-templates/issue-templates.ts
git commit -m "feat(api): parse and check YAML issue forms"
```

---

### Task 4: The loader returns forms and errors; REST serves them

**Files:**

- Modify: `apps/api/src/lib/thread-templates/issue-templates.ts` (`loadIssueTemplates`)
- Modify: `apps/api/src/resources/thread-templates/dto/thread-templates.dto.ts`, `thread-templates.controller.ts`, `apps/api/src/services/thread-templates/thread-templates.service.ts`
- Regenerate: `apps/api/openapi.json`, `apps/web/src/lib/api/v1.d.ts`
- Test: `apps/api/src/lib/thread-templates/issue-templates.spec.ts`, `apps/api/test/thread-templates.e2e-spec.ts`

**Interfaces:**

- Consumes: `parseMarkdownIssueTemplate`, `parseIssueTemplateConfig` (Task 2), `parseIssueForm` (Task 3).
- Produces:

  ```ts
  export type IssueTemplateDirectory = {
    directory: string | null;
    templates: (MarkdownIssueTemplate | IssueForm)[];   // valid ones only, sorted by file name
    blankIssuesEnabled: boolean;
    contactLinks: ContactLink[];
    errors: TemplateFileError[];                        // every file's errors, sorted by path then line
  };
  export function loadIssueTemplates({ gitDir, ref }: { gitDir: string; ref: string }): Promise<IssueTemplateDirectory>;
  ```

  Per file in the counting directory: `.md` → Markdown template; `.yml` / `.yaml` other than `config.*` → form; `config.yml` / `config.yaml` → config. `config.yml` wins over `config.yaml` when both exist, as GitHub reads `config.yml`. Anything else, binary or over `MAX_BLOB_BYTES` is ignored. Subdirectories are ignored.
- REST:
  - `GET /api/repositories/:username/:slug/issue-templates` → `GetIssueTemplatesResponseDTO { directory, templates: (MarkdownIssueTemplateDTO | IssueFormDTO)[], blankIssuesEnabled, contactLinks }`, with `templates` an `oneOf` via `@ApiExtraModels` + `getSchemaPath`, following `GetIssueTimelineResponseDTO` in `resources/issues/dto/issue.dto.ts`. Each form element type is its own DTO class in the same `oneOf` pattern. Labels and assignees are filtered to existing ones for forms too. Errors are not in this response.
  - `GET /api/repositories/:username/:slug/thread-templates/errors?ref=` → `GetThreadTemplateErrorsResponseDTO { errors: TemplateFileErrorDTO[] }`, where `TemplateFileErrorDTO { path, line, column, message, source }`. `ref` is optional; omitted means the default branch. It is only reachable for a repository the viewer can read (`access.authorize`).
- Service: `templateErrors({ username, repo, requesterId, ref }): Promise<GetThreadTemplateErrorsResponseDTO>`. Ref resolution reuses the same branch/tag/sha resolution `RepositoriesService.openRepository` uses (`isBranch`, `resolveRevision`, `BranchNotFoundError`). If it can't be called from here without duplication, extract that resolution into `lib/git/tree/resolve-ref.ts` as `resolveRequestedRef({ gitDir, requested })` and have both callers use it. That touches `repositories.service.ts`, which then gets the full standards pass.

- [ ] **Step 1: Failing loader test**

In `issue-templates.spec.ts`, a repository with `.github/ISSUE_TEMPLATE/{a.md (valid), b.yml (valid form), c.yml (unknown element type on line 6), d.md (no front matter), config.yml (valid), config.yaml (ignored), notes.txt}`:

```ts
expect(
  directory.templates.map((template) => [template.kind, template.file]),
).toEqual([
  ["markdown", "a.md"],
  ["form", "b.yml"],
]);
expect(directory.errors.map((error) => [error.path, error.line])).toEqual([
  [".github/ISSUE_TEMPLATE/c.yml", 6],
  [".github/ISSUE_TEMPLATE/d.md", 1],
]);
```
Plus: a broken file in `.github/ISSUE_TEMPLATE` is not reported when `.ghost/ISSUE_TEMPLATE` exists.

- [ ] **Step 2: Failing e2e cases** in `thread-templates.e2e-spec.ts`: the `widget` repository also gets `feature.yml` (a valid form with a `Bug` label and an unknown label) and `broken.yml`.
  - `issue-templates` lists `feature.yml` as `kind: 'form'` with `labels: ['Bug']`, and leaves out `broken.yml`.
  - `thread-templates/errors` lists `broken.yml`'s error with its line. With `?ref=` naming a branch where `broken.yml` is fixed, it answers `errors: []`. With `?ref=nope` it answers 404.

- [ ] **Step 3: Run both, see them fail. Step 4: implement. Step 5: run both, pass.**

- [ ] **Step 6: Regenerate the contract**

Run: `cd apps/api && bun run openapi && cd ../web && bun run generate`
Expected: `openapi.json` gains the new schemas and path, and `v1.d.ts` follows. `bun run check-types` in `apps/web` still passes; the first pass's web code compiles against the union, narrowing on `kind` where it reads Markdown fields.

- [ ] **Step 7: Standards pass, commit**

```bash
git commit -m "feat(api): serve issue forms and template file errors"
```

---

### Task 5: Pull request template directory

**Files:**

- Modify: `apps/api/src/lib/thread-templates/pull-request-templates.ts`
- Modify: the DTO, controller and service from Task 1
- Regenerate: `openapi.json`, `v1.d.ts`
- Test: `apps/api/src/lib/thread-templates/pull-request-templates.spec.ts`, `apps/api/test/thread-templates.e2e-spec.ts`

**Interfaces:**

- Produces:

  ```ts
  export type PullRequestTemplate = { filename: string; path: string; body: string };
  export function loadPullRequestTemplates({ gitDir, ref }: { gitDir: string; ref: string }): Promise<{ defaultTemplate: PullRequestTemplate | null; templates: PullRequestTemplate[] }>;
  ```

  `templates` holds the first `PULL_REQUEST_TEMPLATE/` directory's `.md` files, sorted by `filename`. `filename` is the base name; `path` is the full repository path.
- REST: rename the route to `GET /api/repositories/:username/:slug/pull-request-templates` → `GetPullRequestTemplatesResponseDTO { defaultTemplate: PullRequestTemplateDTO | null; templates: PullRequestTemplateDTO[] }`. The first pass's singular route goes away; nothing outside this branch uses it.
- Service: `pullRequestTemplates(...)` / `pullRequestTemplatesOf(...)` return this.

- [ ] **Step 1: Failing tests**
  - Directory order: `.ghost/PULL_REQUEST_TEMPLATE/` beats `.github/PULL_REQUEST_TEMPLATE/`.
  - Files sorted by name; non-`.md` and binary files skipped.
  - The default and the directory are independent (a repository can have either, both, or neither).
  - A directory named `PULL_REQUEST_TEMPLATE` at the root counts when `.ghost/` and `.github/` have none.
  - e2e: `widget` gets `.github/PULL_REQUEST_TEMPLATE/feature.md` and `fix.md`; the response is `{ defaultTemplate: { filename: 'PULL_REQUEST_TEMPLATE.md', path: '.github/PULL_REQUEST_TEMPLATE.md', body: '## What changed\n' }, templates: [feature, fix] }`.
- [ ] **Step 2: Fail. Step 3: implement. Step 4: pass. Step 5: regenerate the contract. Step 6: standards pass, commit.**

```bash
git commit -m "feat(api): read several pull request templates from a directory"
```

---

### Task 6: Issue form body builder (web)

**Files:**

- Create: `apps/web/src/lib/issue-forms.ts`
- Test: `apps/web/src/lib/issue-forms.test.ts`

**Interfaces:**

- Consumes: the generated element DTO types from `v1.d.ts` (Task 4). Alias them in `apps/web/src/types/issue.ts` as `IssueForm` and `IssueFormElement`.
- Produces:

  ```ts
  /** Answers by element position: text for input/textarea, chosen option indexes for dropdown, ticks for checkboxes; markdown elements hold null. */
  export type IssueFormAnswer = string | number[] | boolean[] | null;
  export function initialAnswers(body: IssueFormElement[], prefill: URLSearchParams): IssueFormAnswer[];
  export function missingRequired(body: IssueFormElement[], answers: IssueFormAnswer[]): number[]; // positions still unanswered
  export function issueFormBody(body: IssueFormElement[], answers: IssueFormAnswer[]): string;
  ```

  `initialAnswers`: an element's `value` / `default` first, then `?<id>=` overrides `input` and `textarea` elements that have an `id`. A required checkbox option counts as unanswered until ticked. A required dropdown counts as unanswered with no option chosen.

`issueFormBody` writes GitHub's format, from the spec's "The body it writes":

```ts
const sections = body.flatMap((element, index) => element.type === 'markdown' ? [] : [`### ${element.label}\n\n${answerText(element, answers[index])}`]);
return sections.join('\n\n');
```
(`answerText` is the per-type rule from the spec. It is a `switch` inside `issueFormBody`, not a separate export.)

- [ ] **Step 1: Failing tests**

````ts
const body: IssueFormElement[] = [
  { type: "markdown", value: "Thanks!" },
  {
    type: "input",
    id: "version",
    label: "Version",
    description: "",
    placeholder: "",
    value: "",
    required: true,
  },
  {
    type: "textarea",
    id: null,
    label: "What happened?",
    description: "",
    placeholder: "",
    value: "",
    render: null,
    required: false,
  },
  {
    type: "textarea",
    id: "logs",
    label: "Logs",
    description: "",
    placeholder: "",
    value: "",
    render: "shell",
    required: false,
  },
  {
    type: "dropdown",
    id: null,
    label: "Browsers",
    description: "",
    options: ["Firefox", "Chrome", "Safari"],
    multiple: true,
    default: null,
    required: false,
  },
  {
    type: "dropdown",
    id: null,
    label: "OS",
    description: "",
    options: ["Linux", "macOS"],
    multiple: false,
    default: null,
    required: false,
  },
  {
    type: "checkboxes",
    id: null,
    label: "Terms",
    description: "",
    options: [
      { label: "I agree", required: true },
      { label: "Spam me", required: false },
    ],
  },
];
it("writes GitHub's Markdown", () => {
  expect(
    issueFormBody(body, [
      null,
      "1.2.3",
      "",
      "boom\n",
      [0, 2],
      [],
      [true, false],
    ]),
  ).toBe(
    [
      "### Version",
      "",
      "1.2.3",
      "",
      "### What happened?",
      "",
      "_No response_",
      "",
      "### Logs",
      "",
      "```shell",
      "boom",
      "```",
      "",
      "### Browsers",
      "",
      "Firefox, Safari",
      "",
      "### OS",
      "",
      "_No response_",
      "",
      "### Terms",
      "",
      "- [X] I agree",
      "- [ ] Spam me",
    ].join("\n"),
  );
});
it("leaves an empty render field unfenced", () => {
  expect(
    issueFormBody(body, [null, "1", "", "  ", [], [1], [true, true]]),
  ).toContain("### Logs\n\n_No response_");
});
it("prefills by id, and only input and textarea", () => {
  expect(
    initialAnswers(
      body,
      new URLSearchParams("version=9&logs=x&Browsers=Chrome"),
    ),
  ).toEqual([null, "9", "", "x", [], [], [false, false]]);
});
it("keys answers by position when no element has an id", () => {
  const anonymous = body.map((element) =>
    "id" in element ? { ...element, id: null } : element,
  );
  expect(
    missingRequired(
      anonymous,
      initialAnswers(anonymous, new URLSearchParams()),
    ),
  ).toEqual([1, 6]);
});
it("counts a required dropdown as missing until chosen", () => {
  const required = [{ ...body[5], required: true }] as IssueFormElement[];
  expect(missingRequired(required, [[]])).toEqual([0]);
  expect(missingRequired(required, [[1]])).toEqual([]);
});
````

- [ ] **Step 2: Cross-check against a real GitHub issue.** Fetch one public issue filed through a form, with the form file at that commit. For example, `gh api repos/cli/cli/issues?labels=bug&per_page=5` (pick one whose body starts with `### `), and `gh api repos/cli/cli/contents/.github/ISSUE_TEMPLATE/bug_report.yml`. Save both under `apps/web/src/lib/__fixtures__/`. Add a test that rebuilds that issue's body from answers read off it and expects it byte for byte. If GitHub's real output differs from the spec's rules (spacing, `X` case, trimming), the fixture wins: fix `issueFormBody` and note the difference in the commit message.

- [ ] **Step 3: Run, fail. Step 4: implement. Step 5: run, pass.**

Run: `cd apps/web && bun test src/lib/issue-forms.test.ts`

- [ ] **Step 6: Standards pass, commit**

```bash
git add apps/web/src/lib/issue-forms.ts apps/web/src/lib/issue-forms.test.ts apps/web/src/lib/__fixtures__ apps/web/src/types/issue.ts
git commit -m "feat(web): write an issue form's answers as GitHub's Markdown"
```

---

### Task 7: Issue forms and URL prefill on New issue

**Files:**

- Modify: `apps/web/src/app/[username]/[repo]/issues/new/page.tsx`, `create-issue-form.tsx`, `issue-template-chooser.tsx` (first pass)
- Create: `apps/web/src/app/[username]/[repo]/issues/new/issue-form-fields.tsx`
- Modify: `apps/web/src/types/issue.ts`

**Interfaces:**

- Consumes: `initialAnswers`, `missingRequired`, `issueFormBody` (Task 6); `GetIssueTemplatesResponseDTO` (Task 4).
- Produces:
  - `CreateIssueForm` props become `{ username; repo; labels; viewer; template: IssueTemplate | null; prefill: { title: string | null; body: string | null; labels: string[]; assignees: string[]; fields: URLSearchParams } }`, where `IssueTemplate` is the `kind` union.
  - `IssueFormFields({ body, answers, onChange, invalid, disabled, repository })` in `issue-form-fields.tsx`. It renders each element by type:
    - `markdown`: the existing `<Markdown>` component.
    - `input`: `Input`.
    - `textarea`: `MarkdownEditor`, or a monospace `Textarea` when `render` is set.
    - `dropdown`: `Select`, with a first "None" item when not required and not multiple; `Combobox` with chips when `multiple`, as `people-picker.tsx` does.
    - `checkboxes`: a list of `Checkbox`.

    Labels, descriptions and placeholders come from the element. Required fields get a `*`.

Behavior, from the spec:

- `page.tsx` reads `template`, `blank`, `title`, `body`, `labels`, `assignees` from `searchParams`. A `?template=` naming no valid template shows the chooser (Review Focus 5). `?body=` applies to Markdown templates and blank issues only.
- Title starts from `?title=` if given, else the template's title. Labels and assignees are the template's plus `?labels=` / `?assignees=` (comma-separated), deduplicated case-insensitively, then filtered against the repository's labels (the `labels` prop) and dropped if unknown, so the create call never 404s on a label (Review Focus 5). Unknown assignees are dropped the same way, checked against `GET /api/repositories/{username}/{repo}/assignees` or whatever `PeoplePicker` already uses to resolve names; reuse it, don't add a lookup.
- For a form, submit is blocked until `missingRequired` is empty. Each missing field shows "This field is required." under it, and focus moves to the first one. The body sent is `issueFormBody(...)`.
- The chooser shows forms with their `description` as the subtitle.

- [ ] **Step 1: Failing test for the prefill merge.** Prefill merging hides real logic, so it is a named export: `mergePrefill(template, prefill, repositoryLabels): { title; body; labels; assignees }`, in `apps/web/src/lib/issue-forms.ts`. Test in `issue-forms.test.ts`:
```ts
expect(
  mergePrefill(
    markdownTemplate /* title '[Bug] ', labels ['bug'] */,
    {
      title: "Crash",
      body: null,
      labels: ["BUG", "docs", "nope"],
      assignees: [],
      fields: new URLSearchParams(),
    },
    [{ name: "bug" }, { name: "docs" }],
  ),
).toEqual({
  title: "Crash",
  body: markdownTemplate.body,
  labels: ["bug", "docs"],
  assignees: [],
});
expect(
  mergePrefill(formTemplate, { ...emptyPrefill, body: "ignored" }, []).body,
).toBe("");
expect(
  mergePrefill(null, { ...emptyPrefill, body: "From link" }, []).body,
).toBe("From link");
```

- [ ] **Step 2: Fail. Step 3: implement `mergePrefill`, then the components. Step 4: tests pass; `bun run check-types` and `bunx eslint` on the touched folder are clean.**
- [ ] **Step 5: Drive it in the browser** (the `run` approach from the first pass: API against the throwaway database, `EMAIL_VERIFICATION_ENABLED=false`; clear its `jwks` table if the e2e suite ran first). Push a repository with a form using all five element types. Check that:
  - the chooser lists the form;
  - every field renders;
  - submitting with a required field empty shows the error and sends nothing;
  - a filled form creates an issue whose body matches `issueFormBody` exactly (compare via `GET /api/repositories/demo/widget/issues/1`);
  - `?template=bug.yml&title=Hi&labels=bug,nope&version=2.0` prefills the title, `bug` only, and Version.

  Save screenshots and list their paths in the task report.
- [ ] **Step 6: Standards pass on every touched file** (`page.tsx`, `create-issue-form.tsx`, `issue-template-chooser.tsx`, `issue-form-fields.tsx`, `types/issue.ts`, `lib/issue-forms.ts`). Rule 2: the chooser's `newIssue` href building is one local value, not a builder for another component, so it stays. Rule 10: `issues/new/loading.tsx` exists; check it still matches the page's shape.
- [ ] **Step 7: Commit**

```bash
git add apps/web/src/app/[username]/[repo]/issues/new apps/web/src/lib/issue-forms.ts apps/web/src/lib/issue-forms.test.ts apps/web/src/types/issue.ts apps/web/src/lib/api/v1.d.ts apps/api/openapi.json
git commit -m "feat(web): fill in issue forms and prefill new issues from the URL"
```

---

### Task 8: GraphQL templates for gh

**Files:**

- Create: `apps/api/src/github/graphql/types/thread-template.type.ts`
- Create: `apps/api/src/github/graphql/resolvers/repository/repository-templates.resolver.ts`
- Modify: `apps/api/src/github/github.module.ts` (import `ThreadTemplatesModule`, provide the resolvers)
- Regenerate: `apps/api/github.schema.gql` (start the API once outside production, or run the conformance spec, which builds the schema)
- Test: `apps/api/src/github/graphql/schema-conformance.spec.ts` (runs unchanged), `apps/api/test/github-graphql.e2e-spec.ts`, `apps/api/test/gh-cli.e2e-spec.ts`

**Interfaces:**

- Consumes: `ThreadTemplatesService.issueTemplatesOf`, `pullRequestTemplatesOf` (Tasks 1, 4, 5); `toLabelNode`, `toUserNode`, `sliceConnection`, and `UserConnection` / `LabelConnection` as used in `repository-nodes.service.ts`.
- Produces: GraphQL types matching GitHub's (checked against `node_modules/@octokit/graphql-schema/schema.graphql`):
  - `IssueTemplate { about: String, assignees(after, before, first, last): UserConnection!, body: String, filename: String!, labels(after, before, first, last, orderBy: LabelOrder): LabelConnection, name: String!, title: String }`. Leave out `before` / `last` if `sliceConnection` cannot honor them; Ghost's other connections already declare a subset.
  - `PullRequestTemplate { body: String, filename: String, repository: Repository! }`
  - `RepositoryContactLink { about: String!, name: String!, url: URI! }`
  - On `Repository`, through `@ResolveField` in a new `@Resolver(() => RepositoryNode)` class: `issueTemplates: [IssueTemplate!]` (Markdown templates only), `pullRequestTemplates: [PullRequestTemplate!]` (default first, then the directory), `contactLinks: [RepositoryContactLink!]`, `isBlankIssuesEnabled: Boolean!`.

  The new resolver is a separate file, so `repository.resolver.ts` and `repository.type.ts` are not touched. Resolvers pass the parent's `{ id: ghostId, defaultBranch }` to the service and return what it gives (rule 12). Where the parent asks for several of these fields at once, the service is called once per request: memoize per `RepositoryNode` object with a `WeakMap` in the resolver, or use the existing `GraphqlContext` loaders pattern if one fits.

- [ ] **Step 1: Failing e2e.** In `github-graphql.e2e-spec.ts`, push a repository with the `widget` fixtures from Task 4/5, then query:
```graphql
{
  repository(owner: $owner, name: "widget") {
    issueTemplates {
      name
      about
      title
      body
      filename
      labels(first: 10) {
        nodes {
          name
        }
      }
      assignees(first: 10) {
        nodes {
          login
        }
      }
    }
    pullRequestTemplates {
      filename
      body
    }
    contactLinks {
      name
      about
      url
    }
    isBlankIssuesEnabled
  }
}
```
Expect only the Markdown template in `issueTemplates`, with `labels.nodes` holding the existing label. Expect `pullRequestTemplates` filenames `['PULL_REQUEST_TEMPLATE.md', 'feature.md', 'fix.md']`, and `isBlankIssuesEnabled: false`.

- [ ] **Step 2: Failing gh e2e.** In `gh-cli.e2e-spec.ts`, after pushing the templates to the `tools` repository:
  - `gh issue create -R <repo> --title "From template" --template "Bug report"`, then `gh issue view <n> --json body` equals the template body.
  - `gh pr create -R <repo> --title "From template" --head <branch> --template feature.md`, then `gh pr view --json body` equals `feature.md`'s body.

  If gh refuses `--template` without a terminal, stop and report it. The spec's test choice depends on that path working, so don't weaken the assertion.
- [ ] **Step 3: Fail. Step 4: implement. Step 5: the conformance spec, the GraphQL e2e and the gh e2e pass (the gh suite in CI if `GH_E2E_HOST` isn't set up locally). Refresh the `gh-capture` fixtures from CI's artifact if the suite records new requests.**
- [ ] **Step 6: Standards pass on `github.module.ts` and the new files. Commit.**

```bash
git commit -m "feat(github): serve issue and pull request templates over GraphQL for gh"
```

---

### Task 9: Pull request template picker and URL prefill

**Files:**

- Modify: `apps/web/src/app/[username]/[repo]/pulls/new/page.tsx`, `create-pull-request-form.tsx`, `apps/web/src/types/pull-request.ts`
- Create: `apps/web/src/app/[username]/[repo]/pulls/new/pull-request-template-picker.tsx`

**Interfaces:**

- Consumes: `GET /api/repositories/{username}/{slug}/pull-request-templates` (Task 5).
- Produces:
  - `CreatePullRequestFormProps` drops `defaultBody` and gains `templates: PullRequestTemplate[]` (the default first, when present, then the directory's), `initialTemplate: string | null` (filename), `defaultTitle: string | null` and `defaultBody: string | null` (from `?title=` / `?body=`).
  - `PullRequestTemplatePicker({ templates, value, onChange, edited })` asks with `AlertDialog` before replacing an edited description.

Behavior (spec): no `?template=` → the default, or empty. `?template=<file>` → that directory file; an unknown name → the default. `?body=` wins over any template. `?title=` replaces the branch-derived title and marks the title as written, so changing branches no longer overwrites it. The picker shows only when the directory holds at least one template. "Edited" means the description differs from the template it last loaded.

- [ ] **Step 1: Failing test.** The initial-description rule is logic, so export `initialPullRequestBody({ templates, template, body }): { filename: string | null; body: string }` from `apps/web/src/lib/pull-request-templates.ts`:
```ts
const templates = [
  {
    filename: "PULL_REQUEST_TEMPLATE.md",
    path: ".github/PULL_REQUEST_TEMPLATE.md",
    body: "default",
  },
  {
    filename: "fix.md",
    path: ".github/PULL_REQUEST_TEMPLATE/fix.md",
    body: "fix",
  },
];
expect(
  initialPullRequestBody({ templates, template: null, body: null }),
).toEqual({ filename: "PULL_REQUEST_TEMPLATE.md", body: "default" });
expect(
  initialPullRequestBody({ templates, template: "fix.md", body: null }),
).toEqual({ filename: "fix.md", body: "fix" });
expect(
  initialPullRequestBody({ templates, template: "nope.md", body: null }),
).toEqual({ filename: "PULL_REQUEST_TEMPLATE.md", body: "default" });
expect(
  initialPullRequestBody({ templates, template: "fix.md", body: "mine" }),
).toEqual({ filename: null, body: "mine" });
expect(
  initialPullRequestBody({ templates: [], template: null, body: null }),
).toEqual({ filename: null, body: "" });
```
The page's `pulls/new` server component runs this and passes the result in. The default template is told apart by not having `/PULL_REQUEST_TEMPLATE/` in its `path`.

- [ ] **Step 2: Fail. Step 3: implement. Step 4: pass, types, lint.**
- [ ] **Step 5: Drive it in the browser.** Check that:
  - with templates `feature.md` and `fix.md`, the picker lists Default, feature and fix;
  - switching templates replaces the description;
  - after typing in the description, switching asks first, and Cancel keeps the text;
  - `?template=fix.md&title=Hi&body=Mine` gives title Hi and body Mine.

  Save the screenshot paths.
- [ ] **Step 6: Standards pass on every touched file, including `create-pull-request-form.tsx`'s existing comments: "the title follows the branch until someone writes their own" explains why and stays. Commit.**

```bash
git commit -m "feat(web): choose a pull request template and prefill from the URL"
```

---

### Task 10: Template errors in the code browser

**Files:**

- Modify: `apps/web/src/app/[username]/[repo]/blob/[ref]/[[...path]]/page.tsx`
- Create: `apps/web/src/lib/thread-templates.ts` (`ISSUE_TEMPLATE_DIRECTORIES`, mirroring the API's list the way `lib/codeowners.ts` mirrors `CODEOWNERS_PATHS`)
- Test: `apps/web/src/lib/thread-templates.test.ts`

**Interfaces:**

- Consumes: `GET /api/repositories/{username}/{slug}/thread-templates/errors?ref=` (Task 4).
- Produces: `isIssueTemplatePath(path: string): boolean`, true for a file directly inside one of the directories.

Behavior: when `isIssueTemplatePath(filePath)`, the page fetches template errors for `revision` in the same `Promise.all` as the blob, keeps those whose `path === filePath`, and renders them exactly the way CODEOWNERS errors render: the banner, the per-line icon, the wavy underline and the `title` messages. The banner reads `This CODEOWNERS file contains N error(s)` or `This template contains N error(s)`. One errors list feeds the existing `lineErrors` map, so there is no second rendering path (rule 1).

- [ ] **Step 1: Failing test**
```ts
expect(isIssueTemplatePath(".github/ISSUE_TEMPLATE/bug.yml")).toBe(true);
expect(isIssueTemplatePath(".ghost/ISSUE_TEMPLATE/config.yml")).toBe(true);
expect(isIssueTemplatePath(".github/ISSUE_TEMPLATE/nested/bug.yml")).toBe(
  false,
);
expect(isIssueTemplatePath("docs/ISSUE_TEMPLATE/bug.yml")).toBe(false);
```

- [ ] **Step 2: Fail. Step 3: implement, then wire the page. Step 4: pass, types, lint.**
- [ ] **Step 5: Drive it in the browser.** Open `broken.yml` from Task 4's fixtures: the banner shows, and the line with the unknown type carries the icon, the underline and the message. Open a valid template: no banner. Open `.github/CODEOWNERS` in a repository with CODEOWNERS errors: unchanged. Save the screenshot paths.
- [ ] **Step 6: Standards pass on the whole `page.tsx`** (it is long; check rules 4, 5, 8, 10 and 13 in particular), and on `lib/thread-templates.ts`. Commit.

```bash
git commit -m "feat(web): show template file errors in the code browser"
```

---

### Task 11: Decision record and whole-branch verification

**Files:**

- Create: `docs/0042-issue-forms-are-checked-in-the-browser.md`, following the shape of `docs/0041-review-requests-keep-their-history.md`. It records the browser-only decision, the two rejected approaches (B and C from the spec), and why: rule 4 sends rejected alternatives to `docs/` as a numbered decision.

- [ ] **Step 1: Write the decision record.**
- [ ] **Step 2: Run everything**
  - `cd apps/api && bun run check-types && bunx vitest run && bunx oxlint src test`
  - The e2e command on `test/thread-templates.e2e-spec.ts test/github-graphql.e2e-spec.ts test/codeowners.e2e-spec.ts test/gh-cli.e2e-spec.ts`
  - `cd apps/web && bun run check-types && bun test && bunx eslint src`

  Expected: all green, except known warnings already on `main` (for example `react-hooks/incompatible-library` on `watch()` in the pull request form). List each remaining warning and confirm it exists on `main`.
- [ ] **Step 3: Confirm the generated files are current.** Regenerate `openapi.json`, `v1.d.ts` and `github.schema.gql`; `git status` shows no change.
- [ ] **Step 4: Confirm `repositories.service.ts` is untouched** (`git diff main -- apps/api/src/resources/repositories/repositories.service.ts` is empty), unless Task 4 extracted ref resolution, in which case its standards pass is in that commit.
- [ ] **Step 5: Clean up the throwaway database and Redis index.** Commit the decision record.

```bash
git add docs/0042-issue-forms-are-checked-in-the-browser.md
git commit -m "docs: record why issue forms are checked in the browser only"
```
