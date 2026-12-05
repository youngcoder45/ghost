import { ExternalLink } from "lucide-react";

import { categoryLabel } from "@/components/apps/category-label";
import { Markdown } from "@/components/markdown";
import { PermissionSummary } from "@/components/installations/permission-summary";
import type { components } from "@/lib/api/v1";

type Listing = components["schemas"]["PublicAppListingDTO"];

const linkClass =
  "flex items-center gap-1 text-sm text-muted-foreground hover:underline";

function ExternalAnchor({
  href,
  children,
}: {
  href: string;
  children: string;
}) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={linkClass}>
      {children}
      <ExternalLink className="size-3" />
    </a>
  );
}

/** A listed app's body: its description and screenshots beside the categories, permissions and links. */
export function AppListingView({
  app,
  listing,
}: {
  app: Pick<
    components["schemas"]["PublicAppDTO"],
    "name" | "homepageUrl" | "permissions"
  >;
  listing: Listing;
}) {
  const support = listing.supportUrl && new URL(listing.supportUrl);

  return (
    <div className="grid gap-8 md:grid-cols-[1fr_16rem]">
      <div className="flex min-w-0 flex-col gap-6">
        {listing.screenshots.length > 0 && (
          <ul className="flex snap-x gap-3 overflow-x-auto">
            {listing.screenshots.map((screenshot, index) => (
              <li key={screenshot.id} className="shrink-0 snap-start">
                {/* eslint-disable-next-line @next/next/no-img-element -- screenshots are served from the avatar store, whose host next/image is not configured for */}
                <img
                  src={screenshot.url}
                  alt={`${app.name} screenshot ${index + 1}`}
                  className="h-64 rounded-lg border"
                />
              </li>
            ))}
          </ul>
        )}
        {listing.longDescription && (
          <Markdown>{listing.longDescription}</Markdown>
        )}
      </div>

      <aside className="flex flex-col gap-6">
        {listing.categories.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold">Categories</h2>
            <ul className="flex flex-wrap gap-2">
              {listing.categories.map((category) => (
                <li
                  key={category}
                  className="rounded-full border px-3 py-1 text-xs"
                >
                  {categoryLabel(category)}
                </li>
              ))}
            </ul>
          </section>
        )}
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Permissions</h2>
          <PermissionSummary permissions={app.permissions} />
        </section>
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Links</h2>
          <ExternalAnchor href={app.homepageUrl}>Homepage</ExternalAnchor>
          {listing.privacyPolicyUrl && (
            <ExternalAnchor href={listing.privacyPolicyUrl}>
              Privacy policy
            </ExternalAnchor>
          )}
          {listing.termsUrl && (
            <ExternalAnchor href={listing.termsUrl}>
              Terms of service
            </ExternalAnchor>
          )}
          {listing.supportUrl && support && (
            <ExternalAnchor href={listing.supportUrl}>
              {support.protocol === "mailto:" ? support.pathname : support.host}
            </ExternalAnchor>
          )}
        </section>
      </aside>
    </div>
  );
}
