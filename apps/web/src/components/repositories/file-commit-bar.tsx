import { GitCommitHorizontal } from "lucide-react";
import Link from "next/link";

import { FromNowHoverCard } from "@/components/from-now-card";
import type { components } from "@/lib/api/v1";

/** The newest commit to touch a file, atop each view of it, so switching between the code and its blame moves nothing. */
export function FileCommitBar({
  commit,
  base,
}: {
  commit: components["schemas"]["CommitSummaryDTO"];
  base: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2 border-b bg-muted/40 px-4 py-2.5 text-sm">
      <GitCommitHorizontal className="size-4 shrink-0 text-muted-foreground" />
      <Link
        href={`${base}/commit/${commit.sha}`}
        className="min-w-0 truncate font-medium hover:underline"
      >
        {commit.subject}
      </Link>
      <code className="shrink-0 text-xs text-muted-foreground">
        {commit.sha.slice(0, 7)}
      </code>
      <FromNowHoverCard
        date={commit.committedAt}
        className="ml-auto shrink-0 text-xs text-muted-foreground"
      />
    </div>
  );
}
