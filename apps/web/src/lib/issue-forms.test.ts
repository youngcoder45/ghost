import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import type { IssueFormElement } from "@/types/issue";
import {
  type IssueFormAnswer,
  initialAnswers,
  issueFormBody,
  missingRequired,
} from "./issue-forms";

const body: IssueFormElement[] = [
  { type: "markdown", value: "Thanks!" },
  {
    type: "input",
    id: "version",
    label: "Version",
    description: "",
    placeholder: "",
    value: "",
    required: true,
  },
  {
    type: "textarea",
    id: null,
    label: "What happened?",
    description: "",
    placeholder: "",
    value: "",
    render: null,
    required: false,
  },
  {
    type: "textarea",
    id: "logs",
    label: "Logs",
    description: "",
    placeholder: "",
    value: "",
    render: "shell",
    required: false,
  },
  {
    type: "dropdown",
    id: null,
    label: "Browsers",
    description: "",
    options: ["Firefox", "Chrome", "Safari"],
    multiple: true,
    default: null,
    required: false,
  },
  {
    type: "dropdown",
    id: null,
    label: "OS",
    description: "",
    options: ["Linux", "macOS"],
    multiple: false,
    default: null,
    required: false,
  },
  {
    type: "checkboxes",
    id: null,
    label: "Terms",
    description: "",
    options: [
      { label: "I agree", required: true },
      { label: "Spam me", required: false },
    ],
  },
];

describe("issueFormBody", () => {
  it("writes GitHub's Markdown", () => {
    expect(
      issueFormBody(body, [
        null,
        "1.2.3",
        "",
        "boom",
        [0, 2],
        [],
        [true, false],
      ]),
    ).toBe(
      [
        "### Version",
        "",
        "1.2.3",
        "",
        "### What happened?",
        "",
        "_No response_",
        "",
        "### Logs",
        "",
        "```shell",
        "boom",
        "```",
        "",
        "",
        "### Browsers",
        "",
        "Firefox, Safari",
        "",
        "### OS",
        "",
        "_No response_",
        "",
        "### Terms",
        "",
        "- [X] I agree",
        "- [ ] Spam me",
      ].join("\n"),
    );
  });

  it("leaves an empty render field unfenced", () => {
    expect(
      issueFormBody(body, [null, "1", "", "  ", [], [1], [true, true]]),
    ).toContain("### Logs\n\n_No response_");
  });

  it("rebuilds an issue GitHub filed through a form, byte for byte", () => {
    const fixtures = path.join(import.meta.dir, "__fixtures__");
    const elements: IssueFormElement[] = JSON.parse(
      readFileSync(path.join(fixtures, "next-bug-report.form.json"), "utf8"),
    );
    const filed = readFileSync(
      path.join(fixtures, "next-issue-73757.md"),
      "utf8",
    );
    // Answers are kept as typed, so a section ends exactly where the separator before the next heading starts.
    const sections = new Map(
      filed.split(/\n\n(?=### )/).map((section) => {
        const split = section.indexOf("\n\n");
        return [section.slice(4, split), section.slice(split + 2)] as const;
      }),
    );
    const answers = elements.map((element): IssueFormAnswer => {
      if (element.type === "markdown") return null;
      const answer = sections.get(element.label) ?? "";
      const given = answer === "_No response_" ? "" : answer;
      if (element.type === "dropdown") {
        return given
          ? given.split(", ").map((option) => element.options.indexOf(option))
          : [];
      }
      if (element.type === "checkboxes") {
        return element.options.map((option) =>
          given.includes(`- [X] ${option.label}`),
        );
      }
      return element.type === "textarea" && element.render
        ? given.replace(/^```\w*\n/, "").replace(/\n```\n$/, "")
        : given;
    });
    expect(issueFormBody(elements, answers)).toBe(filed);
  });
});

describe("initialAnswers", () => {
  it("prefills by id, and only input and textarea", () => {
    expect(
      initialAnswers(
        body,
        new URLSearchParams("version=9&logs=x&Browsers=Chrome"),
      ),
    ).toEqual([null, "9", "", "x", [], [], [false, false]]);
  });

  it("starts from the form's values and defaults", () => {
    const withDefaults: IssueFormElement[] = [
      {
        type: "input",
        id: null,
        label: "A",
        description: "",
        placeholder: "",
        value: "start",
        required: false,
      },
      {
        type: "dropdown",
        id: null,
        label: "B",
        description: "",
        options: ["x", "y"],
        multiple: false,
        default: 1,
        required: false,
      },
    ];
    expect(initialAnswers(withDefaults, new URLSearchParams())).toEqual([
      "start",
      [1],
    ]);
  });
});

describe("missingRequired", () => {
  it("keys answers by position when no element has an id", () => {
    const anonymous = body.map((element) =>
      element.type === "markdown" ? element : { ...element, id: null },
    );
    expect(
      missingRequired(
        anonymous,
        initialAnswers(anonymous, new URLSearchParams()),
      ),
    ).toEqual([1, 6]);
  });

  it("counts a required dropdown as missing until chosen", () => {
    const required: IssueFormElement[] = [
      {
        ...(body[5] as Extract<IssueFormElement, { type: "dropdown" }>),
        required: true,
      },
    ];
    expect(missingRequired(required, [[]])).toEqual([0]);
    expect(missingRequired(required, [[1]])).toEqual([]);
  });

  it("counts blank text as missing", () => {
    expect(missingRequired([body[1]], ["   "])).toEqual([0]);
  });
});
