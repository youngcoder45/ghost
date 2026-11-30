import { ExternalLinkIcon } from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";

import { Button } from "@/components/ui/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemSeparator,
  ItemTitle,
} from "@/components/ui/item";
import type { IssueTemplateChooser as Chooser } from "@/types/issue";

export function IssueTemplateChooser({
  username,
  repo,
  chooser,
  query,
}: {
  username: string;
  repo: string;
  chooser: Chooser;
  /** The page's own query, whose prefills carry over to whichever choice is made. */
  query: URLSearchParams;
}) {
  const hrefWith = (key: "template" | "blank", value: string) => {
    const next = new URLSearchParams(query);
    next.delete("template");
    next.delete("blank");
    next.set(key, value);
    return `/${username}/${repo}/issues/new?${next}`;
  };
  const rows = [
    ...chooser.templates.map((template) => {
      // A Markdown template describes itself in `about`, a form in `description`.
      const about =
        template.kind === "markdown" ? template.about : template.description;
      return (
        <Item key={`template:${template.file}`}>
          <ItemContent className="min-w-0">
            <ItemTitle>{template.name}</ItemTitle>
            {about && <ItemDescription>{about}</ItemDescription>}
          </ItemContent>
          <ItemActions>
            <Button size="sm" asChild>
              <Link href={hrefWith("template", template.file)}>
                Get started
              </Link>
            </Button>
          </ItemActions>
        </Item>
      );
    }),
    ...chooser.contactLinks.map((link) => (
      <Item key={`link:${link.url}:${link.name}`}>
        <ItemContent className="min-w-0">
          <ItemTitle>{link.name}</ItemTitle>
          {link.about && <ItemDescription>{link.about}</ItemDescription>}
        </ItemContent>
        <ItemActions>
          <Button size="sm" variant="outline" asChild>
            <a href={link.url} target="_blank" rel="noopener noreferrer">
              Open
              <ExternalLinkIcon />
            </a>
          </Button>
        </ItemActions>
      </Item>
    )),
  ];

  return (
    <div className="flex flex-col gap-3">
      <ItemGroup className="gap-0! rounded-lg border">
        {rows.map((row, index) => (
          <Fragment key={row.key}>
            {index > 0 && <ItemSeparator className="my-0!" />}
            {row}
          </Fragment>
        ))}
      </ItemGroup>
      {chooser.blankIssuesEnabled && (
        <p className="text-sm text-muted-foreground">
          Don&apos;t see your issue here?{" "}
          <Link
            href={hrefWith("blank", "1")}
            className="text-primary hover:underline"
          >
            Open a blank issue.
          </Link>
        </p>
      )}
    </div>
  );
}
