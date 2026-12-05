import type { AppCategory } from "@ghost/permissions";

/** "code-review" reads as "Code review", and a leading acronym keeps its case: "API management". */
export function categoryLabel(slug: AppCategory) {
  const words = slug.replaceAll("-", " ");
  return (words.charAt(0).toUpperCase() + words.slice(1)).replace(
    /^Api\b/,
    "API",
  );
}
