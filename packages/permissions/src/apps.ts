import slugify from "slugify";

/** Ghost App permissions under GitHub's names, with the levels each allows. `write` includes `read`; `metadata: read` is always granted. */
export const APP_PERMISSIONS = {
  metadata: ["read"],
  contents: ["read", "write"],
  pull_requests: ["read", "write"],
  issues: ["read", "write"],
  statuses: ["read", "write"],
  checks: ["read", "write"],
  members: ["read"],
  administration: ["read", "write"],
} as const;

export type AppPermission = keyof typeof APP_PERMISSIONS;
export type AppPermissions = Partial<Record<AppPermission, "read" | "write">>;

/** An app's slug, made once from its name: accented letters transliterated, every other run of characters one hyphen. The bot is `slug[bot]`. Empty when the name has no letter or digit. */
export function appSlug(name: string) {
  return slugify(name, { lower: true, strict: true });
}

/** The app slug a bot username belongs to, or null when the username is not a bot's. */
export function botAppSlug(username: string) {
  return /^(.+)\[bot\]$/.exec(username)?.[1] ?? null;
}

/** What an organization slug may hold. Brackets stay out so no organization can take a name of the form `slug[bot]`, which belongs to an app's bot. */
export const ORGANIZATION_SLUG_PATTERN = /^[a-zA-Z0-9_.-]+$/;

export const APP_CATEGORIES = [
  "api-management",
  "chat",
  "code-quality",
  "code-review",
  "continuous-integration",
  "dependency-management",
  "deployment",
  "monitoring",
  "project-management",
  "publishing",
  "security",
  "testing",
  "utilities",
] as const;

export type AppCategory = (typeof APP_CATEGORIES)[number];

export const APP_LISTING_LIMITS = {
  shortDescription: 120,
  longDescription: 10_000,
  screenshots: 5,
  categories: 2,
  screenshotBytes: 5 * 1024 * 1024,
} as const;
