import { describe, expect, it } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import type { IssueFormElement } from "@/types/issue";
import { IssueFormFields } from "./issue-form-fields";

const body: IssueFormElement[] = [
  {
    type: "input",
    id: "version",
    label: "Version",
    description: "Which release",
    placeholder: "",
    value: "",
    required: true,
  },
  {
    type: "checkboxes",
    id: "terms",
    label: "Terms",
    description: "",
    options: [
      {
        label: "I read the [guide](https://example.com/guide)",
        required: true,
      },
      { label: "Optional", required: false },
    ],
  },
  {
    type: "dropdown",
    id: null,
    label: "Browsers",
    description: "",
    options: ["Firefox", "Chrome"],
    multiple: true,
    default: null,
    required: true,
  },
];

/** The opening tag of the control with `id`, whatever order its attributes come in. */
function tagWithId(html: string, id: string) {
  return html.match(new RegExp(`<[a-z]+[^>]*\\sid="${id}"[^>]*>`))![0];
}

function render(missing: number[]) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <IssueFormFields
        body={body}
        answers={["", [false, false], []]}
        onChange={() => {}}
        missing={missing}
        disabled={false}
        repository={{ username: "me", repo: "app" }}
      />
    </QueryClientProvider>,
  );
}

describe("IssueFormFields", () => {
  it("names a checkbox group by its legend and lets the submit check focus it", () => {
    const html = render([]);
    expect(html).toMatch(/<fieldset[^>]*id="issue-form-1"[^>]*tabindex="-1"/);
    expect(html).toMatch(/<legend[^>]*>Terms/);
  });

  it("marks what is required on each control, and only the options that are", () => {
    const html = render([]);
    expect(tagWithId(html, "issue-form-0")).toContain('aria-required="true"');
    expect(tagWithId(html, "issue-form-2")).toContain('aria-required="true"');
    expect(
      html
        .match(/role="checkbox"[^>]*/g)!
        .map((tag) => /aria-required="true"/.test(tag)),
    ).toEqual([true, false]);
  });

  it("points each missing control at its description and its error", () => {
    const html = render([0, 1, 2]);
    expect(tagWithId(html, "issue-form-0")).toContain(
      'aria-describedby="issue-form-0-description issue-form-0-error"',
    );
    expect(html).toContain('id="issue-form-0-error"');
    expect(tagWithId(html, "issue-form-1")).toContain(
      'aria-describedby="issue-form-1-error"',
    );
    expect(tagWithId(html, "issue-form-2")).toContain('aria-invalid="true"');
  });

  it("renders Markdown in checkbox labels", () => {
    expect(render([])).toContain(
      '<a href="https://example.com/guide">guide</a>',
    );
  });
});
