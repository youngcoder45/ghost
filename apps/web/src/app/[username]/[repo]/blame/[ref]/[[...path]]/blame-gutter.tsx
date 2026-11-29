import { Layers2 } from "lucide-react";
import Link from "next/link";

import { FromNowHoverCard } from "@/components/from-now-card";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import type { components } from "@/lib/api/v1";
import { revisionHref } from "@/lib/revision";
import { cn } from "@/lib/utils";

/** Oldest first: the bar beside a range warms as its commit gets newer. */
export const HEAT = [
  "border-l-orange-500/15",
  "border-l-orange-500/30",
  "border-l-orange-500/50",
  "border-l-orange-500/75",
  "border-l-orange-500",
];

/** The commit behind a run of lines, on one line as tall as a line of code: when, who, what, and a way to blame the file before it. */
export function BlameGutter({
  commit,
  count,
  heat,
  base,
}: {
  commit: components["schemas"]["BlameCommitDTO"];
  count: number;
  /** Index into {@link HEAT}. */
  heat: number;
  base: string;
}) {
  return (
    <td
      rowSpan={count}
      className={cn(
        "border-r border-l-4 py-0.5 pr-1 pl-2 align-top font-sans text-xs",
        HEAT[heat],
      )}
    >
      <div className="flex h-5 w-72 items-center gap-1.5">
        <FromNowHoverCard
          date={commit.authoredAt}
          className="w-[5.25rem] shrink-0 truncate text-muted-foreground"
        />
        <Avatar className="size-4" title={commit.authorName}>
          <AvatarFallback className="text-[9px]">
            {commit.authorName
              .split(/\s+/)
              .map((word) => word[0])
              .join("")
              .slice(0, 2)
              .toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <Link
          href={`${base}/commit/${commit.sha}`}
          title={`${commit.subject}\n${commit.authorName} · ${commit.sha.slice(0, 7)}`}
          className="min-w-0 flex-1 truncate hover:text-primary hover:underline"
        >
          {commit.subject}
        </Link>
        {commit.previous ? (
          <Link
            href={revisionHref(
              base,
              "blame",
              commit.previous.sha,
              commit.previous.path,
            )}
            aria-label="Blame prior to this change"
            title="Blame prior to this change"
            className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Layers2 className="size-3.5" />
          </Link>
        ) : (
          // the commit added the file: nothing came before it, but the column keeps its width
          <span className="size-5 shrink-0" />
        )}
      </div>
    </td>
  );
}

/** The scale {@link BlameGutter} colours ranges with. */
export function BlameAgeLegend() {
  return (
    <div className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
      Older
      <div className="flex gap-0.5">
        {HEAT.map((heat) => (
          <span key={heat} className={cn("h-3 border-l-4", heat)} />
        ))}
      </div>
      Newer
    </div>
  );
}
