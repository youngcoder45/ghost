# 0042 — Issue forms are read by the API and checked in the browser

**Status:** adopted

## Decision

Issue and pull request templates are read from a repository's default branch by one loader in `apps/api/src/lib/thread-templates/`. It parses YAML issue forms with `yaml`, validates them against GitHub's issue form syntax with zod, and returns either typed fields or errors pinned to a line and column. The New issue page, the code browser and the GraphQL `Repository` fields all read templates through it.

The New issue page draws a form from those typed fields, checks its required fields, and turns the answers into the Markdown GitHub writes for a form: `### <label>`, then the answer as typed, `_No response_` for one left empty, `- [X]` for a ticked box, and a fenced block closed by a line break of its own for a field with `render`. The issue is opened with that body through the same endpoint as any other issue.

The API never checks an issue body against a form.

## Why

REST, GraphQL and the gh CLI must keep accepting any issue body, because that is what GitHub does and what imported repositories and their tools rely on. A server-side check could only bind Ghost's own page, so it would look stricter than it is while adding a second way to open an issue. GitHub enforces required fields in the browser only, and Ghost matches it.

The form has to be read by the API, not by the page, because the chooser must leave broken forms out and the code browser must show their errors. Reading YAML in the web app as well would check every form twice.

Two other shapes were weighed. The page could parse the raw YAML itself, but then the API would still need its own parser for the chooser and the errors. The API could build the Markdown from answers the page sends, but that adds a round trip and still leaves the body free text over REST and gh.

## Consequences

- An issue filed through a form on Ghost reads byte for byte as it would on GitHub; the web module that writes it is tested against an issue GitHub filed (vercel/next.js#73757). GitHub stores web form bodies with CRLF line endings and Ghost writes LF, which renders the same.
- Anyone using the API or gh can open an issue that skips a form's required fields, as on GitHub.
- A form that breaks GitHub's syntax is left out of the chooser and GraphQL, and its errors show on the file's page in the code browser, the way CODEOWNERS errors do.
- GraphQL `Repository.issueTemplates` lists Markdown templates only, as GitHub's does; gh cannot fill in a form.
