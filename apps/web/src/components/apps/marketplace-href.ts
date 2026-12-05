import type { AppCategory } from "@ghost/permissions";

/** The marketplace URL for a search and a category, shared by the sidebar links and the mobile filter menu. */
export function marketplaceHref(query: string, category?: AppCategory) {
  const search = new URLSearchParams([
    ...(query ? [["q", query]] : []),
    ...(category ? [["category", category]] : []),
  ]).toString();
  return search ? `/apps?${search}` : "/apps";
}
