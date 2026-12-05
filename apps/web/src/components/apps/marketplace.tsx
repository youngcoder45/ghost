import { APP_CATEGORIES, type AppCategory } from "@ghost/permissions";
import Form from "next/form";
import Link from "next/link";
import { Search } from "lucide-react";

import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { ProfileAvatar } from "@/components/users/profile-avatar";
import type { components } from "@/lib/api/v1";
import { cn } from "@/lib/utils";

const chipClass = (pressed: boolean) =>
  cn(
    "rounded-full border px-3 py-1 text-sm hover:bg-accent",
    pressed && "border-foreground bg-accent font-medium",
  );

const categoryLabel = (slug: AppCategory) => {
  const words = slug.replaceAll("-", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** The marketplace's search, category chips and grid. Search is a GET form, so it works without JS. */
export function Marketplace({
  apps,
  query,
  category,
}: {
  apps: components["schemas"]["MarketplaceAppDTO"][];
  query: string;
  category: AppCategory | undefined;
}) {
  const chipHref = (value?: AppCategory) => {
    const search = new URLSearchParams([
      ...(query ? [["q", query]] : []),
      ...(value ? [["category", value]] : []),
    ]).toString();
    return search ? `/apps?${search}` : "/apps";
  };

  return (
    <div className="flex flex-col gap-6">
      <Form action="/apps">
        {category && <input type="hidden" name="category" value={category} />}
        <InputGroup>
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            key={query}
            type="search"
            name="q"
            defaultValue={query}
            placeholder="Search apps"
            aria-label="Search apps"
          />
        </InputGroup>
      </Form>

      <div className="flex flex-wrap gap-2">
        <Link
          href={chipHref()}
          aria-pressed={!category}
          className={chipClass(!category)}
        >
          All
        </Link>
        {APP_CATEGORIES.map((value) => (
          <Link
            key={value}
            href={chipHref(value)}
            aria-pressed={value === category}
            className={chipClass(value === category)}
          >
            {categoryLabel(value)}
          </Link>
        ))}
      </div>

      {apps.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          No apps found
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {apps.map((app) => (
            <li
              key={app.slug}
              className="relative flex gap-3 rounded-lg border p-4 hover:bg-accent/50"
            >
              <ProfileAvatar
                name={app.name}
                image={app.logoUrl}
                className="size-12 rounded-xl"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <Link
                  href={`/apps/${app.slug}`}
                  className="truncate font-medium after:absolute after:inset-0 hover:underline"
                >
                  {app.name}
                </Link>
                <span className="truncate text-xs text-muted-foreground">
                  {app.owner.login}
                </span>
                {app.shortDescription && (
                  <p className="line-clamp-2 text-sm text-muted-foreground">
                    {app.shortDescription}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function MarketplaceSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <Skeleton className="h-9 w-full" />
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: 8 }).map((_, index) => (
          <Skeleton key={index} className="h-7 w-24 rounded-full" />
        ))}
      </div>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, index) => (
          <li key={index} className="flex gap-3 rounded-lg border p-4">
            <Skeleton className="size-12 rounded-xl" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-3 w-full" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
