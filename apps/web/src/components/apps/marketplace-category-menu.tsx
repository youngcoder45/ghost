"use client";

import { APP_CATEGORIES, type AppCategory } from "@ghost/permissions";
import { ListFilter } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { categoryLabel } from "@/components/apps/category-label";
import { marketplaceHref } from "@/components/apps/marketplace-href";
import { Button } from "@/components/ui/button";
import {
  CommandDialog,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

/** The category filter on a phone, where the sidebar does not fit: a button opening a searchable menu. */
export function MarketplaceCategoryMenu({
  query,
  category,
  className,
}: {
  query: string;
  category: AppCategory | undefined;
  className?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const choose = (value?: AppCategory) => {
    setOpen(false);
    router.push(marketplaceHref(query, value));
  };

  return (
    <>
      <Button
        variant="outline"
        className={className}
        onClick={() => setOpen(true)}
      >
        <ListFilter data-icon="inline-start" />
        {category ? categoryLabel(category) : "Filter"}
      </Button>
      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Filter apps"
        description="Show apps in one category."
      >
        <CommandInput placeholder="Search categories" />
        <CommandList>
          <CommandEmpty>No categories found</CommandEmpty>
          <CommandItem
            value="All apps"
            checked={!category}
            onSelect={() => choose()}
          >
            All apps
          </CommandItem>
          {APP_CATEGORIES.map((value) => (
            <CommandItem
              key={value}
              value={categoryLabel(value)}
              checked={value === category}
              onSelect={() => choose(value)}
            >
              {categoryLabel(value)}
            </CommandItem>
          ))}
        </CommandList>
      </CommandDialog>
    </>
  );
}
