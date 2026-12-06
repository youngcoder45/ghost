# App Marketplace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Owners can opt a Ghost App into a public marketplace at `/apps` with a GitHub-style listing. Bots show as `slug` with a **bot** badge and link to their app everywhere. Organization names can no longer hold bot-like characters.

**Architecture:** A new `app_listing` table (plus `app_listing_screenshot`) is owned by a new `AppListingsService`. Owner routes live in their own controller, and public reads go on `PublicAppsController` and a new marketplace controller. One shared `botAppSlug` rule in `@ghost/permissions` decides bot links for REST, GraphQL, webhooks and the web.

**Tech Stack:** NestJS + Drizzle/Postgres (`apps/api`, `packages/db`), Next.js (`apps/web`), vitest e2e (`apps/api/test`), bun test (`apps/web`, `packages/permissions`).

**Spec:** `docs/superpowers/specs/2026-12-05-app-marketplace-design.md`

## Global Constraints

- `docs/code-standards.md` in full. Pay particular attention to: no `to<format>` reshaping functions (rule 2), no concatenated or wrapped strings or comments (rules 3, 5), `@Injectable`s in `services/` and pure code in `lib/` (rule 6), every branch tested (rule 7), one component family per `.tsx` (rule 8), loading state for every suspended boundary (rule 10), controllers only pass values to services (rule 12), no function for a line or two (rule 13), one `@Controller` per file (rule 14).
- Columns are snake_case (ADR 0030); timestamps are `timestamp({ withTimezone: true })` (ADR 0018).
- A bot's stored username stays `slug[bot]`. No migration, default or backfill lists an existing app.
- Limits: short description ≤ 120 chars; long description ≤ 10,000 chars; ≤ 5 screenshots; ≤ 2 categories; screenshot upload ≤ 5 MB, PNG or JPEG.
- Categories, exactly: `api-management`, `chat`, `code-quality`, `code-review`, `continuous-integration`, `dependency-management`, `deployment`, `monitoring`, `project-management`, `publishing`, `security`, `testing`, `utilities`.
- Organization slug rule: `^[a-zA-Z0-9_.-]+$`.
- URLs: privacy policy and terms must be `https:`. Support must be `https:` or `mailto:`.
- After any API DTO or route change: `bun run --cwd apps/api openapi` then `bun run --cwd apps/web generate`.

## Review Focus

1. **Listing then editing away a requirement.** An owner clears the privacy policy or removes the logo while the app is listed. Expect 422, with the listing left unchanged (Task 4 test `refuses clearing a required field or the logo while listed`).
2. **A deleted app with a listing.** After the app is deleted, it must vanish from the marketplace and its public route must 404 (Task 6 test `never lists a deleted app`).
3. **Search input with SQL `LIKE` wildcards** (`%`, `_`). They must match literally, not as wildcards (Task 6 test `matches % and _ literally`).
4. **Screenshot upload next to the logo.** Uploading a screenshot must not delete the logo or earlier screenshots (Task 5 test `keeps the logo and earlier screenshots`).
5. **Mixed-case slug collisions.** Organization `CI[bot]`, or a user/organization named `Foo[bot]` when the app is `foo`. Refused, case ignored (Task 1 tests).

---

### Task 1: Name safety for organizations and app slugs

**Files:**

- Modify: `packages/permissions/src/apps.ts` (add `ORGANIZATION_SLUG_PATTERN`)
- Modify: `packages/permissions/src/apps.test.ts`
- Modify: `packages/db/src/schema/auth.ts:111-126` (check constraint `organization_slug_format`)
- Create: migration via `bun run --cwd packages/db db:generate` (`packages/db/drizzle/0087_*.sql`)
- Modify: `apps/api/src/lib/auth.ts:216-256, 518-523` (format check in `nameConflict` for `organization`)
- Modify: `apps/api/src/resources/apps/apps.service.ts:135-170` (refuse when `slug[bot]` taken)
- Modify: `apps/api/src/lib/apps/apps.errors.ts` (add `AppBotNameTakenError`, 422)
- Modify: `apps/web/src/components/auth/organization/slug-field.tsx:29` (client check matches the rule)
- Test: `apps/api/test/organizations.e2e-spec.ts`, `apps/api/test/apps.e2e-spec.ts`

**Interfaces:**

- Produces: `ORGANIZATION_SLUG_PATTERN: RegExp` exported from `@ghost/permissions`.

- [ ] **Step 1: Write failing tests**

`packages/permissions/src/apps.test.ts`:

```ts
test("organization slugs allow letters, digits, _ . -", () => {
  for (const ok of ["acme", "Acme_1", "a.b-c"])
    expect(ORGANIZATION_SLUG_PATTERN.test(ok)).toBe(true);
  for (const bad of ["ci[bot]", "a b", "a/b", ""])
    expect(ORGANIZATION_SLUG_PATTERN.test(bad)).toBe(false);
});
```
`organizations.e2e-spec.ts`: `it('refuses an organization slug outside the name rule, on create and rename')` checks that creating `ci${stamp}[bot]` and renaming an existing org to `a b${stamp}` each answer 422 with `code: 'NAME_INVALID'`.
`apps.e2e-spec.ts`: `it('refuses an app whose bot name a user or organization holds, case ignored')`. Insert an organization row with slug `Taken${stamp}[bot]` directly through `db` (the API now refuses it), then register an app named `taken${stamp}` and expect 422 with `code: 'APP_BOT_NAME_TAKEN'`.

- [ ] **Step 2: Run and see them fail**

Run: `bun test packages/permissions` and `bun run --cwd apps/api test:e2e -- organizations apps.e2e`
Expected: FAIL (`ORGANIZATION_SLUG_PATTERN` undefined; 200/201 instead of 422)

- [ ] **Step 3: Implement**

- Add `export const ORGANIZATION_SLUG_PATTERN = /^[a-zA-Z0-9_.-]+$/;` next to `appSlug`, and re-export it from `index.ts` if `index.ts` re-exports `apps.ts` by name.
- In `nameConflict`, when `taking === 'organization'` and the name fails the pattern, return a conflict that `assertNameFree` throws as 422 with `code: 'NAME_INVALID'`. `assertNameFree` currently throws only `NAME_ALREADY_TAKEN`, so return `{ message, code }` from `nameConflict` and update the `afterAuthHooks` caller to match.
- Add a `check("organization_slug_format", sql\`${table.slug} ~ '^[a-zA-Z0-9_.-]+$'\`)` constraint and generate the migration. If any existing row violates it, the migration fails, which is intended (spec).
- In `AppsService.create`, inside the transaction before inserting the bot, select from `user` (lower(username)) and `organization` (lower(slug)) for `lower(${slug}[bot])`. If either exists, throw `AppBotNameTakenError`.
- `slug-field.tsx`: slugify to `[a-z0-9-]` as now. The server is the authority, so no other change is needed unless the field accepts free text. If it does, validate it with `ORGANIZATION_SLUG_PATTERN`.

- [ ] **Step 4: Run tests, expect PASS** (same commands)

- [ ] **Step 5: Commit**: `git commit -m "fix(api): keep bot-like names out of organization slugs and refuse taken bot names"`

---

### Task 2: One bot-link rule, and the webhook link fix

**Files:**

- Modify: `packages/permissions/src/apps.ts` (add `botAppSlug`)
- Modify: `packages/permissions/src/apps.test.ts`
- Modify: `apps/api/src/lib/github/rest.ts:65-80`, `apps/api/src/lib/github/nodes.ts:77`
- Modify: `apps/api/src/services/webhooks/webhook-fanout.service.ts:721-737`
- Test: `apps/api/test/webhook-events.e2e-spec.ts`

**Interfaces:**

- Produces: `botAppSlug(username: string): string | null`, which returns the app slug for `slug[bot]` and null otherwise. Exported from `@ghost/permissions`. Tasks 7–9 use it on the web.

- [ ] **Step 1: Write failing tests**

```ts
test("botAppSlug reads the app slug off a bot login", () => {
  expect(botAppSlug("sync-bot[bot]")).toBe("sync-bot");
  expect(botAppSlug("ada")).toBeNull();
  expect(botAppSlug("[bot]")).toBeNull();
});
```
`webhook-events.e2e-spec.ts`: `it("links a bot sender to its app's page")`. An installed app's installation token comments on an issue. The delivered body's `sender.htmlUrl` must equal `${webUrl}/apps/${slug}`, and a human sender's must still equal `${webUrl}/${username}`.

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement**

`botAppSlug` uses `/^(.+)\[bot\]$/`. Replace the inline `replace(/\[bot\]$/, '')` and `endsWith('[bot]')` in `rest.ts` and `nodes.ts` with it. `userRef` builds `htmlUrl` as `${appUrl}/apps/${bot}` when `botAppSlug(username)` is non-null, and keeps the current URL otherwise.

- [ ] **Step 4: Run tests, expect PASS.** Also run `bun run --cwd apps/api test` to confirm the REST and GraphQL unit specs still pass.

- [ ] **Step 5: Commit**: `git commit -m "fix(api): link a bot to its app's page in webhook payloads"`

---

### Task 3: Listing schema and categories

**Files:**

- Create: `packages/db/src/schema/app-listing.ts`, and export it from the schema index
- Modify: `packages/permissions/src/apps.ts` (add `APP_CATEGORIES`, `AppCategory`, `APP_LISTING_LIMITS`)
- Create: migration via `db:generate` (`0088_*.sql`)
- Test: `packages/permissions/src/apps.test.ts`

**Interfaces:**

- Produces:
  - `schema.appListing`, with columns `appId` (pk, fk `app.id` cascade), `shortDescription`, `longDescription`, `privacyPolicyUrl`, `supportUrl`, `termsUrl` (all `text`, nullable), `categories text[] not null default '{}'`, `listedAt`, `firstListedAt` (timestamptz, nullable), `createdAt`, `updatedAt`.
  - `schema.appListingScreenshot`, with columns `id` (`als_${createId()}`), `appId` (fk cascade), `position integer not null`, `url text not null`, `createdAt`, and a unique `(app_id, position)` index.
  - `APP_CATEGORIES` (the 13 slugs, `as const`) and `APP_LISTING_LIMITS = { shortDescription: 120, longDescription: 10_000, screenshots: 5, categories: 2, screenshotBytes: 5 * 1024 * 1024 }`.
- Check constraints on `app_listing`:
  - `app_listing_complete`: `listed_at is null or (short_description, long_description, privacy_policy_url, support_url all not null)`
  - `app_listing_first_listed`: `listed_at is null or first_listed_at is not null`
- Index: `app_listing_marketplace_idx` on `(first_listed_at desc, app_id desc)` where `listed_at is not null`.

- [ ] **Step 1: Write the failing test.** `APP_CATEGORIES` has exactly the 13 values listed in Global Constraints, in that order.
- [ ] **Step 2: Run `bun test packages/permissions`, expect FAIL**
- [ ] **Step 3: Add the constants and tables, then run `bun run --cwd packages/db db:generate`.** Check that the SQL holds both checks and the partial index.
- [ ] **Step 4: Run `bun test packages/permissions` and `bun run --cwd packages/db check-types`, expect PASS**
- [ ] **Step 5: Commit**: `git commit -m "feat(db): add app listings"`

---

### Task 4: Owner listing routes (draft, list, unlist)

**Files:**

- Create: `apps/api/src/services/apps/app-listings.service.ts`
- Create: `apps/api/src/resources/apps/app-listings.controller.ts`
- Create: `apps/api/src/resources/apps/dto/app-listing.dto.ts`
- Modify: `apps/api/src/lib/apps/apps.errors.ts` (`AppListingIncompleteError` 422 carrying `missing: string[]`; `AppListedLogoRequiredError` 422)
- Modify: `apps/api/src/resources/apps/apps.service.ts` (`removeLogo` refuses while listed; make `manageable` usable by the listings service, e.g. move it to `lib/apps` as a function taking `db`, as `administeredOrganization` already is)
- Modify: `apps/api/src/resources/apps/apps.module.ts` (register both)
- Test: `apps/api/test/app-listings.e2e-spec.ts` (new; harness setup copied from `apps.e2e-spec.ts`)

**Interfaces:**

- Consumes: `schema.appListing` and `APP_LISTING_LIMITS`/`APP_CATEGORIES` (Task 3).
- Produces:
  - `AppListingDTO { shortDescription, longDescription, privacyPolicyUrl, supportUrl, termsUrl: string | null; categories: AppCategory[]; screenshots: { id: string; url: string }[]; listedAt: string | null; missing: string[] }`. `missing` lists the field names still blocking listing (`logo` included).
  - `UpdateAppListingDTO`: every field optional. Strings are validated against the limits and URL schemes, and categories against `APP_CATEGORIES` with at most 2.
  - `AppListingsService.get(userId, slug)`, `.update(userId, slug, body)`, `.list(userId, slug)`, `.unlist(userId, slug)`, each returning `AppListingDTO`.
  - Routes, all `CookieOnly` under `@Controller('apps/:slug/listing')`: `GET /`, `PUT /`, `PUT /listed`, `DELETE /listed`.

- [ ] **Step 1: Write failing e2e tests**
  - `seeds the draft's short description from the app description, cut to 120 characters`: register an app with a 150-char description; `GET` the listing and expect `shortDescription.length === 120` and `missing` to contain `logo`, `longDescription`, `privacyPolicyUrl`, `supportUrl`.
  - `refuses listing with each requirement missing`: `PUT /listed` answers 422 with `missing` equal to the missing fields.
  - `lists a complete app and sets first listed once`: fill all fields and upload the logo (`PUT /api/apps/:slug/logo` with `PNG`), then `PUT /listed` returns 200 with `listedAt` set. After `DELETE /listed` and `PUT /listed` again, the `first_listed_at` column read through `db` is unchanged.
  - `refuses clearing a required field or the logo while listed`: on a listed app, `PUT /` with `privacyPolicyUrl: null` answers 422, and `DELETE /api/apps/:slug/logo` answers 422. In both cases the stored row is unchanged.
  - `refuses bad values`: a 121-char short description, an `http:` privacy policy, a `ftp:` support URL, 3 categories and an unknown category each answer 400. `mailto:help@bot.example` is accepted as support.
  - `hides the draft from anyone but the app's managers`: another user gets 404 on all four routes. An admin of the owning organization gets 200.
- [ ] **Step 2: Run `bun run --cwd apps/api test:e2e -- app-listings`, expect FAIL**
- [ ] **Step 3: Implement.** The draft row is created on first `GET` or `PUT` with `shortDescription` seeded from `app.description?.slice(0, 120)`. `update` writes in a transaction that re-reads `listedAt`. If the app is listed and the new values would leave a required field null, it throws `AppListingIncompleteError`. The database check is the backstop. `list` computes `missing` (including `logo` from `app.logoUrl`) and throws if it is non-empty. Otherwise it sets `listedAt = now()` and `firstListedAt = coalesce(firstListedAt, now())`.
- [ ] **Step 4: Run, expect PASS**
- [ ] **Step 5: Regenerate OpenAPI and the web types; commit**: `git commit -m "feat(api): let owners draft, list and unlist an app"`

---

### Task 5: Screenshots

**Files:**

- Create: `apps/api/src/resources/apps/app-listing-screenshots.controller.ts` (`@Controller('apps/:slug/listing/screenshots')`)
- Modify: `apps/api/src/services/apps/app-listings.service.ts` (`addScreenshot`, `removeScreenshot`, `reorderScreenshots`)
- Modify: `apps/api/src/resources/apps/apps.module.ts`
- Modify: `apps/api/src/lib/apps/apps.errors.ts` (`TooManyScreenshotsError` 422, `ScreenshotNotFoundError` 404)
- Test: `apps/api/test/app-listings.e2e-spec.ts`

**Interfaces:**

- Consumes: `AvatarStorageService.store({ ownerId, contentType, body })` and `.remove(ownerId)`.
- Produces: `POST /` (raw PNG/JPEG body) → `AppListingDTO`; `DELETE /:id` → 204; `PUT /order` with `{ ids: string[] }` → `AppListingDTO`.

- [ ] **Step 1: Write failing tests**
  - `keeps the logo and earlier screenshots`: upload a logo, then two screenshots. The logo URL and both screenshot URLs each answer 200 on GET.
  - `accepts a screenshot up to 5 MB and refuses a larger one`: a 3 MB body is accepted (it is over the logo's 2 MB limit). A 5 MB + 1 byte body answers 413.
  - `caps screenshots at 5`: the sixth upload answers 422.
  - `reorders and deletes`: `PUT /order` reversing the ids returns them reversed. `DELETE` of one removes it, and its URL then answers 404. An id from another app answers 404.
- [ ] **Step 2: Run, expect FAIL**
- [ ] **Step 3: Implement.** Each screenshot is stored with `ownerId` set to its own row id (`als_…`). `store` then keeps one object per screenshot, and removal calls `avatars.remove(id)`. Insert the row first to get the id, then store the image and set `url`, all in one transaction that rolls back if storage throws. `AppsModule.configure` applies `express.raw({ type: Object.keys(AVATAR_CONTENT_TYPES), limit: APP_LISTING_LIMITS.screenshotBytes })` to this controller. It is a separate controller, so the 2 MB parser on `AppsController` never sees these routes. Reordering rewrites `position` for the given ids, which must be exactly the app's current ids, or it answers 400.
- [ ] **Step 4: Run, expect PASS**
- [ ] **Step 5: Regenerate types; commit**: `git commit -m "feat(api): add screenshots to app listings"`

---

### Task 6: Public marketplace and public listing

**Files:**

- Create: `apps/api/src/resources/apps/marketplace.controller.ts` (`@Controller('marketplace/apps')`, `@Anonymous()`)
- Modify: `apps/api/src/services/apps/app-listings.service.ts` (`marketplace({ q, category, cursor })`)
- Modify: `apps/api/src/resources/apps/apps.service.ts` (`describe` adds `listing`)
- Modify: `apps/api/src/resources/apps/dto/app.dto.ts` (`PublicAppDTO.listing: PublicAppListingDTO | null`)
- Modify: `apps/api/src/resources/apps/dto/app-listing.dto.ts` (`PublicAppListingDTO`, `MarketplaceAppDTO`, `ListMarketplaceAppsResponseDTO`)
- Test: `apps/api/test/app-listings.e2e-spec.ts`

**Interfaces:**

- Produces:
  - `GET /api/marketplace/apps?q&category&cursor` → `{ apps: MarketplaceAppDTO[]; nextCursor: string | null }`, 24 per page. `MarketplaceAppDTO { slug, name, logoUrl, shortDescription, categories, owner: AppOwnerDTO }`.
  - `PublicAppListingDTO { shortDescription, longDescription, privacyPolicyUrl, supportUrl, termsUrl, categories, screenshots: { id, url }[] }`. It is set only while listed.

- [ ] **Step 1: Write failing tests**
  - `lists only listed apps, newest first listed first, to anyone`: three apps, two listed. An anonymous `GET` returns the two in `first_listed_at desc` order. After the older one is relisted, the order is unchanged.
  - `never lists a deleted app`: list an app, then `DELETE /api/apps/:slug`. It is absent from the marketplace and `GET /api/apps/:slug` answers 404.
  - `searches name and short description, case ignored`: `q` matching only the short description finds the app, and so does `q` in another case.
  - `matches % and _ literally`: with `q=%`, no app is returned unless one has `%` in its name or short description.
  - `filters by category`; an unknown category answers 400.
  - `pages with a cursor`: after inserting 25 listed apps through `db` for speed, page two holds the remainder and its `nextCursor` is null.
  - `shows the listing on the public page only while listed`: a draft gives `listing: null`, and a listed app gives the full object with no `missing` field.
- [ ] **Step 2: Run, expect FAIL**
- [ ] **Step 3: Implement** with `keyset({ cursor, limit: 24, keys: { firstListedAt: schema.appListing.firstListedAt, appId: schema.appListing.appId } })`. Filter with `isNotNull(listedAt)` and `isNull(app.deletedAt)`, and add `ilike` on name or short description with `%`, `_` and `\` escaped in `q`. Select the response fields directly (rule 2).
- [ ] **Step 4: Run, expect PASS**
- [ ] **Step 5: Regenerate types; commit**: `git commit -m "feat(api): add the public app marketplace"`

---

### Task 7: Bot badge and bot profile redirect (web)

**Files:**

- Create: `apps/web/src/components/users/bot-badge.tsx`
- Modify: `apps/web/src/components/users/user-link.tsx:44-79`
- Modify: `apps/web/src/components/markdown-editor/markdown-editor.tsx:400-412`, plus any other raw-username render the audit finds
- Modify: `apps/web/src/app/[username]/page.tsx` (redirect)
- Test: `apps/web/src/components/users/user-link.test.tsx` (new, in the style of `cursor-pagination.test.tsx`)

**Interfaces:**

- Consumes: `botAppSlug` (Task 2).
- Produces: `<BotBadge />`, a small outline badge with the text `bot`.

- [ ] **Step 1: Write failing tests.** `UserLink` given `sync-bot[bot]` renders the text `sync-bot`, a `bot` badge and `href="/apps/sync-bot"`, with no `[bot]` in the text. Given `ada`, it renders `ada` with no badge and `href="/ada"`.
- [ ] **Step 2: Run `bun run --cwd apps/web test`, expect FAIL**
- [ ] **Step 3: Implement.** `UserLink` uses `botAppSlug`. Audit with `grep -rn "username}" apps/web/src --include='*.tsx'` and decide for each hit whether a bot can appear there (mention suggestions can; team members and the settings header cannot). Use `UserLink` or `BotBadge` where one can. In `[username]/page.tsx`, call `redirect(\`/apps/${slug}\`)`when`botAppSlug(username)` is set, before any fetch.
- [ ] **Step 4: Run, expect PASS**, and run `check-types` and `lint` for web.
- [ ] **Step 5: Commit**: `git commit -m "feat(web): show bots by name with a bot badge"`

---

### Task 8: Marketplace page (web)

**Files:**

- Create: `apps/web/src/app/apps/page.tsx`, `apps/web/src/app/apps/loading.tsx`
- Create: `apps/web/src/components/apps/marketplace.tsx` (grid, card, search and category chips; one family)
- Modify: `apps/web/src/components/app-header.tsx` (an "Apps" link to `/apps`)
- Test: `apps/web/src/components/apps/marketplace.test.tsx`

**Interfaces:**

- Consumes: `GET /api/marketplace/apps` (Task 6), `APP_CATEGORIES`, `CursorPagination` (`pathname`, `params`, `cursor`, `nextCursor`).

- [ ] **Step 1: Write failing tests.** The grid renders one card per app with its name, owner and short description, linking to `/apps/<slug>`. An empty result renders "No apps found". The selected category chip carries `aria-pressed="true"`.
- [ ] **Step 2: Run, expect FAIL**
- [ ] **Step 3: Implement.** A server page reads `q`, `category` and `cursor` from `searchParams` (read the Next docs in `node_modules/next/dist/docs/` for `PageProps` searchParams first, per `apps/web/AGENTS.md`). Search is a GET form, so it works without JS. The loading skeleton matches the grid.
- [ ] **Step 4: Run tests, `check-types`, `lint`; expect PASS**
- [ ] **Step 5: Commit**: `git commit -m "feat(web): add the app marketplace page"`

---

### Task 9: App page shows the listing (web)

**Files:**

- Modify: `apps/web/src/app/apps/[slug]/page.tsx`
- Create: `apps/web/src/components/apps/app-listing-view.tsx` (description, screenshots, sidebar)
- Test: `apps/web/src/components/apps/app-listing-view.test.tsx`

**Interfaces:**

- Consumes: `PublicAppDTO.listing` (Task 6), the existing Markdown renderer (`components/markdown.tsx`), and the permission summary component used by `apps/[slug]/installations/new`.

- [ ] **Step 1: Write failing tests.** Given a listing, the component renders the long description's Markdown, one `img` per screenshot in order, links for privacy policy, support (`mailto:` kept as is) and terms, the categories, and the permission summary. Without terms, there is no terms link.
- [ ] **Step 2: Run, expect FAIL**
- [ ] **Step 3: Implement.** While listed, the header and `generateMetadata` description use `shortDescription` and the body is `AppListingView`. While unlisted, the page is unchanged. Delete the "There is no directory of apps" comment.
- [ ] **Step 4: Run tests, `check-types`, `lint`; expect PASS**
- [ ] **Step 5: Commit**: `git commit -m "feat(web): show an app's listing on its page"`

---

### Task 10: Listing settings (web)

**Files:**

- Create: `apps/web/src/components/apps/app-listing-form.tsx`
- Create: `apps/web/src/components/apps/app-listing-screenshots.tsx`
- Modify: `apps/web/src/components/apps/app-detail.tsx` (add a "Marketplace listing" section)
- Modify: `apps/web/src/app/settings/apps/[slug]/page.tsx` and `apps/web/src/app/[username]/settings/apps/[slug]/page.tsx` (fetch `GET /api/apps/{slug}/listing`)
- Test: `apps/web/src/components/apps/app-listing-form.test.tsx`

**Interfaces:**

- Consumes: the Task 4 and Task 5 routes and `AppListingDTO.missing`.

- [ ] **Step 1: Write failing tests.** With `missing: ["logo", "privacyPolicyUrl"]`, the checklist shows both items as missing and the "List in marketplace" switch is disabled. With `missing: []`, the switch is enabled. The short description counter shows `n/120`.
- [ ] **Step 2: Run, expect FAIL**
- [ ] **Step 3: Implement** with the existing form components used by `app-fields.tsx`, using `look before you write a component` (rule 9). Screenshot upload reuses the logo picker's file handling, but without resizing to 256px.
- [ ] **Step 4: Run tests, `check-types`, `lint`; expect PASS**
- [ ] **Step 5: Commit**: `git commit -m "feat(web): let owners edit their app's listing"`

---

### Task 11: Docs, changelog and spec note

**Files:**

- Create: `apps/docs/content/docs/apps/listing.mdx` (requirements, categories, screenshots, unlisting, no review)
- Modify: `apps/docs/content/docs/apps/index.mdx` (mention the marketplace) and the section's `meta.json` if it orders pages
- Modify: `apps/web/src/app/changelog/entries.ts` (entry: marketplace and bot badges, linking `${DOCS_URL}/apps/listing`)
- Modify: `docs/superpowers/specs/2026-10-25-ghost-apps-design.md` goal 2 (add "Superseded by `2026-12-05-app-marketplace-design.md`")

- [ ] **Step 1: Write the pages.** Values must match Global Constraints exactly.
- [ ] **Step 2: Run the docs build** (`bun run --cwd apps/docs build`). Expect success, with no broken-link errors.
- [ ] **Step 3: Commit**: `git commit -m "docs: describe the app marketplace"`
