## What this changes

<!-- What does this pull request do, from the point of view of someone using Ghost? -->

## Why

<!-- The problem it solves. Link the issue it closes, for example: Closes #123 -->

## How it was tested

<!-- The tests you added or ran, and anything you checked by hand. For a UI change, add before and after screenshots. -->

## Checklist

- [ ] The change follows [the code standards](https://web.ghost.procrastinator.fyi/ghost/ghost/blob/main/docs/code-standards.md), in every file it touches.
- [ ] Every new branch is reached by a test, and the suites I touched pass (`bun run test`, `bun run test:e2e` in `apps/api` for API changes).
- [ ] `bun run lint` and `bun run check-types` pass.
- [ ] A new environment variable or workspace package is added to `apps/*/Dockerfile` and `docker/`.
- [ ] A behaviour GitHub also has matches GitHub's, or the difference is written down in `docs/`.
