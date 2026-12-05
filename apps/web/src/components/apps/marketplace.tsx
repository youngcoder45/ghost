import { APP_CATEGORIES, type AppCategory } from "@ghost/permissions";
import Link from "next/link";

import { categoryLabel } from "@/components/apps/category-label";
import { MarketplaceCategoryMenu } from "@/components/apps/marketplace-category-menu";
import { marketplaceHref } from "@/components/apps/marketplace-href";
import { CursorPagination } from "@/components/cursor-pagination";
import { SearchForm } from "@/components/search/search-form";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { ProfileAvatar } from "@/components/users/profile-avatar";
import type { components } from "@/lib/api/v1";
import { cn } from "@/lib/utils";

/** The marketplace: search, categories in a sidebar (a menu on a phone), and apps as rows. */
export function Marketplace({
  apps,
  query,
  category,
  cursor,
  nextCursor,
}: {
  apps: components["schemas"]["MarketplaceAppDTO"][];
  query: string;
  category: AppCategory | undefined;
  cursor: string | undefined;
  nextCursor: string | null | undefined;
}) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex gap-2">
        <SearchForm
          action="/apps"
          placeholder="Search apps"
          query={query}
          hidden={{ category }}
          required={false}
          autoSubmit
          className="flex-1"
        />
        <MarketplaceCategoryMenu
          query={query}
          category={category}
          className="md:hidden"
        />
      </div>

      <div className="flex gap-8">
        <nav aria-label="Categories" className="hidden w-52 shrink-0 md:block">
          <ul className="flex flex-col gap-0.5">
            {[undefined, ...APP_CATEGORIES].map((value) => (
              <li key={value ?? "all"}>
                <Link
                  href={marketplaceHref(query, value)}
                  aria-current={value === category ? "page" : undefined}
                  className={cn(
                    "block rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground",
                    value === category &&
                      "bg-accent font-medium text-foreground",
                  )}
                >
                  {value ? categoryLabel(value) : "All apps"}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {apps.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              No apps found
            </p>
          ) : (
            <ul>
              {apps.map((app, index) => (
                <li key={app.slug}>
                  {index > 0 && <Separator />}
                  <div className="relative -mx-2 flex items-center gap-3 rounded-md px-2 py-3 hover:bg-accent/50">
                    <ProfileAvatar
                      name={app.name}
                      image={app.logoUrl}
                      className="size-10 rounded-lg"
                    />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <p className="truncate text-sm">
                        <Link
                          href={`/apps/${app.slug}`}
                          className="font-medium after:absolute after:inset-0"
                        >
                          {app.name}
                        </Link>
                        <span className="text-muted-foreground">
                          {" "}
                          · {app.owner.login}
                        </span>
                      </p>
                      <p className="truncate text-sm text-muted-foreground">
                        {app.shortDescription}
                      </p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <CursorPagination
            pathname="/apps"
            params={{ q: query, category }}
            cursor={cursor}
            nextCursor={nextCursor}
          />
        </div>
      </div>
    </div>
  );
}

export function MarketplaceSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <Skeleton className="h-9 w-full" />
      <div className="flex gap-8">
        <div className="hidden w-52 shrink-0 flex-col gap-2 md:flex">
          {Array.from({ length: APP_CATEGORIES.length + 1 }).map((_, index) => (
            <Skeleton key={index} className="h-6 w-36" />
          ))}
        </div>
        <ul className="flex min-w-0 flex-1 flex-col">
          {Array.from({ length: 8 }).map((_, index) => (
            <li key={index}>
              {index > 0 && <Separator />}
              <div className="flex items-center gap-3 py-3">
                <Skeleton className="size-10 rounded-lg" />
                <div className="flex flex-1 flex-col gap-2">
                  <Skeleton className="h-4 w-48" />
                  <Skeleton className="h-3 w-full" />
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
