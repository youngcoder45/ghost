# App marketplace, bot display and bot name safety

Ghost issue #134, "Add a bots marketplace".

## Intent

Today nobody can find a Ghost App unless they already hold its link. Every app has a public page at `/apps/:slug`, but nothing lists them, and the page shows only a name, a logo, a description and a homepage. A person deciding whether to install a bot has no privacy policy, no support contact and no way to browse.

This adds a public marketplace: owners opt their app in, fill in a listing the way GitHub Marketplace asks for one, and the app appears at `/apps` for anyone, signed in or not.

It reverses the "public but unlisted, no marketplace" decision in `docs/superpowers/specs/2026-10-25-ghost-apps-design.md` (goal 2 and its non-goals). Apps registered under that decision stay unlisted until their owner lists them.

Three smaller fixes ride along because they shape how bots look in and around the marketplace:

- The web shows a bot as `slug[bot]` with no badge. GitHub shows `slug` and a **bot** badge, while the login stays `slug[bot]`.
- Webhook payloads link a bot to `/<slug>[bot]`, a page that does not exist. It must be `/apps/<slug>`.
- An organization can be created with any characters in its slug through the API, including `[` and `]`, so it can take `ci[bot]` before an app named `ci` exists.

## Goals

1. An app owner (the user, or an admin of the owning organization) can write a listing for their app and save it as a draft.
2. A listing needs a logo, a short description, a long description (Markdown), a privacy policy URL and a support URL or email before it can be listed. Terms of service URL, up to 5 screenshots and up to 2 categories are optional.
3. Listing is opt-in and off by default. Listing takes effect at once, with no review. The owner can unlist at any time, and the draft is kept.
4. `/apps` is a public marketplace page: a grid of listed apps (logo, name, owner, short description), a search box over name and short description, a category filter, newest listed first, paged.
5. `/apps/:slug` shows the listing when there is one: long description, screenshots, privacy policy, terms and support links, and the permissions and events the app asks for, before Install. Unlisted apps keep their current page, reachable by link only.
6. Everywhere the web shows a bot's name, it shows `slug` and a **bot** badge, linking to `/apps/slug`. A bot's profile URL `/<slug>[bot]` redirects to `/apps/<slug>`.
7. Webhook payloads give a bot's `htmlUrl` as `<web>/apps/<slug>`.
8. Organization slugs follow the username character rule, and app registration refuses a slug whose `slug[bot]` is already taken by any account.
9. The docs (`apps/docs`, Ghost Apps section) and the changelog describe listing and the marketplace.

## Non-goals

- Review or approval of listings by Ghost. Decided: listings go live at once.
- Removing someone else's listing from inside Ghost. Ghost has no site-admin role; delisting spam is a manual database change for now.
- Paid plans, pricing, verified publishers, ratings, install counts.
- GitHub's Marketplace REST and GraphQL APIs (`/marketplace_listing/...`).
- Full-text or Zoekt search. Listed apps will number in the hundreds at most; a case-insensitive match is enough.
- Changing a bot's stored username. It stays `slug[bot]`, as GitHub's does, so Octokit and Probot apps comparing `sender.login`, CODEOWNERS entries like `@slug[bot]`, and the REST and GraphQL layers keep working.
- Listing OAuth apps. Only Ghost Apps (which have bots) are listed.

## Anti-goals

- **An app listed without its owner choosing to.** No migration, default or backfill may list an existing app.
- **A listed app missing a required field.** The server enforces the requirements, not only the form. Clearing a required field, or removing the logo, while listed is refused.
- **A bot that looks like a person**, or a person who looks like a bot. Every web surface that shows the bot's name shows the badge; no human or organization name can end in `[bot]`.
- **Listing data leaking into the app's security path.** Installation, tokens and webhooks never read the listing table.

## Constraints

- `docs/code-standards.md`, in full, for every file touched.
- Ghost Apps' existing public route `/api/apps/:slug` stays anonymous and keeps its shape; listing fields are added to it, not moved.
- Users, organizations and bots share one namespace (ADR 0022).
- New tables and columns are snake_case (ADR 0030); timestamps are timestamptz (ADR 0018).
- Infra or env changes, if any, are mirrored to `docker` and `apps/*/Dockerfile` (rule 11). None are expected.

## Approaches considered

**A. A separate `app_listing` table (picked).** One row per app holding the listing, with `listed_at` null when unlisted. Drafts and unlisting fall out of it, the marketplace query reads one small table, and the `app` table that installation, token and webhook code reads is untouched. Costs a join on the detail page and a second form section with its own save.

**B. Nullable columns and a `listed` flag on `app`.** Fewer files and one save, but every listing rule becomes a constraint on a table the security-sensitive code reads, and `AppDTO` grows fields most callers ignore.

Picked A (user decision, 2026-12-05): the marketplace will grow features of its own, and keeping them off `app` keeps them away from the security-sensitive code.

Search through Zoekt or Postgres full-text search was dropped: the scale does not need it.

## Design

### Data

`app_listing`, one row per app (`app_id` primary key, cascade on app delete):

| Column                     | Notes                                                                                                                                                                                   |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `short_description`        | Required to list. Up to 120 characters.                                                                                                                                                 |
| `long_description`         | Markdown. Required to list. Up to 10,000 characters.                                                                                                                                    |
| `privacy_policy_url`       | `https` URL. Required to list.                                                                                                                                                          |
| `support_url`              | `https` URL or `mailto:` address. Required to list.                                                                                                                                     |
| `terms_url`                | `https` URL. Optional.                                                                                                                                                                  |
| `categories`               | `text[]`, 0 to 2 values from a fixed list (below).                                                                                                                                      |
| `listed_at`                | timestamptz, null when unlisted.                                                                                                                                                        |
| `first_listed_at`          | timestamptz, set the first time the app is listed and never changed after. The marketplace sorts by it, so unlisting and listing again does not move an app to the top (Claude's call). |
| `created_at`, `updated_at` |                                                                                                                                                                                         |

The app's existing `description` and the listing's `short_description` are separate (Claude's call). When a draft is first created, `short_description` is filled from `description` (cut to 120 characters). While listed, `/apps/:slug` uses `short_description` in its header and page metadata and shows `long_description` as the body in place of `description`. While unlisted, the page stays as it is today. Search matches `name` and `short_description`.

`app_listing_screenshot`: `id`, `app_id`, `position`, `url`, `created_at`; up to 5 per app, ordered by `position`.

Any listing field may be empty while unlisted. A database check enforces that `listed_at` is null unless the four required fields are set; the service also checks the app's `logo_url` before listing and refuses logo removal while listed.

A deleted app (`app.deleted_at` set) is never shown in the marketplace, whatever its listing says.

Categories (Claude's call, after GitHub Marketplace's): `api-management`, `chat`, `code-quality`, `code-review`, `continuous-integration`, `dependency-management`, `deployment`, `monitoring`, `project-management`, `publishing`, `security`, `testing`, `utilities`. Defined once in `packages/permissions` (or wherever app constants already live) and shared by API and web.

### API (Ghost's own API, `apps/api/src/resources/apps`)

- `GET /api/apps` gains an anonymous public listing. Since `AppsController`'s `GET /api/apps` is the owner's list and `CookieOnly`, the public list is a new route on `PublicAppsController` (Claude's call: `GET /api/marketplace/apps`, to avoid sharing a path with the owner list). Query: `q`, `category`, `cursor`. Returns listed, non-deleted apps, newest `listed_at` first, keyset-paged with the existing pagination helpers.
- `GET /api/apps/:slug` (public) adds a `listing` object, null when unlisted: the descriptions, links, categories and screenshot URLs. Unlisted drafts are never returned here.
- Owner routes on `AppsController` (and `OrganizationAppsController` where org apps have their own routes):
  - `GET /api/apps/:slug/listing`: the draft, as the owner sees it.
  - `PUT /api/apps/:slug/listing`: save the draft fields.
  - `PUT /api/apps/:slug/listing/listed` and `DELETE` of the same: list and unlist. Listing fails with 422 naming each missing requirement.
  - `POST /api/apps/:slug/listing/screenshots` (upload), `DELETE .../screenshots/:id`, and a reorder (Claude's call: `PUT .../screenshots/order` with the id list).
- Screenshots reuse the storage service and the image checks the app logo uses (`apps.service.ts`, `setLogo`), PNG or JPEG, but under their own key prefix. `AvatarStorageService.store` deletes every other object under an owner's prefix (`removeAll`), so storing screenshots under `app.id` as the logo does would delete the logo and the earlier screenshots. The screenshot upload route gets its own body limit (Claude's call: 5 MB). The apps module's current limit is `AVATAR_MAX_BYTES` (2 MB), which full-size screenshots often exceed.
- A new `AppListingsService` in `services/` (or under `resources/apps`, matching where `AppsService` lives) owns the listing; `AppsService` stays about the app.

### Web (`apps/web`)

- `/apps/page.tsx`: the marketplace. Grid of cards, search box, category chips, cursor pagination with the existing `CursorPagination`. Empty state for no results. Loading skeleton (rule 10). Linked from the app header (Claude's call: an "Apps" or "Marketplace" link) and from the app settings page.
- `/apps/[slug]/page.tsx`: when `listing` is set, adds the long description (rendered with the existing Markdown renderer), a screenshot strip, a sidebar with categories, privacy policy, terms and support links, and a permissions-and-events summary reusing the component the install page uses. The comment "There is no directory of apps" is updated.
- App settings (`components/apps/app-detail.tsx` and friends): a "Marketplace listing" section with the fields, screenshot uploads, a list/unlist switch, and a checklist of what is still missing before listing is allowed.

### Bot display

- `UserLink` (`apps/web/src/components/users/user-link.tsx`) shows `slug` and a **bot** badge for a bot and links to `/apps/slug`. Its doc comment already promises the badge.
- The bot test stays "the username ends in `[bot]`", as `UserLink` and `toUserRest` do now. Once goal 8 lands only bots can hold `[`, so the name alone is a sound test and no DTO needs a new `kind` field (Claude's call; replaces an earlier idea of reading `kind`).
- The builder audits places that render a username without `UserLink` (for example the mention suggestions in `markdown-editor.tsx`) and makes them show the badge, or use `UserLink`, where a bot can appear.
- `/[username]` for a `…[bot]` name redirects to `/apps/<slug>`.
- A deleted app's bot keeps linking to `/apps/<slug>`, which shows "not found", as `UserLink` does today. A tombstone page is out of scope (Claude's call).

### Webhooks

`WebhookFanoutService.userRef` (`apps/api/src/services/webhooks/webhook-fanout.service.ts:721`) gives a bot `htmlUrl: <web>/apps/<slug>`, using the same rule as `toUserRest` in `apps/api/src/lib/github/rest.ts`. The rule is written once and shared (rule 1).

### Name safety

- Organization slugs are refused on create and rename unless they match the username character rule (`^[a-zA-Z0-9_.]+$`, Better Auth's default validator, also applied by the web's slug field). Enforced in `beforeCreateOrganization` / `beforeUpdateOrganization` alongside `assertNameFree` (`apps/api/src/lib/auth.ts:518`). The web's organization slug field (`components/auth/organization/slug-field.tsx`) is brought in line: today it slugifies to `[a-z0-9-]`, and `-` must stay allowed for organizations if existing organizations use it; the builder checks existing slugs and widens the rule to include `-` if any do (Claude's call: the rule for organizations is `^[a-zA-Z0-9_.-]+$`, which still excludes `[` and `]`).
- Existing organizations are not renamed. A migration adds a check constraint enforcing the organization rule on `organization.slug`, so a deployment with any slug containing `[` or `]` fails loudly at migration time instead of showing that organization as a bot (Claude's call). Renaming such an organization is out of scope and would be done by hand.
- `AppsService.create` refuses a slug when any user or organization already holds `slug[bot]`, case ignored, with a 422.

### Docs and changelog

- `apps/docs/content/docs/apps/`: a "Listing your app" page (requirements, categories, screenshots, unlisting), and the index page mentions the marketplace.
- `apps/web/src/app/changelog/entries.ts`: an entry for the marketplace and bot badges.
- The 2026-10-25 Ghost Apps spec gets a note that goal 2 was superseded by this design.

## Testing

Every branch reached in tests (rule 7). In particular:

- Listing refused with each required field missing, and with no logo; logo removal and clearing a required field refused while listed.
- The public list never returns unlisted or deleted apps, and anonymous callers can read it; draft fields never appear on the public app route.
- Owner routes refuse non-owners and non-admins of the owning organization.
- Search and category filter; paging.
- Organization slug with `[`, `]` or other refused characters refused on create and rename; app registration refused when `slug[bot]` is taken.
- Webhook `sender` and `author` `htmlUrl` for a bot.
- Web: `UserLink` bot rendering, marketplace page, listing form checklist.

## Left to the builder

- Exact route names where marked as Claude's call, provided they follow the existing controllers.
- Card and page layout within the existing design system.
- Where the category constant lives, as long as API and web share one definition.
