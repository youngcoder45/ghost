import { APP_CATEGORIES } from "@ghost/permissions";
import type { Metadata } from "next";

import { Marketplace } from "@/components/apps/marketplace";
import { CursorPagination } from "@/components/cursor-pagination";
import { createServerClient } from "@/lib/api/server";

export const metadata: Metadata = { title: "Apps" };

const first = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

export default async function MarketplacePage({
  searchParams,
}: PageProps<"/apps">) {
  const search = await searchParams;
  const q = first(search.q) ?? "";
  const cursor = first(search.cursor);
  const category = APP_CATEGORIES.find(
    (value) => value === first(search.category),
  );

  const client = await createServerClient();
  const { data } = await client.GET("/api/marketplace/apps", {
    params: { query: { q: q || undefined, category, cursor } },
  });

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-10 md:px-6">
      <h1 className="text-2xl font-semibold">Apps</h1>
      <Marketplace apps={data?.apps ?? []} query={q} category={category} />
      <CursorPagination
        pathname="/apps"
        params={{ q, category }}
        cursor={cursor}
        nextCursor={data?.nextCursor}
      />
    </main>
  );
}
