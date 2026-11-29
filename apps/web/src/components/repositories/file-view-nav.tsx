import { History } from "lucide-react";
import Link from "next/link";

import { revisionHref } from "@/lib/revision";
import { cn } from "@/lib/utils";

type View = "preview" | "code" | "blame";

/** Switches a text file between its rendered Markdown, its source and its blame. `markdown` adds the preview, and moves the source to `?plain=1`. */
export function FileViewNav({
  base,
  revision,
  path,
  view,
  markdown,
}: {
  base: string;
  revision: string;
  path: string;
  view: View;
  markdown: boolean;
}) {
  const blob = revisionHref(base, "blob", revision, path);
  const views: { value: View; label: string; href: string }[] = [
    ...(markdown
      ? [{ value: "preview" as const, label: "Preview", href: blob }]
      : []),
    {
      value: "code",
      label: "Code",
      href: markdown ? `${blob}?plain=1` : blob,
    },
    {
      value: "blame",
      label: "Blame",
      href: revisionHref(base, "blame", revision, path),
    },
  ];

  return (
    <div className="flex rounded-md border p-0.5 text-xs">
      {views.map(({ value, label, href }) => (
        <Link
          key={value}
          href={href}
          aria-current={value === view ? "page" : undefined}
          className={cn(
            "rounded px-2 py-0.5",
            value === view ? "bg-muted font-medium" : "text-muted-foreground",
          )}
        >
          {label}
        </Link>
      ))}
    </div>
  );
}

/** The commits on `revision` that touched the file. */
export function FileHistoryLink({
  base,
  revision,
  path,
}: {
  base: string;
  revision: string;
  path: string;
}) {
  return (
    <Link
      href={revisionHref(base, "commits", revision, path)}
      className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
    >
      <History className="size-3.5" />
      History
    </Link>
  );
}
