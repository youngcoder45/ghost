import Link from "next/link";

/** Sends the owner to the app's public page once it is listed, and to the marketplace to see what listing looks like until then. */
export function AppMarketplaceLink({
  slug,
  listed,
}: {
  slug: string;
  listed: boolean;
}) {
  return (
    <Link
      href={listed ? `/apps/${slug}` : "/apps"}
      className="text-sm text-muted-foreground hover:underline"
    >
      {listed ? "View in marketplace" : "Browse the marketplace"}
    </Link>
  );
}
