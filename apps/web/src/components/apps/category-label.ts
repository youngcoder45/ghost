import type { AppCategory } from "@ghost/permissions";

/** "code-review" reads as "Code review". */
export function categoryLabel(slug: AppCategory) {
  const words = slug.replaceAll("-", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
