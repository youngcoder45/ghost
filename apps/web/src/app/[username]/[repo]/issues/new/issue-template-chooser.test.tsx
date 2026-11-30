import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { IssueTemplateChooser } from "./issue-template-chooser";

describe("IssueTemplateChooser", () => {
  it("keeps the link's prefills on each choice, replacing only the choice", () => {
    const html = renderToStaticMarkup(
      <IssueTemplateChooser
        username="me"
        repo="app"
        chooser={{
          directory: ".github/ISSUE_TEMPLATE",
          templates: [
            {
              kind: "markdown",
              file: "bug.md",
              name: "Bug",
              about: "",
              title: "",
              body: "",
              labels: [],
              assignees: [],
            },
          ],
          contactLinks: [],
          blankIssuesEnabled: true,
        }}
        query={new URLSearchParams("title=Failure&body=&blank=1")}
      />,
    );
    expect(html).toContain(
      'href="/me/app/issues/new?title=Failure&amp;body=&amp;template=bug.md"',
    );
    expect(html).toContain(
      'href="/me/app/issues/new?title=Failure&amp;body=&amp;blank=1"',
    );
  });
});
